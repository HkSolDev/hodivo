import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import {
  importMockTestsV0,
  importMockTestPapers,
  loadCuratedPaperFixtures,
} from '../src/lib/mock-test-importer';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';

const DATABASE_URL = process.env.DATABASE_URL;

function createTestPrisma(): PrismaClient {
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL is required for database tests.');
  }
  const adapter = new PrismaPg({ connectionString: DATABASE_URL });
  return new PrismaClient({ adapter });
}

async function cleanupCuratedPapers(db: PrismaClient, paperIds: string[]) {
  await db.mockTestSet.deleteMany({
    where: {
      examKey: 'ssc-cgl',
      setSlug: { not: '2024-tier-2-paper-1' },
    },
  });
  await db.mockQuestion.deleteMany({
    where: {
      sourcePaperId: { in: paperIds },
    },
  });
}

test('1. Single-paper import is idempotent and full 8-paper import yields 1,134 unique questions with section/topic parity', async () => {
  const db = createTestPrisma();
  const fixtures = loadCuratedPaperFixtures();
  assert.equal(fixtures.length, 8);
  const paperIds = fixtures.map((f) => f.sourcePaper.sourcePaperId);

  try {
    await importMockTestsV0(db);
    await cleanupCuratedPapers(db, paperIds);

    // 1. Single-paper import twice produces exact count without duplicates.
    const singlePaperId = 'ssc-cgl-2024-t2-p1-20250118';
    await importMockTestPapers(db, { paperIds: [singlePaperId] });
    const singleRes = await importMockTestPapers(db, {
      paperIds: [singlePaperId],
    });
    assert.equal(singleRes.importedSets, 1);
    assert.equal(singleRes.importedQuestions, 142);

    const jan18Count = await db.mockQuestion.count({
      where: { sourcePaperId: singlePaperId },
    });
    assert.equal(jan18Count, 142);

    // 2. Full 8-paper import yields 1,134 unique questions across 9 sets.
    const fullRes = await importMockTestPapers(db);
    assert.equal(fullRes.importedSets, 8);
    assert.equal(fullRes.importedQuestions, 1127);

    const store = createMockTestDbAttemptStore(db);
    const catalogue = await store.getCatalogue();
    assert.equal(catalogue.length, 1);
    assert.equal(catalogue[0]?.questionCount, 1134);
    assert.equal(catalogue[0]?.setCount, 9);

    const examPage = await store.getExamPage('ssc-cgl');
    assert.ok(examPage);
    assert.equal(examPage.totalQuestions, 1134);
    assert.equal(examPage.sourcePapers.length, 9);

    // Source paper metadata preserves each paper's actual cycle, sitting date, and shift.
    const jan18Summary = examPage.sourcePapers.find(
      (p) => p.setSlug === '2024-tier-2-paper-1-2025-01-18',
    );
    assert.ok(jan18Summary);
    assert.equal(jan18Summary.examCycleYear, 2024);
    assert.equal(jan18Summary.sittingDate, '2025-01-18');
    assert.equal(jan18Summary.shift, '09:00-12:00');
    assert.equal(jan18Summary.questionCount, 142);

    const mar02Summary = examPage.sourcePapers.find(
      (p) => p.setSlug === '2022-tier-2-paper-1-2023-03-02',
    );
    assert.ok(mar02Summary);
    assert.equal(mar02Summary.examCycleYear, 2022);
    assert.equal(mar02Summary.sittingDate, '2023-03-02');
    assert.equal(mar02Summary.questionCount, 139);

    // 3. Topic spanning multiple sets has exact parity between examPage count and startAttempt.
    const ratioTopic = examPage.topics.find(
      (t) =>
        t.sectionId === 'quantitative-aptitude' &&
        t.topicId === 'ratio-and-proportion',
    );
    assert.ok(ratioTopic);
    assert.ok(
      ratioTopic.questionCount > 1,
      `Expected > 1 Ratio & Proportion questions across papers, got ${ratioTopic.questionCount}`,
    );

    const startedRatio = await store.startAttempt({
      examKey: 'ssc-cgl',
      setSlug: ratioTopic.setSlug,
      ownerToken: 'qb-owner-1',
    });
    assert.ok(startedRatio);
    assert.equal(
      startedRatio.questionIds.length,
      ratioTopic.questionCount,
      'startAttempt count must match examPage topic count across all sets',
    );
    assert.equal(
      new Set(startedRatio.questionIds).size,
      startedRatio.questionIds.length,
      'Deduplicated topic attempt must not double-count preview questions',
    );

    // 4. Topic only present in newly imported papers can be started, submitted, and retried.
    const pctTopic = examPage.topics.find(
      (t) =>
        t.sectionId === 'quantitative-aptitude' && t.topicId === 'percentages',
    );
    assert.ok(pctTopic);
    const startedPct = await store.startAttempt({
      examKey: 'ssc-cgl',
      setSlug: pctTopic.setSlug,
      ownerToken: 'qb-owner-1',
    });
    assert.ok(startedPct);
    assert.equal(startedPct.questionIds.length, pctTopic.questionCount);

    const pctSubmit = await store.submitAttempt({
      attemptId: startedPct.attemptId,
      ownerToken: 'qb-owner-1',
      examKey: 'ssc-cgl',
      setSlug: pctTopic.setSlug,
      answers: {},
    });
    assert.ok(pctSubmit);
    assert.equal(pctSubmit.counts.skipped, pctTopic.questionCount);
  } finally {
    await cleanupCuratedPapers(db, paperIds);
    await db.$disconnect();
  }
});
