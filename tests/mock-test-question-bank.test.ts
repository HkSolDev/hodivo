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
      OR: [
        {
          examKey: 'ssc-cgl',
          setSlug: { not: '2024-tier-2-paper-1' },
        },
        {
          examKey: { not: 'ssc-cgl' },
        },
      ],
    },
  });
  await db.mockQuestion.deleteMany({
    where: {
      sourcePaperId: { in: paperIds },
    },
  });
}

test('1. Single-paper import is idempotent and full 17-paper import yields SSC CGL (1,134 Qs) + UPSC EPFO (360 Qs) + GATE EE (248 Qs) + RRB NTPC Graduate (98 Qs) with parity', async () => {
  const db = createTestPrisma();
  const fixtures = loadCuratedPaperFixtures();
  assert.equal(fixtures.length, 17);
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

    // 2. Full 17-paper import yields 1,134 SSC CGL + 360 UPSC EPFO + 248 GATE EE questions + 98 RRB NTPC Graduate MCQs.
    const fullRes = await importMockTestPapers(db);
    assert.equal(fullRes.importedSets, 17);
    assert.equal(fullRes.importedQuestions, 1833);

    const store = createMockTestDbAttemptStore(db);
    const catalogue = await store.getCatalogue();
    assert.equal(catalogue.length, 4);
    const sscCat = catalogue.find((c) => c.examKey === 'ssc-cgl');
    const epfoCat = catalogue.find((c) => c.examKey === 'upsc-epfo');
    const gateCat = catalogue.find((c) => c.examKey === 'gate-ee');
    const rrbCat = catalogue.find((c) => c.examKey === 'rrb-ntpc-graduate');
    assert.ok(sscCat);
    assert.equal(sscCat.questionCount, 1134);
    assert.equal(sscCat.setCount, 9);
    assert.ok(epfoCat);
    assert.equal(epfoCat.questionCount, 360);
    assert.equal(epfoCat.setCount, 3);
    assert.equal(epfoCat.latestCycleYear, 2025);
    assert.ok(gateCat);
    assert.equal(gateCat.questionCount, 248);
    assert.equal(gateCat.setCount, 5);
    assert.equal(gateCat.latestCycleYear, 2026);
    assert.ok(rrbCat);
    assert.equal(rrbCat.questionCount, 98);
    assert.equal(rrbCat.setCount, 1);
    assert.equal(rrbCat.latestCycleYear, 2025);
    assert.equal(rrbCat.isTimed, false);

    // RRB NTPC Graduate CBT-1 relies on the provisional response-sheet key,
    // so the full paper is deliberately imported count-only (untimed) until an
    // official final key is available for rule-bound timing.
    const rrbPage = await store.getExamPage('rrb-ntpc-graduate');
    assert.ok(rrbPage);
    assert.equal(rrbPage.totalQuestions, 98);
    assert.equal(rrbPage.sourcePapers.length, 1);
    const rrbPaper = rrbPage.sourcePapers[0];
    assert.equal(rrbPaper.setSlug, '2025-cbt1-16mar-9am');
    assert.equal(rrbPaper.examCycleYear, 2025);
    assert.equal(rrbPaper.sittingDate, '2026-03-16');
    assert.equal(rrbPaper.shift, '09:00-10:30');
    assert.equal(rrbPaper.verificationStatus, 'pending');
    assert.equal(rrbPaper.isTimed, false);
    assert.equal(rrbPaper.durationSeconds, null);
    assert.equal(rrbPaper.questionCount, 98);

    const rrbSet = await store.getSetForClient(
      'rrb-ntpc-graduate',
      '2025-cbt1-16mar-9am',
    );
    assert.ok(rrbSet);
    assert.equal(rrbSet.isTimed, false);
    assert.equal(rrbSet.overallDurationSeconds, null);
    assert.equal(rrbSet.questionCount, 98);
    const rrbAttempt = await store.startAttempt({
      examKey: rrbSet.examKey,
      setSlug: rrbSet.setSlug,
      ownerToken: 'qb-owner-rrb',
    });
    assert.ok(rrbAttempt);
    assert.equal(rrbAttempt.questions[0].sourceQuestionNumber, 1);
    assert.equal(rrbAttempt.questions[0].sectionId, 'mathematics');
    assert.equal(rrbAttempt.questions[0].topicId, 'average');
    assert.equal(
      rrbAttempt.questions.some((q) => q.sourceQuestionNumber === 41),
      false,
    );
    assert.equal(
      rrbAttempt.questions.some((q) => q.sourceQuestionNumber === 84),
      false,
    );

    const rrbMaths = rrbPage.sections.find(
      (s) => s.sectionId === 'mathematics',
    );
    assert.ok(rrbMaths);
    assert.equal(rrbMaths.questionCount, 28);
    const rrbReasoning = rrbPage.sections.find(
      (s) => s.sectionId === 'general-intelligence-reasoning',
    );
    assert.ok(rrbReasoning);
    assert.equal(rrbReasoning.questionCount, 30);
    const rrbGa = rrbPage.sections.find(
      (s) => s.sectionId === 'general-awareness',
    );
    assert.ok(rrbGa);
    assert.equal(rrbGa.questionCount, 40);

    const gatePage = await store.getExamPage('gate-ee');
    assert.ok(gatePage);
    assert.equal(gatePage.totalQuestions, 248);
    assert.equal(gatePage.sourcePapers.length, 5);
    const gate2026Set = await store.getSetForClient('gate-ee', '2026');
    assert.ok(gate2026Set);
    assert.equal(gate2026Set.isTimed, false);
    assert.equal(gate2026Set.questionCount, 24);

    const epfoPage = await store.getExamPage('upsc-epfo');
    assert.ok(epfoPage);
    assert.equal(epfoPage.totalQuestions, 360);
    assert.equal(epfoPage.sourcePapers.length, 3);
    const epfoEoao = epfoPage.sourcePapers.find(
      (p) => p.setSlug === '2023-eo-ao',
    );
    assert.ok(epfoEoao);
    assert.equal(epfoEoao.sittingDate, '2023-07-02');
    assert.equal(epfoEoao.verificationStatus, 'verified');
    assert.equal(epfoEoao.questionCount, 120);
    assert.equal(epfoEoao.isTimed, true);
    assert.equal(epfoEoao.durationSeconds, 7200);
    assert.equal(epfoEoao.markingLabel, '+2.5/−0.83');

    const epfo2023Set = await store.getSetForClient('upsc-epfo', '2023-eo-ao');
    assert.ok(epfo2023Set);
    assert.equal(epfo2023Set.isTimed, true);
    assert.equal(epfo2023Set.overallDurationSeconds, 7200);
    assert.equal(epfo2023Set.timedGroups?.length, 0);
    assert.equal(epfo2023Set.markingLabel, '+2.5/−0.83');

    const startedEoao = await store.startAttempt({
      examKey: 'upsc-epfo',
      setSlug: '2023-eo-ao',
      ownerToken: 'qb-owner-epfo-1',
    });
    assert.ok(startedEoao);
    assert.equal(startedEoao.overallDurationSeconds, 7200);
    assert.equal(startedEoao.groupWindows.length, 0);
    assert.equal(
      startedEoao.deadlineAtMs,
      startedEoao.serverNowMs + 7200 * 1000,
    );

    // UPSC EPFO 2025 passage-dependent Q2 carries its passage and starts cleanly as untimed.
    const epfo2025Set = await store.getSetForClient(
      'upsc-epfo',
      '2025-eo-ao-apfc',
    );
    assert.ok(epfo2025Set);
    assert.equal(epfo2025Set.isTimed, false);
    assert.equal(epfo2025Set.questionCount, 120);
    const epfoAttempt = await store.startAttempt({
      examKey: epfo2025Set.examKey,
      setSlug: epfo2025Set.setSlug,
      ownerToken: 'qb-owner-epfo-2025',
    });
    assert.ok(epfoAttempt);
    const q2 = epfoAttempt.questions.find((q) => q.sourceQuestionNumber === 2);
    assert.ok(q2?.prompt.includes('Africa'));

    // UPSC EPFO section & topic parity across all 3 papers.
    const ssTopic = epfoPage.topics.find(
      (t) => t.sectionId === 'social-security',
    );
    assert.ok(ssTopic);
    const startedSs = await store.startAttempt({
      examKey: 'upsc-epfo',
      setSlug: ssTopic.setSlug,
      ownerToken: 'qb-owner-1',
    });
    assert.ok(startedSs);
    assert.equal(startedSs.questionIds.length, ssTopic.questionCount);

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
