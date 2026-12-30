import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts.js';
import { practiceMarks } from '../src/lib/mock-practice-marks.js';
import { latestPaceSeconds } from '../src/lib/mock-test-store/rules.js';
import { registerAdminMockExamRoutes } from '../src/routes/admin-mock-exams.js';
import { registerImportMockTestsRoutes } from '../src/routes/import-mock-tests.js';
import { syncMockTestSet } from '../src/worker/sync-worker.js';

const connect = (url: string) =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const db = connect(process.env.DATABASE_URL!);
const app = Fastify();
const token = 'test-ingest-token-1234567890abcdef';
const env = { INGEST_TOKEN: token } as NodeJS.ProcessEnv;
const headers = { authorization: `Bearer ${token}` };
registerImportMockTestsRoutes(app, env, { database: db, slaveDatabase: null });
registerAdminMockExamRoutes(app, env, db);

const EXAM = 'exam-rows-test';
const SEEDED = 'ssc-gd';

function payload(examKey = EXAM, slug = '2023') {
  const id = `${examKey}-rows-${slug}`;
  return {
    paper: {
      exam: {
        groupId: 'rows',
        groupLabel: 'Rows',
        examKey,
        examName: 'Rows Exam',
      },
      sourcePaper: {
        sourcePaperId: id,
        setSlug: slug,
        title: 'Rows paper',
        examCycleYear: 2023,
        stageId: 'cbt',
        stageLabel: 'CBT',
        paperTypeId: 'p1',
        paperTypeLabel: 'Paper A',
        sittingDate: '2023-04-05' as string | null,
        shift: 'Morning' as string | null,
        verificationStatus: 'verified',
      },
      questionIds: [`${id}-q1`],
      questions: [
        {
          id: `${id}-q1`,
          sourcePaperId: id,
          sourceQuestionNumber: 1,
          sectionId: 'reasoning',
          topicId: 'series',
          language: 'en',
          prompt: 'Next?',
          options: [
            { id: 'a', text: '1' },
            { id: 'b', text: '2' },
          ],
          correctOptionId: 'a',
          answerSource: 'derived',
          explanation: '',
        },
      ],
    },
  };
}

const post = (body: object) =>
  app.inject({
    method: 'POST',
    url: '/api/admin/import-mock-tests',
    headers,
    payload: body,
  });
const admin = (method: 'GET' | 'PUT', examKey: string, body?: object) =>
  app.inject({
    method,
    url: `/api/admin/mock-exams/${examKey}`,
    headers,
    payload: body,
  });

async function clean() {
  for (const examKey of [EXAM, SEEDED]) {
    await db.mockTestSet.deleteMany({
      where: { examKey, title: 'Rows paper' },
    });
    await db.mockQuestion.deleteMany({
      where: { sourcePaperId: { startsWith: `${examKey}-rows-` } },
    });
    await db.mockTestExam.deleteMany({ where: { examKey } });
  }
  await db.examRuleVersion.deleteMany({ where: { examKey: EXAM } });
}

// A development database may already hold the file exam's row: put it back.
let original: Awaited<ReturnType<typeof db.mockTestExam.findUnique>> = null;
test.before(async () => {
  original = await db.mockTestExam.findUnique({ where: { examKey: SEEDED } });
  await clean();
});
after(async () => {
  await clean();
  if (original)
    await db.mockTestExam.create({
      data: { ...original, blockSubjects: original.blockSubjects ?? undefined },
    });
  await app.close();
  await db.$disconnect();
});

test('invalid exam or paper fields are a 400 and save nothing', async () => {
  for (const patch of [
    { examCycleYear: 'x' },
    { stageLabel: '' },
    { sittingDate: '2023-02-31' },
    { shift: 4 },
    { verificationStatus: 'maybe' },
  ]) {
    const body = payload();
    Object.assign(body.paper.sourcePaper, patch);
    assert.equal(
      (await post(body)).statusCode,
      400,
      `${JSON.stringify(patch)}`,
    );
  }
  const body = payload();
  body.paper.exam.groupLabel = ' ';
  assert.equal((await post(body)).statusCode, 400);
  assert.equal(await db.mockTestSet.count({ where: { examKey: EXAM } }), 0);
  assert.equal(await db.mockTestExam.count({ where: { examKey: EXAM } }), 0);
});

test('concurrent imports create one pending exam and save the paper fields', async () => {
  const results = await Promise.all([
    post(payload(EXAM, '2023')),
    post(payload(EXAM, '2022')),
  ]);
  assert.deepEqual(
    results.map((r) => r.statusCode),
    [200, 200],
  );
  const rows = await db.mockTestExam.findMany({ where: { examKey: EXAM } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.verificationStatus, 'pending');
  const set = await db.mockTestSet.findUniqueOrThrow({
    where: { id: `${EXAM}:2023` },
  });
  assert.deepEqual(set.paper, {
    examCycleYear: 2023,
    stageLabel: 'CBT',
    paperTypeLabel: 'Paper A',
    sittingDate: '2023-04-05',
    shift: 'Morning',
    verificationStatus: 'verified',
  });
});

test('the catalogue reads the database and a missing row falls back', async () => {
  const store = createMockTestDbAttemptStore(db);
  const item = async () =>
    (await store.getCatalogue()).find((e) => e.examKey === EXAM)!;
  assert.equal((await item()).examName, 'Rows Exam');
  assert.equal((await item()).latestCycleYear, 2023);
  const page = await store.getExamPage(EXAM);
  assert.equal(page!.sourcePapers[0]!.paperTypeLabel, 'Paper A');
  assert.equal(page!.exam.groupLabel, 'Rows');

  const row = await db.mockTestExam.findUniqueOrThrow({
    where: { examKey: EXAM },
  });
  await db.mockTestExam.delete({ where: { examKey: EXAM } });
  assert.equal((await item()).examName, 'Exam Rows Test');
  await db.mockTestExam.create({
    data: { ...row, blockSubjects: undefined },
  });
});

test('import seeds a file exam from the file and never overwrites a row', async () => {
  assert.equal((await post(payload(SEEDED, 'rows'))).statusCode, 200);
  const seeded = await db.mockTestExam.findUniqueOrThrow({
    where: { examKey: SEEDED },
  });
  assert.equal(seeded.examName, 'SSC GD Constable');
  assert.equal(seeded.verificationStatus, 'verified');
  await db.mockTestExam.update({
    where: { examKey: SEEDED },
    data: { examName: 'Edited' },
  });
  assert.equal((await post(payload(SEEDED, 'rows'))).statusCode, 200);
  const again = await db.mockTestExam.findUniqueOrThrow({
    where: { examKey: SEEDED },
  });
  assert.equal(again.examName, 'Edited');
});

test('GET/PUT checks the version and queues a sync', async () => {
  assert.equal((await admin('GET', 'no-such-exam')).statusCode, 404);
  const current = (await admin('GET', EXAM)).json();
  const edited = { ...current, examName: 'Renamed' };

  for (const bad of [
    { ...edited, groupId: '' },
    { ...edited, verificationStatus: 'maybe' },
    { ...edited, blockSubjects: { block: 'x', subjects: [] } },
  ])
    assert.equal((await admin('PUT', EXAM, bad)).statusCode, 400);

  const queued = () =>
    db.syncOutbox.count({
      where: { entityType: 'MOCK_TEST_SET', entityId: { startsWith: EXAM } },
    });
  const before = await queued();
  const saved = await admin('PUT', EXAM, edited);
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().examName, 'Renamed');
  assert.notEqual(saved.json().version, current.version);
  assert.equal(await queued(), before + 1);
  // The old version, or none at all, must not overwrite the newer row.
  assert.equal((await admin('PUT', EXAM, edited)).statusCode, 409);
  const { version: _version, ...unversioned } = edited;
  assert.equal((await admin('PUT', EXAM, unversioned)).statusCode, 409);
});

test('pace and subject blocks come from the database, else file or code', async () => {
  assert.equal(await latestPaceSeconds(db, 'gate-none'), null);
  const config = {
    id: `${EXAM}-v1`,
    examKey: EXAM,
    version: '1',
    verificationStatus: 'verified',
    sections: [],
    totalQuestions: 10,
    overallDurationSeconds: 900,
  };
  await db.examRuleVersion.create({
    data: {
      id: config.id,
      examKey: EXAM,
      tierSlug: 'cbt',
      paperSlug: 'p1',
      version: 1,
      coveredCycles: [2023],
      verificationStatus: 'verified',
      officialSources: [],
      config,
    },
  });
  assert.equal(await latestPaceSeconds(db, EXAM), 90);

  const rows = [
    {
      config: {
        id: 'r',
        examKey: EXAM,
        version: '1',
        verificationStatus: 'verified',
        markingScale: 1,
        correctAwardScaled: 1,
        incorrectPenaltyScaled: 0,
        blankAwardScaled: 0,
        sections: [{ sectionId: 'block', questionQuota: 1 }],
      },
    },
  ];
  const questions = [
    {
      id: 'q',
      sourcePaperId: 'p',
      sectionId: 'reasoning',
      correctOptionId: 'a',
      options: [{ id: 'a', text: '1' }],
    },
  ] as never;
  assert.equal(practiceMarks(questions, { q: 'a' }, rows), null);
  assert.ok(
    practiceMarks(questions, { q: 'a' }, rows, questions, {
      block: 'block',
      subjects: ['reasoning'],
    }),
  );
});

test(
  'the sync worker copies the exam row with the set',
  { skip: !process.env.TEST_MOCK_ATTEMPT_REPLICA_URL },
  async () => {
    const replica = connect(process.env.TEST_MOCK_ATTEMPT_REPLICA_URL!);
    try {
      await syncMockTestSet(`${EXAM}:2023`, db, replica);
      const row = await replica.mockTestExam.findUnique({
        where: { examKey: EXAM },
      });
      assert.equal(row?.examName, 'Renamed');
      const set = await replica.mockTestSet.findUnique({
        where: { id: `${EXAM}:2023` },
      });
      assert.ok(set?.paper);
      // A set without paper details must still copy.
      await db.$executeRaw`UPDATE "MockTestSet" SET "paper" = NULL WHERE "id" = ${`${EXAM}:2023`}`;
      await syncMockTestSet(`${EXAM}:2023`, db, replica);
    } finally {
      await replica.mockTestSet.deleteMany({ where: { examKey: EXAM } });
      await replica.mockTestExam.deleteMany({ where: { examKey: EXAM } });
      await replica.mockQuestion.deleteMany({
        where: { sourcePaperId: { startsWith: `${EXAM}-rows-` } },
      });
      await replica.$disconnect();
    }
  },
);
