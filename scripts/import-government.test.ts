import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
import { registerImportGovernmentPrepRoute } from '../src/routes/import-government-prep.js';
import { applySyncEvent, parseStreamEvent } from '../src/worker/sync-worker.js';

const file = readFileSync('content/prep/government.json', 'utf8');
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
      deleteMany: () => {
        calls.push('clear');
        tracks.length = subjects.length = topics.length = videos.length = 0;
      },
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

function importer(db: PrismaClient) {
  const app = Fastify();
  registerImportGovernmentPrepRoute(app, { INGEST_TOKEN: token }, db);
  return (payload: object, credential = token) =>
    app.inject({
      method: 'POST',
      url: '/api/admin/import-government-prep',
      headers: { authorization: 'Bearer ' + credential },
      payload,
    });
}

test('rejects unauthorized, malformed and wrong-exam catalogues before any write', async () => {
  const db = memoryDb();
  const send = importer(db.database);
  const data = JSON.parse(file);
  assert.equal((await send(data, 'X'.repeat(32))).statusCode, 401);
  assert.equal((await send({ names: {}, tracks: [] })).statusCode, 400);
  data.tracks[0].practiceExamKey = 'ssc-cgl';
  const invalid = await send(data);
  assert.equal(invalid.statusCode, 400);
  assert.match(invalid.body, /no questions/);
  assert.deepEqual(db.calls, []);
});

test('whole catalogue keeps row identity and order on retry, reorder, removal and sync', async () => {
  const master = memoryDb();
  const slave = memoryDb();
  const send = importer(master.database);
  const data = JSON.parse(file);
  const track = data.tracks[0];
  // One track is enough to check row identity; more would change the counts.
  data.tracks = [track];
  const subject = track.subjects[0];
  // The counts below are for the two videos added here, not the real ones.
  track.published = false;
  for (const each of track.subjects) {
    each.videos = [];
    for (const topic of each.topics) topic.videos = [];
  }
  const video = {
    youtubeId: '00000000001',
    title: 'Basics',
    language: 'hi',
    minutes: 12,
    kind: 'MAIN',
  };
  subject.topics[0].videos = [video];
  track.subjects.at(-1).topics = [];
  track.subjects.at(-1).videos = [video];
  const saved = await send(data);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(saved.json(), {
    tracks: 1,
    subjects: track.subjects.length,
    topics: track.subjects.flatMap((s: { topics: unknown[] }) => s.topics)
      .length,
    videos: 2,
  });
  assert.deepEqual(master.calls, [
    'lock',
    'clear',
    'outbox',
    'commit',
    'publish',
  ]);
  assert.deepEqual(master.events, [{ ...event, status: 'PENDING' }]);
  const original = structuredClone(master.rows);
  assert.deepEqual(original.tracks[0].names, data.names);
  assert.equal(
    original.tracks[0].checkedOn.toISOString().slice(0, 10),
    track.syllabus.checkedOn,
  );
  assert.equal(
    original.videos.find((v) => v.topicId)?.topicId,
    original.topics[0].id,
  );
  assert.equal(
    original.videos.find((v) => v.subjectId)?.subjectId,
    original.subjects.at(-1)?.id,
  );
  assert.equal((await send(data)).statusCode, 200);
  assert.deepEqual(master.rows, original);

  const parsed = parseStreamEvent(event);
  assert.deepEqual(parsed, event);
  assert.ok(parsed);
  await publishPendingOutbox({
    database: master.database,
    publishEvents: async (events) => {
      assert.deepEqual(events, [event]);
      return new Set();
    },
  });
  await applySyncEvent(parsed, master.database, slave.database, {});
  assert.deepEqual(slave.rows, original);

  track.subjects.pop();
  subject.topics.reverse();
  assert.equal((await send(data)).statusCode, 200);
  assert.equal(master.rows.subjects.length, original.subjects.length - 1);
  assert.equal(master.rows.videos.length, 1);
  assert.equal(master.rows.topics[0].position, 0);
  assert.equal(master.rows.topics[0].key, subject.topics[0].key);
  assert.equal(master.rows.subjects[0].id, original.subjects[0].id);
  assert.equal(
    master.rows.topics[0].id,
    original.topics.find((topic) => topic.key === subject.topics[0].key)?.id,
  );
  assert.equal(
    master.rows.videos[0].id,
    original.videos.find((v) => v.topicId)?.id,
  );
  await applySyncEvent(parsed, master.database, slave.database, {});
  await applySyncEvent(parsed, master.database, slave.database, {});
  assert.deepEqual(slave.rows, master.rows);
  assert.deepEqual(slave.events, []);
});
