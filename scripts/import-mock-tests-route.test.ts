import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';

const TEST_INGEST_TOKEN = 'test-ingest-token-1234567890abcdef';

const SAMPLE_RULE = {
  id: 'ssc-cgl-tier-2-paper-1-2024-v1',
  examKey: 'ssc-cgl',
  stageId: 'tier-2',
  paperTypeId: 'paper-1',
  version: '2024.1',
  coveredCycles: [2024],
  verificationStatus: 'verified',
  sources: [],
  sections: [{ sectionId: 'quantitative-aptitude', questionQuota: 30 }],
};

const SAMPLE_PAPER = {
  exam: {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
  },
  sourcePaper: {
    sourcePaperId: 'ssc-cgl-2026-t2-p1-sample',
    setSlug: '2026-tier-2-paper-1-sample',
    title: 'SSC CGL 2026 Tier-II · Sample',
    examCycleYear: 2026,
    stageId: 'tier-2',
    stageLabel: 'Tier II',
    paperTypeId: 'paper-1',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2026-02-01',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  questionIds: ['ssc-cgl-2026-t2-p1-sample-q1'],
  questions: [
    {
      id: 'ssc-cgl-2026-t2-p1-sample-q1',
      sourcePaperId: 'ssc-cgl-2026-t2-p1-sample',
      sourceQuestionNumber: 1,
      sectionId: 'quantitative-aptitude',
      topicId: 'algebra',
      language: 'en',
      prompt: 'What is 2 + 2?',
      options: [
        { id: 'a', text: '3' },
        { id: 'b', text: '4' },
      ],
      correctOptionId: 'b',
      answerSource: 'official_final',
      explanation: '2 + 2 = 4.',
    },
  ],
};

test('POST /api/admin/import-mock-tests rejects unauthenticated and invalid payloads, and writes to primary and slave', async () => {
  const recordedTargets: string[] = [];
  const app = buildApp(
    undefined,
    { ...process.env, INGEST_TOKEN: TEST_INGEST_TOKEN, AUTH_ENABLED: 'false' },
    undefined,
    undefined,
    undefined,
    {
      importMockTestPaperFn: async (targetName, _db, payload) => {
        recordedTargets.push(
          `${targetName}:${payload.paper.sourcePaper.setSlug}`,
        );
        return {
          ruleId: payload.rule?.id ?? payload.ruleVersionId ?? null,
          sourcePaperId: payload.paper.sourcePaper.sourcePaperId,
          setId: `${payload.paper.exam.examKey}:${payload.paper.sourcePaper.setSlug}`,
          questionCount: payload.paper.questions.length,
          isCountOnly: payload.mode === 'count-only',
        };
      },
    },
  );

  try {
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/admin/import-mock-tests',
      payload: { rule: SAMPLE_RULE, paper: SAMPLE_PAPER },
    });
    assert.equal(unauth.statusCode, 401);

    const badPayload = await app.inject({
      method: 'POST',
      url: '/api/admin/import-mock-tests',
      headers: { authorization: `Bearer ${TEST_INGEST_TOKEN}` },
      payload: {
        paper: {
          ...SAMPLE_PAPER,
          questions: [
            {
              ...SAMPLE_PAPER.questions[0],
              answerSource: 'invented_source',
            },
          ],
        },
      },
    });
    assert.equal(badPayload.statusCode, 400);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/admin/import-mock-tests',
      headers: { authorization: `Bearer ${TEST_INGEST_TOKEN}` },
      payload: { rule: SAMPLE_RULE, paper: SAMPLE_PAPER },
    });
    assert.equal(ok.statusCode, 200);
    const body = ok.json() as {
      status: string;
      results: Array<{ target: string; setId: string; questionCount: number }>;
    };
    assert.equal(body.status, 'ok');
    assert.equal(body.results.length, 2);
    assert.deepEqual(recordedTargets, [
      'primary:2026-tier-2-paper-1-sample',
      'slave:2026-tier-2-paper-1-sample',
    ]);
  } finally {
    await app.close();
  }
});
