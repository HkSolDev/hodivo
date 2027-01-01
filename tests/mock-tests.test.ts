import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PAPER_MODES,
  PREPARE_MODES,
  PrimaryNavigation,
  isPaperModeActive,
  resolveActiveNavHref,
} from '../components/layout/primary-navigation.js';
import Fastify from 'fastify';
import { MockTestPractice } from '../components/mock-tests/mock-test-practice.js';
import { MockTestExamView } from '../components/mock-tests/mock-test-exam-view.js';
import {
  canEnableTimedMock,
  getMockTestCatalogue,
  getMockTestExamPage,
  getMockTestSetForClient,
  getStoredQuestionsForSet,
  gradeMockTestSubmission,
  gradeQuestionList,
  validateMockTestFixture,
  type ExamRuleVersion,
  type StoredQuestionRecord,
} from '../src/lib/mock-tests.js';
import { localMockTestAttemptStore } from '../src/lib/mock-test-rules.js';
import { registerMockTestRoutes } from '../src/routes/mock-tests.js';
import { prisma } from '../src/db.js';

test('Papers and Typing navigation expose disclosure buttons and active route matching', () => {
  assert.deepEqual(
    PAPER_MODES.map((item) => ({ href: item.href, label: item.label })),
    [
      { href: '/papers', label: 'Previous Year Papers' },
      { href: '/mock-tests', label: 'Mock Tests' },
    ],
  );
  assert.equal(isPaperModeActive('/papers', '/papers'), true);
  assert.equal(isPaperModeActive('/mock-tests', '/mock-tests'), true);
  assert.equal(
    isPaperModeActive('/mock-tests/ssc-cgl/2024-tier-2-paper-1', '/mock-tests'),
    true,
  );
  assert.equal(resolveActiveNavHref('/mock-tests/ssc-cgl'), '/prepare');
  assert.equal(resolveActiveNavHref('/papers/ssc-cgl'), '/prepare');
  assert.equal(
    resolveActiveNavHref('/prepare/government/gate/electrical'),
    '/prepare',
  );
  assert.deepEqual(
    PREPARE_MODES.map((item) => item.href),
    ['/prepare/government', '/corporate/prepare', '/papers', '/mock-tests'],
  );

  const html = renderToStaticMarkup(React.createElement(PrimaryNavigation));
  assert.match(
    html,
    /<button[^>]*aria-expanded="false"[^>]*aria-label="[^"]*Typing[^"]*"/i,
  );
  assert.match(
    html,
    /<button[^>]*aria-expanded="false"[^>]*aria-label="[^"]*Prepare[^"]*"/i,
  );
});

test('Stage 1: Exam catalogue, exam page, and section/topic counts derive from the 7-question fixture', () => {
  const catalogue = getMockTestCatalogue();
  assert.equal(catalogue.length, 1);
  assert.equal(catalogue[0]!.groupId, 'ssc');
  assert.equal(catalogue[0]!.groupLabel, 'SSC');
  assert.equal(catalogue[0]!.examKey, 'ssc-cgl');

  const examPage = getMockTestExamPage('ssc-cgl');
  assert.ok(examPage);
  assert.equal(examPage.sourcePapers.length, 1);
  const [paper] = examPage.sourcePapers;
  assert.equal(paper!.examCycleYear, 2024);
  assert.equal(paper!.sittingDate, '2025-01-20');
  assert.equal(paper!.shift, null);
  assert.equal(paper!.verificationStatus, 'pending');

  assert.deepEqual(
    examPage.sections.map((s) => ({ id: s.sectionId, count: s.questionCount })),
    [
      { id: 'quantitative-aptitude', count: 3 },
      { id: 'reasoning', count: 1 },
      { id: 'english', count: 3 },
    ],
  );
  assert.equal(examPage.topics.length, 7);
});

test('Stage 1: Fixture validator rejects invalid option references and duplicate IDs', () => {
  assert.throws(
    () =>
      validateMockTestFixture({
        exam: {
          groupId: 'ssc',
          groupLabel: 'SSC',
          examKey: 'ssc-cgl',
          examName: 'SSC CGL',
          examFullName: 'SSC CGL',
        },
        sourcePaper: {
          id: 'p1',
          examKey: 'ssc-cgl',
          examCycleYear: 2024,
          stageId: 'tier-2',
          stageLabel: 'Tier II',
          paperTypeId: 'paper-1',
          paperTypeLabel: 'Paper 1',
          title: 'Test',
          sittingDate: '2025-01-20',
          shift: null,
          language: 'en',
          verificationStatus: 'pending',
          examPaperId: null,
        },
        questions: [
          {
            id: 'p1-q1',
            sourcePaperId: 'p1',
            sourceQuestionNumber: 1,
            officialQuestionId: null,
            language: 'en',
            questionType: 'single-choice',
            sectionId: 'quantitative-aptitude',
            topicId: 'algebra',
            prompt: '1 + 1 = ?',
            options: [
              { id: 'a', text: '1' },
              { id: 'b', text: '2' },
            ],
            correctOptionId: 'z',
            answerSource: 'derived',
            explanation: '2',
          },
        ],
      }),
    /correctOptionId/,
  );
});

test('Stage 1: Client payload strips answers and explanations, and server grades full, section, and retry attempts', () => {
  const fullSet = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(fullSet);
  assert.equal(fullSet.questions.length, 7);
  for (const q of fullSet.questions) {
    assert.ok(q.id.startsWith('ssc-cgl-2024-t2-p1-q'));
    assert.equal('correctOptionId' in q, false);
    assert.equal('answerSource' in q, false);
    assert.equal('explanation' in q, false);
  }

  const graded = gradeMockTestSubmission('ssc-cgl', '2024-tier-2-paper-1', {
    'ssc-cgl-2024-t2-p1-q3': 'c',
    'ssc-cgl-2024-t2-p1-q5': 'a',
  });
  assert.ok(graded);
  assert.deepEqual(graded.counts, { correct: 1, incorrect: 1, skipped: 5 });
  assert.equal(
    graded.review.find((r) => r.id === 'ssc-cgl-2024-t2-p1-q5')
      ?.derivedAnswerOptionId,
    'c',
  );

  // Section practice grades only the 3 Quantitative Aptitude questions
  const sectionGraded = gradeMockTestSubmission(
    'ssc-cgl',
    'section-quantitative-aptitude',
    { 'ssc-cgl-2024-t2-p1-q3': 'c' },
  );
  assert.ok(sectionGraded);
  assert.deepEqual(sectionGraded.counts, {
    correct: 1,
    incorrect: 0,
    skipped: 2,
  });

  // Retry grades only the subset of question IDs in the retry attempt
  const retryGraded = gradeMockTestSubmission(
    'ssc-cgl',
    '2024-tier-2-paper-1',
    { 'ssc-cgl-2024-t2-p1-q5': 'c' },
    ['ssc-cgl-2024-t2-p1-q5', 'ssc-cgl-2024-t2-p1-q7'],
  );
  assert.ok(retryGraded);
  assert.deepEqual(retryGraded.counts, {
    correct: 1,
    incorrect: 0,
    skipped: 1,
  });
  assert.equal(retryGraded.review.length, 2);
});

test('Stage 2: MockTestPractice requires an explicit start before showing questions', () => {
  const fullSet = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(fullSet);
  const html = renderToStaticMarkup(
    React.createElement(MockTestPractice, { set: fullSet }),
  );
  assert.match(html, /Start practice/);
  assert.match(html, /<strong>7<\/strong> <span>questions</);
  assert.doesNotMatch(html, /Question 1 of 7|If a:b = 2:3/);
});

test('Stage 2: Topic preview shows its question count and exam page groups topics under sections', async () => {
  const topicSet = getMockTestSetForClient(
    'ssc-cgl',
    'topic-quantitative-aptitude--ratio-and-proportion',
  );
  assert.ok(topicSet);
  assert.equal(topicSet.questionCount, 1);
  const topicHtml = renderToStaticMarkup(
    React.createElement(MockTestPractice, { set: topicSet }),
  );
  // The fixture has no exam pace, so the setup form starts untimed.
  assert.match(topicHtml, /Topic: <strong>Ratio And Proportion<\/strong>/);
  assert.match(topicHtml, /1 question, no time limit/);

  const examData = getMockTestExamPage('ssc-cgl');
  assert.ok(examData);
  const pageHtml = renderToStaticMarkup(
    React.createElement(MockTestExamView, { data: examData }),
  );
  assert.match(pageHtml, /Practice by section &amp; topic/);
  assert.match(pageHtml, /Quantitative Aptitude/);
  assert.match(pageHtml, /Ratio And Proportion/);
  assert.match(pageHtml, /Ranking And Order/);
  assert.match(pageHtml, /One Word Substitution/);
  // Section and topic practice now has a timer choice.
  assert.doesNotMatch(
    pageHtml,
    /· (<!-- -->)?Untimed|topic practice are untimed/,
  );
});

test('Stage 2: Fastify /api/mock-tests/:examKey/:setSlug/submit requires sign-in, validates payloads, and local store grades full attempt', async () => {
  const app = Fastify();
  const fakeAuth = {
    api: {
      getSession: async ({ headers }: { headers: Headers }) =>
        headers.get('cookie')?.includes('session=valid')
          ? {
              user: { id: 'user-1', email: 'student@example.com' },
              session: {
                id: 'sess-1',
                expiresAt: new Date(Date.now() + 60_000),
              },
            }
          : null,
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, fakeAuth, prisma, prisma);

  const unauthenticatedStart = await app.inject({
    method: 'POST',
    url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/start',
  });
  assert.equal(unauthenticatedStart.statusCode, 401);

  const unauthenticatedSubmit = await app.inject({
    method: 'POST',
    url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/submit',
    payload: { attemptId: 'unknown-id', answers: {} },
  });
  assert.equal(unauthenticatedSubmit.statusCode, 401);

  const missingAttemptId = await app.inject({
    method: 'POST',
    url: '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1/submit',
    headers: { cookie: 'session=valid' },
    payload: { answers: {} },
  });
  assert.equal(missingAttemptId.statusCode, 400);

  const notFound = await app.inject({
    method: 'POST',
    url: '/api/mock-tests/ssc-cgl/Invalid_Slug/submit',
    headers: { cookie: 'session=valid' },
    payload: { attemptId: 'unknown-id', answers: {} },
  });
  assert.equal(notFound.statusCode, 404);
  await app.close();

  const stored = getStoredQuestionsForSet('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(stored);
  const attempt = localMockTestAttemptStore.startAttempt({
    examKey: 'ssc-cgl',
    setSlug: '2024-tier-2-paper-1',
    title: stored.title,
    questions: stored.questions,
    rule: null,
  });

  assert.throws(
    () =>
      localMockTestAttemptStore.submitAttempt(attempt.attemptId, {
        'non-existent-q999': 'a',
      }),
    /Question/i,
  );
  assert.throws(
    () =>
      localMockTestAttemptStore.submitAttempt(attempt.attemptId, {
        'ssc-cgl-2024-t2-p1-q3': 'z',
      }),
    /option/i,
  );

  const payload = localMockTestAttemptStore.submitAttempt(attempt.attemptId, {
    'ssc-cgl-2024-t2-p1-q3': 'c',
    'ssc-cgl-2024-t2-p1-q5': 'a',
  });
  assert.deepEqual(payload.counts, { correct: 1, incorrect: 1, skipped: 5 });
  assert.equal(
    payload.review.find((r) => r.id === 'ssc-cgl-2024-t2-p1-q5')
      ?.derivedAnswerOptionId,
    'c',
  );
  assert.deepEqual(payload.retryQuestionIds, [
    'ssc-cgl-2024-t2-p1-q5',
    'ssc-cgl-2024-t2-p1-q7',
    'ssc-cgl-2024-t2-p1-q45',
    'ssc-cgl-2024-t2-p1-q64',
    'ssc-cgl-2024-t2-p1-q72',
    'ssc-cgl-2024-t2-p1-q76',
  ]);
});

test('Regression: Q3 from two different source papers with different answers grades against its own paper answer regardless of attempt position', () => {
  const paper101Q3: StoredQuestionRecord = {
    id: 'paper-101-q3',
    sourcePaperId: 'paper-101',
    sourceQuestionNumber: 3,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'quantitative-aptitude',
    topicId: 'ratio-and-proportion',
    prompt: 'Shift 1 Q3',
    options: [
      { id: 'a', text: '10' },
      { id: 'b', text: '20' },
      { id: 'c', text: '30' },
      { id: 'd', text: '40' },
    ],
    correctOptionId: 'c',
    answerSource: 'derived',
    explanation: 'Shift 1 answer is c.',
  };

  const paper102Q3: StoredQuestionRecord = {
    id: 'paper-102-q3',
    sourcePaperId: 'paper-102',
    sourceQuestionNumber: 3,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'quantitative-aptitude',
    topicId: 'algebra',
    prompt: 'Shift 2 Q3',
    options: [
      { id: 'a', text: '5' },
      { id: 'b', text: '6' },
      { id: 'c', text: '7' },
      { id: 'd', text: '8' },
    ],
    correctOptionId: 'a',
    answerSource: 'derived',
    explanation: 'Shift 2 answer is a.',
  };

  // Place paper-102-q3 second in the attempt (index 1) and answer only paper-102-q3 with 'a'
  const graded = gradeQuestionList([paper101Q3, paper102Q3], {
    'paper-102-q3': 'a',
  });
  assert.deepEqual(graded.counts, { correct: 1, incorrect: 0, skipped: 1 });
  assert.equal(graded.review[0]!.id, 'paper-101-q3');
  assert.equal(graded.review[0]!.status, 'skipped');
  assert.equal(graded.review[1]!.id, 'paper-102-q3');
  assert.equal(graded.review[1]!.sourceQuestionNumber, 3);
  assert.equal(graded.review[1]!.status, 'correct');
  assert.equal(graded.review[1]!.derivedAnswerOptionId, 'a');
  assert.deepEqual(graded.retryQuestionIds, ['paper-101-q3']);
});

test('Stage 3: Draft exam rules cannot enable an official timed mock', () => {
  const draftRule: ExamRuleVersion = {
    id: 'ssc-cgl-tier-2-paper-1-2024-draft',
    examKey: 'ssc-cgl',
    stageId: 'tier-2',
    paperTypeId: 'paper-1',
    version: '2024.1',
    coveredCycles: [2024],
    verificationStatus: 'pending',
    sourceUrl: null,
    sourceReference: null,
    overallDurationSeconds: 8100,
    sections: [
      {
        sectionId: 'quantitative-aptitude',
        label: 'Mathematical Abilities',
        questionQuota: 30,
        qualifyingOnly: false,
        durationSeconds: 3600,
        allowRevisit: false,
      },
    ],
    markingScale: 100,
    correctAwardScaled: 300,
    incorrectPenaltyScaled: 100,
    blankAwardScaled: 0,
  };
  assert.equal(
    canEnableTimedMock(draftRule, { 'quantitative-aptitude': 30 }),
    false,
  );
  assert.equal(
    canEnableTimedMock(
      { ...draftRule, verificationStatus: 'verified' },
      { 'quantitative-aptitude': 3 },
    ),
    false,
  );
  assert.equal(
    canEnableTimedMock(
      { ...draftRule, verificationStatus: 'verified' },
      { 'quantitative-aptitude': 30 },
    ),
    true,
  );
});

test('MSQ grades the full selection in any order', () => {
  const base = getStoredQuestionsForSet('ssc-cgl', '2024-tier-2-paper-1')
    ?.questions[0];
  assert.ok(base);
  const [a, b, c] = base.options;
  const question = { ...base, correctOptionIds: [a.id, b.id] };
  for (const [selection, expected] of [
    [[b.id, a.id], 'correct'],
    [[a.id], 'incorrect'],
    [[a.id, b.id, c.id], 'incorrect'],
    [null, 'skipped'],
  ] as const) {
    assert.equal(
      gradeQuestionList([question], { [question.id]: selection }).review[0]
        .status,
      expected,
    );
  }
});
