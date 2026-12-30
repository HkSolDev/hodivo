import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import Fastify from 'fastify';
import { PrismaClient } from '../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import { importPapersOverHttp } from '../src/lib/mock-test-http-import';
import {
  loadCuratedPaperFixtures,
  loadVerifiedRulesFromDisk,
} from '../src/lib/mock-test-importer';
import { registerImportMockTestsRoutes } from '../src/routes/import-mock-tests';

const TOKEN = 'test-token-for-the-http-import-test';
const skip = !process.env.DATABASE_URL && 'DATABASE_URL is required.';

async function withImportApi(
  run: (db: PrismaClient, url: string) => Promise<void>,
) {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  });
  const app = Fastify({ bodyLimit: 5_000_000 });
  registerImportMockTestsRoutes(
    app,
    { INGEST_TOKEN: TOKEN },
    { database: db, slaveDatabase: null },
  );
  try {
    await run(db, await app.listen({ host: '127.0.0.1', port: 0 }));
  } finally {
    await app.close();
    await db.$disconnect();
  }
}

const fixtures = (examKey: string, years: readonly number[]) =>
  loadCuratedPaperFixtures().filter(
    (f) =>
      f.exam.examKey === examKey && years.includes(f.sourcePaper.examCycleYear),
  );

test(
  'GATE EE HTTP imports time official papers and score practice',
  { skip },
  () =>
    withImportApi(async (db, url) => {
      const where = { examKey: 'gate-ee' };
      await db.mockTestAttempt.deleteMany({ where: { set: where } });
      await db.mockTestSet.deleteMany({ where });
      await db.examRuleVersion.deleteMany({ where });

      const papers = fixtures('gate-ee', [2023, 2024, 2025]);
      await importPapersOverHttp(url, TOKEN, papers);

      const store = createMockTestDbAttemptStore(db);
      for (const [setSlug, total] of [
        ['2023', 98],
        ['2024', 97],
        ['2025', 98],
      ] as const) {
        const mine = { ...where, setSlug, ownerToken: 'http-import-owner' };
        const started = await store.startAttempt(mine);
        assert.ok(started);
        assert.equal(started.overallDurationSeconds, 10800);
        const result = await store.submitAttempt({
          ...mine,
          attemptId: started.attemptId,
          answers: {},
        });
        assert.equal(result?.ruleVersionId, `gate-ee-${setSlug}-v1`);
        assert.equal(result.marksBasis, undefined);
        assert.equal(result.maxMarksScaled, total * 3);
      }

      const practice = {
        ...where,
        setSlug: 'practice',
        ownerToken: 'http-import-owner',
      };
      const started = await store.startAttempt({
        ...practice,
        setup: { sections: ['general-aptitude'], count: 'all', time: 'none' },
      });
      assert.ok(started);
      const result = await store.submitAttempt({
        ...practice,
        attemptId: started.attemptId,
        answers: {},
      });
      assert.equal(result?.marksBasis, 'practice');
      // The 2024 key dropped Q7, a two-mark aptitude question.
      assert.equal(result.maxMarksScaled, (15 + 13 + 15) * 3);
      await db.mockTestAttempt.deleteMany({
        where: { ownerToken: 'http-import-owner' },
      });
    }),
);

test('HTTP import keeps older SSC CGL papers rule-bound', { skip }, () =>
  withImportApi(async (db, url) => {
    const papers = fixtures('ssc-cgl', [2022, 2023, 2025]);
    assert.equal(papers.length, 6);
    await importPapersOverHttp(url, TOKEN, papers);
    for (const { sourcePaper } of papers) {
      const set = await db.mockTestSet.findUniqueOrThrow({
        where: { id: `ssc-cgl:${sourcePaper.setSlug}` },
      });
      assert.equal(set.ruleVersionId, 'ssc-cgl-tier-2-paper-1-2024-v1');
      assert.equal(set.isCountOnly, false);
    }
  }),
);

const EXAM = 'rule-store-dbtest';
const testRule = {
  ...loadVerifiedRulesFromDisk().find((r) => r.id === 'gate-ee-latest-v1')!,
  id: `${EXAM}-rule`,
  examKey: EXAM,
};

/** A one-question count-only paper that carries a rule to store. */
function rulePayload(n: number, rule: object) {
  const id = `${EXAM}-${n}`;
  return {
    rule,
    mode: 'count-only',
    paper: {
      exam: { groupId: EXAM, groupLabel: EXAM, examKey: EXAM, examName: EXAM },
      sourcePaper: {
        sourcePaperId: id,
        setSlug: id,
        title: id,
        examCycleYear: 2020,
        stageId: testRule.stageId,
        stageLabel: 'CBT 1',
        paperTypeId: testRule.paperTypeId,
        paperTypeLabel: 'Official paper',
        sittingDate: null,
        shift: null,
        verificationStatus: 'verified' as const,
      },
      questionIds: [`${id}-q1`],
      questions: [
        {
          id: `${id}-q1`,
          sourcePaperId: id,
          sourceQuestionNumber: 1,
          sectionId: 'general-aptitude',
          language: 'en',
          prompt: 'Pick.',
          options: [
            { id: 'a', text: 'a' },
            { id: 'b', text: 'b' },
          ],
          correctOptionId: 'a',
          answerSource: 'derived',
        },
      ],
    },
  };
}

const post = (url: string, body: object) =>
  fetch(`${url}/api/admin/import-mock-tests`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

async function clearTestExam(db: PrismaClient) {
  await db.mockTestSet.deleteMany({ where: { examKey: EXAM } });
  await db.mockTestExam.deleteMany({ where: { examKey: EXAM } });
  await db.mockQuestion.deleteMany({
    where: { sourcePaperId: { startsWith: EXAM } },
  });
  await db.examRuleVersion.deleteMany({ where: { examKey: EXAM } });
}

test('an invalid rule is rejected before it is stored', { skip }, () =>
  withImportApi(async (db, url) => {
    await clearTestExam(db);
    for (const broken of [
      { questionWeights: { x: 1 } },
      { questionWeightRanges: [] },
      { questionWeightRanges: undefined, questionWeights: {} },
      { questionWeightRanges: undefined, questionWeights: [] },
      { coveredCycles: [] },
      { sections: [] },
      { markingScale: 0 },
      { coveredCycles: undefined },
      { sections: [{ sectionId: 'general-aptitude' }] },
    ]) {
      const response = await post(
        url,
        rulePayload(1, { ...testRule, ...broken }),
      );
      assert.equal(response.status, 400, JSON.stringify(broken));
    }
    assert.equal(
      await db.examRuleVersion.count({ where: { examKey: EXAM } }),
      0,
    );
    assert.equal((await post(url, rulePayload(1, testRule))).status, 200);
    await clearTestExam(db);
  }),
);

test('concurrent first imports of a rule all succeed', { skip }, () =>
  withImportApi(async (db, url) => {
    for (const sameRule of [true, false]) {
      await clearTestExam(db);
      const ids = [0, 1, 2, 3].map((n) =>
        sameRule ? testRule.id : `${testRule.id}-${n}`,
      );
      const responses = await Promise.all(
        ids.map((id, n) => post(url, rulePayload(n, { ...testRule, id }))),
      );
      assert.deepEqual(
        responses.map((r) => r.status),
        [200, 200, 200, 200],
      );
      assert.equal(
        await db.examRuleVersion.count({ where: { examKey: EXAM } }),
        new Set(ids).size,
      );
    }
    await clearTestExam(db);
  }),
);
