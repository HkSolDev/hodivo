import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type FormEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Fastify from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/index.js';
import {
  MAX_QUESTION_SECONDS,
  MAX_QUESTION_SECONDS_KEYS,
  mergeQuestionSeconds,
  cleanQuestionSeconds,
} from '../src/lib/mock-practice';
import {
  getMockTestSetForClient,
  type ClientMockTestSet,
} from '../src/lib/mock-tests';
import { importMockTestsV0 } from '../src/lib/mock-test-importer';
import { registerMockTestRoutes } from '../src/routes/mock-tests';
import { syncMockTestAttempt } from '../src/worker/sync-worker';
import {
  clearStoredQuestionMs,
  createQuestionTimeTracker,
  isTimeUp,
  readStoredQuestionMs,
  writeStoredQuestionMs,
} from '../components/mock-tests/player/question-time';
import { useAttemptState } from '../components/mock-tests/player/use-attempt-state';
import { useAnswerSaving } from '../components/mock-tests/player/use-answer-saving';
import { useSubmitAttempt } from '../components/mock-tests/player/use-submit-attempt';
import { useStartAttempt } from '../components/mock-tests/player/use-start-attempt';
import {
  MockTestResultsView,
  type MockTestDisplayResult,
} from '../components/mock-tests/results/results-view';

test('tracker counts only while active and visible, accumulates revisits and caps', () => {
  let now = 1_000;
  const tracker = createQuestionTimeTracker(() => now);

  now += 10_000;
  assert.deepEqual(tracker.snapshot(), {});

  tracker.setActive('q1', true);
  now += 4_600;
  tracker.setVisible(false);
  now += 30_000;
  tracker.setVisible(true);
  now += 1_500;
  tracker.setActive('q2');
  now += 7_200;
  tracker.setActive('q1');
  now += 900;
  // q1 = 4600 + 1500 + 900 = 7000ms (7s); q2 = 7200ms (7s); hidden 30s excluded.
  assert.deepEqual(tracker.snapshot(), { q1: 7, q2: 7 });

  tracker.setActive(null);
  now += 20_000;
  assert.deepEqual(tracker.snapshot(), { q1: 7, q2: 7 });

  tracker.hydrate({ q1: 3, q2: 12, q3: MAX_QUESTION_SECONDS + 50 });
  assert.deepEqual(tracker.snapshot(new Set(['q1', 'q2', 'q3'])), {
    q1: 7,
    q2: 12,
    q3: MAX_QUESTION_SECONDS,
  });
  assert.deepEqual(tracker.snapshot(new Set(['q1'])), { q1: 7 });

  tracker.reset();
  assert.deepEqual(tracker.snapshot(), {});
});

test('draft storage survives reload and ignores corrupt data', (t) => {
  const store = new Map<string, string>();
  const prev = (globalThis as { sessionStorage?: Storage }).sessionStorage;
  (globalThis as { sessionStorage?: Partial<Storage> }).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  t.after(() => {
    (globalThis as { sessionStorage?: Storage }).sessionStorage = prev;
  });

  writeStoredQuestionMs('att-1', {});
  assert.equal(readStoredQuestionMs('att-1'), null);

  writeStoredQuestionMs('att-1', { q1: 12_400, q2: 8_900 });
  assert.deepEqual(readStoredQuestionMs('att-1'), { q1: 12_400, q2: 8_900 });

  const resumed = createQuestionTimeTracker(() => 0);
  resumed.hydrate({ q1: 10 });
  resumed.hydrateMs(readStoredQuestionMs('att-1'));
  assert.deepEqual(resumed.snapshot(), { q1: 12, q2: 8 });

  clearStoredQuestionMs('att-1');
  assert.equal(readStoredQuestionMs('att-1'), null);

  store.set('hodivo-mock-question-time:att-bad', '{not-json');
  assert.equal(readStoredQuestionMs('att-bad'), null);
});

test('cleanQuestionSeconds drops bad entries and merge stays monotonic', () => {
  assert.deepEqual(
    cleanQuestionSeconds({ q1: 0, q2: 45, q3: MAX_QUESTION_SECONDS }),
    { q1: 0, q2: 45, q3: MAX_QUESTION_SECONDS },
  );
  for (const bad of [null, undefined, [], '10', 10]) {
    assert.deepEqual(cleanQuestionSeconds(bad), {});
  }
  for (const bad of [
    { q1: -1 },
    { q1: 1.5 },
    { q1: Number.NaN },
    { q1: '10' },
    { q1: MAX_QUESTION_SECONDS + 1 },
    { '': 5 },
    { ['a'.repeat(121)]: 5 },
    JSON.parse('{"__proto__": 5}'),
    { constructor: 5 },
  ]) {
    assert.deepEqual(cleanQuestionSeconds({ ...bad, ok: 3 }), { ok: 3 });
  }
  const tooMany = Object.fromEntries(
    Array.from({ length: MAX_QUESTION_SECONDS_KEYS + 1 }, (_, i) => [
      `q${i}`,
      1,
    ]),
  );
  assert.deepEqual(cleanQuestionSeconds(tooMany), {});
  assert.deepEqual(
    mergeQuestionSeconds({ q1: 20, q2: 5 }, { q1: 12, q2: 18, q3: 0 }),
    { q1: 20, q2: 18, q3: 0 },
  );
});

test('no time is counted once a timed attempt is over', () => {
  const base = {
    isTimedMode: true,
    groupWindows: [],
    serverDeadlineMs: 10_000,
    nowMs: 9_000,
    clockOffsetMs: 0,
  };
  assert.equal(isTimeUp(base), false);
  assert.equal(isTimeUp({ ...base, clockOffsetMs: 1_000 }), true);
  assert.equal(isTimeUp({ ...base, isTimedMode: false, nowMs: 20_000 }), false);
  const grouped = {
    ...base,
    serverDeadlineMs: null,
    groupWindows: [{ closesAtMs: 5_000 }, { closesAtMs: 12_000 }],
  };
  assert.equal(isTimeUp(grouped), false);
  assert.equal(isTimeUp({ ...grouped, nowMs: 12_000 }), true);
});

test('player saves questionSeconds with answer, mark and submit without extra requests', async (t) => {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init?: RequestInit) => {
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      requests.push({ url, body });
      if (url.endsWith('/start')) {
        return Response.json({
          attemptId: 'att-2',
          questionIds: ['q1'],
          questions: set.questions,
        });
      }
      return Response.json(
        url.endsWith('/submit')
          ? {
              attemptId: 'att-1',
              examKey: 'ssc-cgl',
              setSlug: 'demo',
              title: 'Demo',
              counts: { correct: 1, incorrect: 0, skipped: 0 },
              review: [],
              retryQuestionIds: [],
              questionSeconds: { q1: 25 },
            }
          : { serverNowMs: 1000 },
      );
    },
  );
  const prevRaf = (
    globalThis as { requestAnimationFrame?: typeof requestAnimationFrame }
  ).requestAnimationFrame;
  (
    globalThis as {
      requestAnimationFrame?: (cb: FrameRequestCallback) => number;
    }
  ).requestAnimationFrame = () => 0;
  t.after(() => {
    (
      globalThis as { requestAnimationFrame?: typeof requestAnimationFrame }
    ).requestAnimationFrame = prevRaf;
  });

  const set = {
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    setSlug: 'demo',
    kind: 'source-paper',
    title: 'Demo',
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    examCycleYear: 2024,
    sittingDate: null,
    shift: null,
    verificationStatus: 'pending',
    previewNote: '',
    questionCount: 1,
    questions: [
      {
        id: 'q1',
        sourcePaperId: 'p1',
        sourceQuestionNumber: 1,
        sectionId: 'math',
        sectionLabel: 'Math',
        topicId: 'algebra',
        topicLabel: 'Algebra',
        prompt: '1+1?',
        options: [{ id: 'a', text: '2' }],
      },
    ],
  } as unknown as ClientMockTestSet;

  let state!: ReturnType<typeof useAttemptState>;
  let saving!: ReturnType<typeof useAnswerSaving>;
  let handleSubmit!: ReturnType<typeof useSubmitAttempt>;
  let startActions!: ReturnType<typeof useStartAttempt>;
  function Probe() {
    // The student has already seen the confirm popup.
    state = { ...useAttemptState(set, 'att-1'), confirmingSkip: true };
    saving = useAnswerSaving(set, state);
    handleSubmit = useSubmitAttempt(
      set,
      state,
      {
        allAttemptQuestions: [...set.questions],
        activeQuestions: [...set.questions],
        currentQuestion: set.questions[0],
        answeredCount: 1,
        markedCount: 0,
        blankCount: 0,
        invalidNatCount: 0,
        isQuestionAnswered: () => true,
        isQuestionMarked: () => false,
        jumpToQuestion: () => {},
      },
      saving,
      {
        activeGroup: null,
        activeGroupMeta: undefined,
        finalDeadlineMs: null,
        remainingMs: null,
        fiveMinuteWarning: false,
        warningAnnouncement: null,
        markingLabel: null,
        serverNow: 0,
      },
    );
    startActions = useStartAttempt(set, state, () => {});
    return null;
  }
  renderToStaticMarkup(createElement(Probe));

  state.questionTimeRef.current.hydrate({ q1: 18, foreign: 99 });
  saving.selectOption('q1', 'a');
  await state.pendingSaveRef.current;

  saving.toggleMark('q1', true);
  await saving.pendingMarkRef.current;

  state.questionTimeRef.current.hydrate({ q1: 25 });
  await handleSubmit({
    preventDefault() {},
  } as FormEvent<HTMLFormElement>);

  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((r) => r.url),
    [
      '/mock-tests/ssc-cgl/demo/answer',
      '/mock-tests/ssc-cgl/demo/mark',
      '/mock-tests/ssc-cgl/demo/submit',
    ],
  );
  assert.deepEqual(requests[0]!.body.questionSeconds, { q1: 18 });
  assert.deepEqual(requests[1]!.body.questionSeconds, { q1: 18 });
  assert.deepEqual(requests[2]!.body.questionSeconds, { q1: 25 });

  await startActions.handlePracticeAgain();
  assert.deepEqual(state.questionTimeRef.current.snapshot(), {});
});

test('results review shows time per question and omits it on old attempts', () => {
  const fullSet = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1');
  assert.ok(fullSet);
  const [q1, q2] = fullSet.questions;
  assert.ok(q1 && q2);
  const baseResult: MockTestDisplayResult = {
    examKey: fullSet.examKey,
    setSlug: fullSet.setSlug,
    title: fullSet.title,
    counts: { correct: 1, incorrect: 0, skipped: 1 },
    review: [
      {
        id: q1.id,
        sourceQuestionNumber: q1.sourceQuestionNumber,
        sectionId: q1.sectionId,
        sectionLabel: q1.sectionLabel,
        topicId: q1.topicId,
        topicLabel: q1.topicLabel,
        selectedOptionId: 'c',
        derivedAnswerOptionId: 'c',
        answerSource: 'derived',
        explanation: null,
        status: 'correct',
      },
      {
        id: q2.id,
        sourceQuestionNumber: q2.sourceQuestionNumber,
        sectionId: q2.sectionId,
        sectionLabel: q2.sectionLabel,
        topicId: q2.topicId,
        topicLabel: q2.topicLabel,
        selectedOptionId: null,
        derivedAnswerOptionId: 'c',
        answerSource: 'derived',
        explanation: null,
        status: 'skipped',
      },
    ],
    retryQuestionIds: [q2.id],
  };

  const withTimeHtml = renderToStaticMarkup(
    createElement(MockTestResultsView, {
      set: fullSet,
      result: { ...baseResult, questionSeconds: { [q1.id]: 75 } },
    }),
  );
  assert.match(withTimeHtml, /Time 1:15/);
  assert.equal((withTimeHtml.match(/Time \d+:\d{2}/g) ?? []).length, 1);

  const oldAttemptHtml = renderToStaticMarkup(
    createElement(MockTestResultsView, {
      set: fullSet,
      result: baseResult,
    }),
  );
  assert.doesNotMatch(oldAttemptHtml, /Time \d+:\d{2}/);
});

test('syncMockTestAttempt copies questionSeconds and nulls to replica', async () => {
  for (const questionSeconds of [{ q1: 42 }, null]) {
    let upserted:
      | {
          create: { questionSeconds: unknown };
          update: { questionSeconds: unknown };
        }
      | undefined;
    const master = {
      examRuleVersion: { findMany: async () => [] },
      mockTestAttempt: {
        findUnique: async () => ({
          id: 'att-sync',
          setId: 'set-1',
          practiceSlug: null,
          durationSeconds: null,
          markedQuestionIds: null,
          questionSeconds,
          ownerToken: 'user:1',
          questionIds: ['q1'],
          questionSnapshots: [],
          ruleVersionId: null,
          ruleVersion: null,
          selections: {},
          status: 'in_progress',
          result: null,
          priorAttemptId: null,
          finalizedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
    } as unknown as PrismaClient;
    const slaveTx = {
      $executeRaw: async () => 0,
      mockTestSet: { findUnique: async () => ({ id: 'set-1' }) },
      examRuleVersion: { findMany: async () => [] },
      mockTestAttempt: {
        upsert: async (args: {
          create: { questionSeconds: unknown };
          update: { questionSeconds: unknown };
        }) => {
          upserted = args;
        },
      },
    };
    const slave = {
      $transaction: async (fn: (tx: typeof slaveTx) => Promise<void>) =>
        fn(slaveTx),
    } as unknown as PrismaClient;

    await syncMockTestAttempt('att-sync', master, slave);
    assert.ok(upserted);
    const expected = questionSeconds ?? Prisma.DbNull;
    assert.deepEqual(upserted.create.questionSeconds, expected);
    assert.deepEqual(upserted.update.questionSeconds, expected);
  }
});

test('server cleans, persists, resumes and freezes questionSeconds by owner', async (t) => {
  const url = process.env.DATABASE_URL;
  if (!url) return t.skip('DATABASE_URL is required.');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const app = Fastify();
  const auth = {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const id = headers.get('x-user');
        return id
          ? {
              user: { id },
              session: { expiresAt: new Date(Date.now() + 60_000) },
            }
          : null;
      },
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];
  registerMockTestRoutes(app, auth, db, db);
  const owner = `qtime-${Date.now()}`;
  t.after(async () => {
    await db.mockTestAttempt.deleteMany({
      where: { ownerToken: `user:${owner}` },
    });
    await app.close();
    await db.$disconnect();
  });
  await importMockTestsV0(db);

  const paper = '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1';
  const post = (action: string, payload?: object, as = owner) =>
    app.inject({
      method: 'POST',
      url: `${paper}/${action}`,
      headers: { 'x-user': as },
      ...(payload && { payload }),
    });
  const resume = (attemptId: string, as = owner) =>
    app.inject({
      url: `${paper}/attempt?attemptId=${encodeURIComponent(attemptId)}`,
      headers: { 'x-user': as },
    });

  const started = (await post('start')).json() as {
    attemptId: string;
    questionIds: string[];
  };
  const [q1, q2] = started.questionIds;
  assert.ok(q1 && q2);
  const q1Row = await db.mockQuestion.findUniqueOrThrow({ where: { id: q1 } });
  const opt = q1Row.correctOptionId;

  // Save with answer (including 0s), then merge monotonically with mark.
  assert.equal(
    (
      await post('answer', {
        attemptId: started.attemptId,
        questionId: q1,
        optionId: opt,
        questionSeconds: { [q1]: 15, [q2]: 0 },
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (
      await post('mark', {
        attemptId: started.attemptId,
        questionId: q2,
        marked: true,
        questionSeconds: { [q1]: 10, [q2]: 22 },
      })
    ).statusCode,
    200,
  );

  // Resume returns merged questionSeconds; other users cannot read or write.
  const resumed = (await resume(started.attemptId)).json() as {
    questionSeconds: Record<string, number>;
  };
  assert.deepEqual(resumed.questionSeconds, { [q1]: 15, [q2]: 22 });
  assert.equal((await resume(started.attemptId, 'other-user')).statusCode, 404);
  assert.equal(
    (
      await post(
        'answer',
        {
          attemptId: started.attemptId,
          questionId: q1,
          optionId: opt,
          questionSeconds: { [q1]: 99 },
        },
        'other-user',
      )
    ).statusCode,
    404,
  );

  // A bad timing value is dropped; the answer, mark and submit still save.
  for (const bad of [
    { unknownQuestion: 5 },
    { [q1]: -1 },
    { [q1]: 1.5 },
    { [q1]: MAX_QUESTION_SECONDS + 1 },
    'invalid',
  ]) {
    for (const [action, body] of [
      ['answer', { questionId: q1, optionId: opt }],
      ['mark', { questionId: q1, marked: false }],
    ] as const) {
      const response = await post(action, {
        attemptId: started.attemptId,
        ...body,
        questionSeconds: bad,
      });
      assert.equal(response.statusCode, 200);
    }
  }
  assert.deepEqual((await resume(started.attemptId)).json().questionSeconds, {
    [q1]: 15,
    [q2]: 22,
  });

  // Submit merges final questionSeconds and freezes the attempt.
  const submitted = await post('submit', {
    attemptId: started.attemptId,
    answers: { [q1]: opt },
    questionSeconds: { [q1]: 30, [q2]: -1, unknownQuestion: 5 },
  });
  assert.equal(submitted.statusCode, 200);
  assert.deepEqual(submitted.json().questionSeconds, { [q1]: 30, [q2]: 22 });

  // After finalize: answer/mark rejected (400) and repeat submit cannot alter time.
  assert.equal(
    (
      await post('answer', {
        attemptId: started.attemptId,
        questionId: q1,
        optionId: opt,
        questionSeconds: { [q1]: 500 },
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await post('mark', {
        attemptId: started.attemptId,
        questionId: q1,
        marked: false,
        questionSeconds: { [q1]: 500 },
      })
    ).statusCode,
    400,
  );
  const resubmitted = await post('submit', {
    attemptId: started.attemptId,
    answers: { [q1]: opt },
    questionSeconds: { [q1]: 500 },
  });
  assert.equal(resubmitted.statusCode, 200);
  assert.deepEqual(resubmitted.json().questionSeconds, { [q1]: 30, [q2]: 22 });

  const finalizedResume = (await resume(started.attemptId)).json() as {
    questionSeconds: Record<string, number>;
    result: { questionSeconds?: Record<string, number> };
  };
  assert.deepEqual(finalizedResume.questionSeconds, { [q1]: 30, [q2]: 22 });
  assert.deepEqual(finalizedResume.result.questionSeconds, {
    [q1]: 30,
    [q2]: 22,
  });

  // Old attempt without questionSeconds returns null and omits it from result.
  const legacy = (await post('start')).json() as { attemptId: string };
  const legacySubmit = await post('submit', {
    attemptId: legacy.attemptId,
    answers: {},
  });
  assert.equal(legacySubmit.statusCode, 200);
  assert.equal('questionSeconds' in legacySubmit.json(), false);
  const legacyResume = (await resume(legacy.attemptId)).json() as {
    questionSeconds: Record<string, number> | null;
    result: Record<string, unknown>;
  };
  assert.equal(legacyResume.questionSeconds, null);
  assert.equal('questionSeconds' in legacyResume.result, false);
});
