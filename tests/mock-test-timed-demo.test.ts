import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createMockTestAttemptStore,
  defaultMockTestRuleRegistry,
  resolveGeneratedMock,
  resolveLocalMockTestAttemptStore,
} from '../src/lib/mock-test-rules.js';
import { coordinateFinalizeAfterSave } from '../components/mock-tests/timed-mock-demo.js';
import {
  TIMED_DEMO_EXAM_KEY,
  TIMED_DEMO_QUESTIONS,
  TIMED_DEMO_RULE,
  TIMED_DEMO_SET_SLUG,
  TIMED_DEMO_TITLE,
} from '../src/lib/mock-test-timed-demo.js';
import { POST as startDemoRoute } from '../app/mock-tests/timed-demo/start/route.js';
import { GET as resumeDemoRoute } from '../app/mock-tests/timed-demo/attempt/route.js';
import { POST as saveAnswerRoute } from '../app/mock-tests/timed-demo/answer/route.js';
import { POST as finalizeDemoRoute } from '../app/mock-tests/timed-demo/finalize/route.js';

test('Timed demo fake clock: save before deadline, reject at/after deadline, open next group, resume, and finalize 1s late', () => {
  let nowMs = 1_700_000_000_000;
  const store = createMockTestAttemptStore({ now: () => nowMs });

  const attempt = store.startAttempt({
    examKey: TIMED_DEMO_EXAM_KEY,
    setSlug: TIMED_DEMO_SET_SLUG,
    title: TIMED_DEMO_TITLE,
    questions: TIMED_DEMO_QUESTIONS,
    rule: TIMED_DEMO_RULE,
  });

  const t0 = nowMs;
  const g1Close = t0 + 30_000;
  const g2Close = t0 + 60_000;
  const g3Close = t0 + 80_000;

  // 1. Save just before Group 1 deadline is retained; at/after deadline is rejected
  nowMs = g1Close - 1;
  store.saveAnswer(attempt.attemptId, 'demo-m1', 'a'); // correct (+3)
  store.saveAnswer(attempt.attemptId, 'demo-r1', 'a'); // wrong (-1)

  nowMs = g1Close;
  assert.throws(
    () => store.saveAnswer(attempt.attemptId, 'demo-m1', 'b'),
    /locked/i,
  );

  // 2. Group 2 opens at boundary; reloading preserves attempt, accepted answers, and deadlines
  store.saveAnswer(attempt.attemptId, 'demo-e1', 'c'); // correct (+3)
  const resumed = store.getAttempt(attempt.attemptId);
  assert.equal(resumed?.deadlineAtMs, g3Close);
  assert.deepEqual(store.getAcceptedAnswers(attempt.attemptId), {
    'demo-m1': 'a',
    'demo-r1': 'a',
    'demo-e1': 'c',
  });

  // Group 3 (CKT qualifying) opens at g2Close
  nowMs = g2Close;
  store.saveAnswer(attempt.attemptId, 'demo-c1', 'd'); // correct (+3 qualifying)

  // 3. Finalizing 1 second AFTER the last deadline returns the score from saved answers
  nowMs = g3Close + 1000;
  const finalized = store.submitAttempt(attempt.attemptId, {
    'demo-m1': 'd', // ignored — grades strictly from server-accepted answers!
  });
  assert.equal(finalized.overallMarksScaled, 500); // +3 - 1 + 3 = 5 marks (out of 9 merit max)
  assert.equal(finalized.maxMarksScaled, 900);
  assert.equal(finalized.rawMaxMarksScaled, 1200);
  assert.deepEqual(finalized.counts, { correct: 3, incorrect: 1, skipped: 0 });

  // Repeat finalization returns the exact same score
  const repeat = store.submitAttempt(attempt.attemptId, {});
  assert.deepEqual(repeat, finalized);
});

test('Timed demo HTTP routes: start → save → resume → finalize flow strips answers before finalization', async () => {
  const startRes = await startDemoRoute();
  assert.equal(startRes.status, 200);
  const started = (await startRes.json()) as {
    attemptId: string;
    set: { questions: Array<Record<string, unknown>> };
    groupWindows: Array<{ groupId: string }>;
  };
  assert.ok(started.attemptId);
  assert.equal(started.groupWindows.length, 3);
  for (const q of started.set.questions) {
    assert.equal('correctOptionId' in q, false);
    assert.equal('explanation' in q, false);
  }

  // Save answer for Section I (demo-m1 = 'a')
  const saveRes = await saveAnswerRoute(
    new Request('http://localhost:8080/mock-tests/timed-demo/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attemptId: started.attemptId,
        questionId: 'demo-m1',
        optionId: 'a',
      }),
    }),
  );
  assert.equal(saveRes.status, 200);

  // Future group (demo-e1 in Section II) is rejected with 409
  const futureRes = await saveAnswerRoute(
    new Request('http://localhost:8080/mock-tests/timed-demo/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attemptId: started.attemptId,
        questionId: 'demo-e1',
        optionId: 'c',
      }),
    }),
  );
  assert.equal(futureRes.status, 409);

  // Resume returns the same attempt and acceptedAnswers
  const resumeRes = await resumeDemoRoute(
    new Request(
      `http://localhost:8080/mock-tests/timed-demo/attempt?attemptId=${encodeURIComponent(started.attemptId)}`,
    ),
  );
  assert.equal(resumeRes.status, 200);
  const resumed = (await resumeRes.json()) as {
    acceptedAnswers: Record<string, string | null>;
  };
  assert.equal(resumed.acceptedAnswers['demo-m1'], 'a');

  // Finalize grades from saved answers (demo-m1 correct = +3 marks, 3 skipped)
  const finRes = await finalizeDemoRoute(
    new Request('http://localhost:8080/mock-tests/timed-demo/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: started.attemptId }),
    }),
  );
  assert.equal(finRes.status, 200);
  const graded = (await finRes.json()) as {
    overallMarksScaled: number;
    maxMarksScaled: number;
    counts: { correct: number; incorrect: number; skipped: number };
  };
  assert.equal(graded.overallMarksScaled, 300);
  assert.equal(graded.maxMarksScaled, 900);
  assert.deepEqual(graded.counts, { correct: 1, incorrect: 0, skipped: 3 });

  // Repeated finalization returns the exact same result
  const repeatRes = await finalizeDemoRoute(
    new Request('http://localhost:8080/mock-tests/timed-demo/finalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId: started.attemptId }),
    }),
  );
  assert.equal(repeatRes.status, 200);
  assert.deepEqual(await repeatRes.json(), graded);
});

test('HMR compatibility: recreates incompatible cached store and reuses compatible store', () => {
  const holder: { __hodivoMockTestAttemptStore?: unknown } = {
    __hodivoMockTestAttemptStore: {
      startAttempt: () => null,
      // missing getAcceptedAnswers (old HMR shape)
    },
  };
  const recreated = resolveLocalMockTestAttemptStore(holder);
  assert.equal(typeof recreated.getAcceptedAnswers, 'function');
  assert.equal(typeof recreated.saveAnswer, 'function');

  // Calling again with compatible instance reuses the exact same store
  const reused = resolveLocalMockTestAttemptStore(holder);
  assert.strictEqual(reused, recreated);
});

test('Save/finalize coordination waits for delayed save and handles rejected late save cleanly', async () => {
  const events: string[] = [];
  const delayedSuccess = new Promise<boolean>((resolve) => {
    setTimeout(() => {
      events.push('save-settled');
      resolve(true);
    }, 10);
  });

  const didFinalize = await coordinateFinalizeAfterSave(
    delayedSuccess,
    async () => {
      events.push('finalized');
    },
  );
  assert.equal(didFinalize, true);
  assert.deepEqual(events, ['save-settled', 'finalized']);

  // Manual finalize aborts if pending save fails so student can retry
  const manualAborted = await coordinateFinalizeAfterSave(
    Promise.resolve(false),
    async () => {
      events.push('should-not-run');
    },
    { isAuto: false },
  );
  assert.equal(manualAborted, false);

  // Auto-finalize after deadline still runs even if a late save was rejected
  let autoRan = false;
  const autoFinalized = await coordinateFinalizeAfterSave(
    Promise.resolve(false),
    async () => {
      autoRan = true;
    },
    { isAuto: true },
  );
  assert.equal(autoFinalized, true);
  assert.equal(autoRan, true);
});

test('Demo questions have derived provenance and are ineligible for the official generated-mock pool', () => {
  for (const q of TIMED_DEMO_QUESTIONS) {
    assert.equal(q.answerSource, 'derived');
  }

  const officialPool = resolveGeneratedMock(
    defaultMockTestRuleRegistry,
    {
      examKey: 'ssc-cgl',
      stageId: 'tier-2',
      paperTypeId: 'paper-1',
      patternSelection: 'ssc-cgl-tier-2-paper-1-2024-v1',
    },
    TIMED_DEMO_QUESTIONS,
  );
  assert.equal(officialPool.available, false);
  for (const missing of officialPool.missingSections) {
    assert.equal(missing.available, 0);
  }
});
