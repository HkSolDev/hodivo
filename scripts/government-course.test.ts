import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { Prisma } from '../generated/prisma/index.js';
import type {
  GovernmentPrepTrack,
  GovernmentPrepSubject,
  GovernmentPrepTopic,
  GovernmentPrepVideo,
  PrismaClient,
} from '../generated/prisma/index.js';
import { publishPendingOutbox } from '../src/lib/sync-outbox.js';
import { registerGovernmentCourseRoutes } from '../src/routes/admin-government-courses.js';
import { applySyncEvent, parseStreamEvent } from '../src/worker/sync-worker.js';
import { sampleCourse } from './government-course-sample.js';
import { noExamRows } from '../tests/no-exam-rows.js';

const event = { entityType: 'GOVERNMENT_PREP', entityId: 'catalogue' };
const token = 'T'.repeat(32);

function memoryDb() {
  const tracks: GovernmentPrepTrack[] = [];
  const subjects: GovernmentPrepSubject[] = [];
  const topics: GovernmentPrepTopic[] = [];
  const videos: GovernmentPrepVideo[] = [];
  const events: (typeof event)[] = [];
  const calls: string[] = [];
  const table = <T>(rows: T[]) => ({
    createMany: ({ data }: { data: T[] }) =>
      rows.push(
        // A real database stores Prisma's empty-JSON marker as null.
        ...data.map((row) =>
          (row as { notes?: unknown }).notes === Prisma.DbNull
            ? { ...row, notes: null }
            : row,
        ),
      ),
    findMany: () => rows.slice(),
  });
  const db = {
    $transaction: async (
      run: ((tx: unknown) => Promise<unknown>) | unknown[],
    ) => {
      if (Array.isArray(run)) return Promise.all(run);
      const result = await run(db);
      calls.push('commit');
      return result;
    },
    $executeRaw: () => calls.push('lock'),
    governmentPrepTrack: {
      ...table(tracks),
      deleteMany: (query?: { where: { id: string } }) => {
        calls.push('clear');
        const id = query?.where.id;
        const under = (row: { id: string }) =>
          !id || row.id === id || row.id.startsWith(id + '/');
        for (const rows of [tracks, subjects, topics, videos] as {
          id: string;
        }[][])
          rows.splice(0, rows.length, ...rows.filter((row) => !under(row)));
      },
      findUnique: ({ where }: { where: { id: string } }) => {
        const track = tracks.find((row) => row.id === where.id);
        if (!track) return null;
        const inOrder = <T extends { position: number }>(rows: T[]) =>
          rows.sort((a, b) => a.position - b.position);
        const clips = (key: 'subjectId' | 'topicId', id: string) =>
          inOrder(videos.filter((v) => v[key] === id));
        return {
          ...track,
          subjects: inOrder(subjects.filter((s) => s.trackId === track.id)).map(
            (s) => ({
              ...s,
              videos: clips('subjectId', s.id),
              topics: inOrder(topics.filter((t) => t.subjectId === s.id)).map(
                (t) => ({ ...t, videos: clips('topicId', t.id) }),
              ),
            }),
          ),
        };
      },
    },
    // One stored mock set with one question, for practice links.
    mockTestExam: noExamRows,
    mockTestSet: {
      findMany: ({ where }: { where: { examKey: string } }) =>
        where.examKey === 'gate-ee'
          ? [
              {
                id: 'set',
                examKey: 'gate-ee',
                setSlug: 'gate-ee-2026',
                title: 'GATE EE 2026',
                questionIds: ['q1'],
                isCountOnly: true,
                createdAt: new Date(0),
              },
            ]
          : [],
    },
    mockQuestion: {
      findMany: () => [{ id: 'q1', section: 'maths', topic: 'calculus' }],
    },
    governmentPrepSubject: table(subjects),
    governmentPrepTopic: table(topics),
    governmentPrepVideo: table(videos),
    syncOutbox: {
      create: ({ data }: { data: typeof event }) => {
        calls.push('outbox');
        events.push(data);
      },
      findMany: () => {
        calls.push('publish');
        return events;
      },
      count: () => events.length,
    },
  };
  return {
    database: db as unknown as PrismaClient,
    rows: { tracks, subjects, topics, videos },
    events,
    calls,
  };
}

function admin(db: PrismaClient) {
  const app = Fastify();
  registerGovernmentCourseRoutes(app, { INGEST_TOKEN: token }, db);
  const call = (
    method: 'GET' | 'PUT',
    id: string,
    payload?: object,
    credential = token,
  ) =>
    app.inject({
      method,
      url: `/api/admin/government-courses/${id}`,
      headers: { authorization: 'Bearer ' + credential },
      payload,
    });
  return {
    read: (id: string) => call('GET', id),
    save: (body: { course: { id: string } }, credential = token) =>
      call('PUT', body.course.id, body, credential),
    call,
  };
}

const gd = () => sampleCourse('in-ssc-gd', 'gd');

test('rejects a wrong token, bad data and a taken address before any write', async () => {
  const db = memoryDb();
  const { save, call } = admin(db.database);
  assert.equal((await save(sampleCourse(), 'X'.repeat(32))).statusCode, 401);
  const invalid = sampleCourse();
  invalid.course.level = 'DEGREE';
  const refused = await save(invalid);
  assert.equal(refused.statusCode, 400);
  assert.match(refused.body, /bad level/);
  assert.equal(
    (await call('PUT', 'another-id', sampleCourse())).statusCode,
    400,
  );
  assert.equal((await call('PUT', 'in-ssc-cgl', {})).statusCode, 400);
  assert.deepEqual(db.calls, []);

  assert.equal((await save(sampleCourse())).statusCode, 200);
  const copy = sampleCourse('in-copy');
  assert.equal((await save(copy)).statusCode, 409);
  const renamed = gd();
  renamed.names.ssc = 'Staff Selection';
  assert.equal((await save(renamed)).statusCode, 409);
  assert.equal(db.rows.tracks.length, 1);
});

test('saving one course leaves the others alone and keeps its place and ids', async () => {
  const master = memoryDb();
  const slave = memoryDb();
  const { save, read } = admin(master.database);
  assert.equal((await save(sampleCourse())).statusCode, 200);
  const saved = await save(gd());
  assert.deepEqual(saved.json(), {
    id: 'in-ssc-gd',
    subjects: 2,
    topics: 3,
    videos: 3,
  });
  const other = () =>
    structuredClone(
      master.rows.topics.filter((t) => t.id.startsWith('in-ssc-gd/')),
    );
  const before = other();

  const { version } = (await read('in-ssc-cgl')).json();
  const changed = { ...sampleCourse(), version };
  changed.course.subjects.pop();
  changed.course.subjects[0].topics.reverse();
  assert.equal((await save(changed)).statusCode, 200);
  assert.deepEqual(other(), before);
  assert.equal(master.rows.topics.length, 5);
  assert.deepEqual(
    master.rows.tracks
      .map((t) => [t.id, t.position])
      .sort((a, b) => Number(a[1]) - Number(b[1])),
    [
      ['in-ssc-cgl', 0],
      ['in-ssc-gd', 1],
    ],
  );
  // What is read back can be edited and saved again.
  const current = (await read('in-ssc-cgl')).json();
  assert.deepEqual(current, { ...changed, version: current.version });
  // The copy read before that save is now old, and must not undo it.
  assert.equal((await save(changed)).statusCode, 409);
  assert.equal((await save(sampleCourse())).statusCode, 409);
  assert.equal((await save(current)).statusCode, 200);
  assert.equal((await read('missing')).statusCode, 404);

  assert.deepEqual(master.events.at(-1), { ...event, status: 'PENDING' });
  const parsed = parseStreamEvent(event);
  assert.ok(parsed);
  await publishPendingOutbox({
    database: master.database,
    publishEvents: async () => new Set(),
  });
  await applySyncEvent(parsed, master.database, slave.database, {});
  assert.deepEqual(slave.rows, master.rows);
});

test('practice links are checked against the questions in the database', async () => {
  const db = memoryDb();
  const { save } = admin(db.database);
  const linked = (practice: string) => {
    const body = sampleCourse();
    return {
      ...body,
      course: {
        ...body.course,
        practiceExamKey: 'gate-ee',
        subjects: body.course.subjects.map((subject) => ({
          ...subject,
          topics: subject.topics.map((topic) => ({
            ...topic,
            practice: [practice],
          })),
        })),
      },
    };
  };
  const refused = await save(linked('maths--algebra'));
  assert.equal(refused.statusCode, 400);
  assert.match(refused.body, /no questions for maths--algebra/);
  const saved = await save(linked('maths--calculus'));
  assert.equal(saved.statusCode, 200, saved.body);
});
