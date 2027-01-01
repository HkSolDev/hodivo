import fs from 'node:fs';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import test, { type TestContext } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Fastify from 'fastify';
import { Prisma, type PrismaClient } from '../generated/prisma/index.js';
import {
  getMockTestSetForClient,
  type ClientMockTestSet,
} from '../src/lib/mock-tests.js';
import {
  createMockTestDbAttemptStore,
  toStoredQuestion,
} from '../src/lib/mock-test-db-attempts.js';
import { registerMockTestRoutes } from '../src/routes/mock-tests.js';
import { syncMockTestAttempt } from '../src/worker/sync-worker.js';
import { NumberGrid } from '../components/mock-tests/palette/number-grid';
import { QuestionPalette } from '../components/mock-tests/palette/question-palette';
import {
  useAttemptState,
  type AttemptState,
} from '../components/mock-tests/player/use-attempt-state';
import { useQuestions } from '../components/mock-tests/player/use-questions';
import { useStartAttempt } from '../components/mock-tests/player/use-start-attempt';
import { noExamRows } from './no-exam-rows.js';

// Run player effects under Node's mock clock without a browser or server.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier === 'react' &&
      context.parentURL?.includes('/mock-tests/player/')
    ) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,import React from '${import.meta.resolve('react')}';export default React;export const useEffect=(...a)=>React.useEffect(...a);export const useRef=(...a)=>React.useRef(...a);export const useState=(...a)=>React.useState(...a);export const useId=()=>React.useId();`,
      };
    }
    return next(specifier, context);
  },
});
const { useResumeAttempt } =
  await import('../components/mock-tests/player/use-resume-attempt');
const { useAnswerSaving } =
  await import('../components/mock-tests/player/use-answer-saving');
const { useAttemptTimer, isFiveMinuteWarningActive, FIVE_MINUTE_WARNING_MS } =
  await import('../components/mock-tests/player/use-attempt-timer');
const { useSubmitAttempt } =
  await import('../components/mock-tests/player/use-submit-attempt');
const { AttemptHeader } =
  await import('../components/mock-tests/player/attempt-header');
const { QuestionCard } =
  await import('../components/mock-tests/player/question-card');
const { SubmitBar } =
  await import('../components/mock-tests/player/submit-bar');
hooks.deregister();

const fixtureSet = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1')!;

interface FakeAttemptRow {
  id: string;
  setId: string;
  practiceSlug: string | null;
  durationSeconds: number | null;
  markedQuestionIds: Prisma.JsonValue | null;
  ownerToken: string;
  questionIds: string[];
  questionSnapshots: unknown;
  ruleVersionId: string | null;
  selections: Record<string, unknown>;
  status: string;
  result: unknown;
  priorAttemptId: string | null;
  finalizedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function createPrimaryAndReplica() {
  const baseSet = {
    id: 'set-mark-1',
    examKey: 'ssc-cgl',
    setSlug: '2024-tier-2-paper-1',
    title: 'SSC CGL 2024 Tier II Paper I',
    seoTitle: null,
    isCountOnly: true,
    ruleVersionId: null,
    questionIds: ['q1', 'q2'],
  };
  const questionRows = [
    {
      id: 'q1',
      sourcePaperId: 'p1',
      sourceQuestionNumber: 1,
      section: 'quantitative-aptitude',
      topic: 'algebra',
      language: 'en',
      questionType: 'single-choice',
      prompt: '1 + 1 = ?',
      options: [
        { id: 'a', text: '1' },
        { id: 'b', text: '2' },
      ],
      correctOptionId: 'b',
      correctOptionIds: [],
      answerMatchMode: 'exact',
      explanation: '2',
      answerSource: 'official_final',
    },
    {
      id: 'q2',
      sourcePaperId: 'p1',
      sourceQuestionNumber: 2,
      section: 'english',
      topic: 'vocabulary',
      language: 'en',
      questionType: 'single-choice',
      prompt: 'Synonym of swift?',
      options: [
        { id: 'a', text: 'Fast' },
        { id: 'b', text: 'Slow' },
      ],
      correctOptionId: 'a',
      correctOptionIds: [],
      answerMatchMode: 'exact',
      explanation: 'Fast',
      answerSource: 'official_final',
    },
  ];

  const primaryAttempts = new Map<string, FakeAttemptRow>();
  const replicaAttempts = new Map<string, FakeAttemptRow>();
  const outboxEvents: { entityType: string; entityId: string }[] = [];
  let unlocked = Promise.resolve();
  let seq = 0;

  const hydrate = (
    row: FakeAttemptRow | undefined,
    include?: { set?: boolean; ruleVersion?: boolean },
  ) => {
    if (!row) return null;
    return {
      ...row,
      ...(include?.set ? { set: baseSet } : {}),
      ...(include?.ruleVersion ? { ruleVersion: null } : {}),
    };
  };

  const primary = {
    mockTestExam: noExamRows,
    mockTestSet: {
      findUnique: async () => baseSet,
    },
    mockQuestion: {
      findMany: async () => questionRows,
    },
    examRuleVersion: { findMany: async () => [] },
    mockTestAttempt: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = `att-${++seq}`;
        const now = (data.createdAt as Date | undefined) ?? new Date();
        const row: FakeAttemptRow = {
          id,
          setId: data.setId as string,
          practiceSlug: (data.practiceSlug as string | null) ?? null,
          durationSeconds: (data.durationSeconds as number | null) ?? null,
          markedQuestionIds: null,
          ownerToken: data.ownerToken as string,
          questionIds: data.questionIds as string[],
          questionSnapshots:
            data.questionSnapshots ?? questionRows.map(toStoredQuestion),
          ruleVersionId: (data.ruleVersionId as string | null) ?? null,
          selections: (data.selections as Record<string, unknown>) ?? {},
          status: (data.status as string) ?? 'in_progress',
          result: null,
          priorAttemptId: (data.priorAttemptId as string | null) ?? null,
          finalizedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        primaryAttempts.set(id, row);
        return row;
      },
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: { set?: boolean; ruleVersion?: boolean };
      }) => hydrate(primaryAttempts.get(where.id), include),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status?: string };
        data: Partial<FakeAttemptRow>;
      }) => {
        const existing = primaryAttempts.get(where.id);
        if (!existing) return { count: 0 };
        if (where.status && existing.status !== where.status) {
          return { count: 0 };
        }
        primaryAttempts.set(where.id, {
          ...existing,
          ...data,
          updatedAt: new Date(),
        });
        return { count: 1 };
      },
    },
    syncOutbox: {
      create: async ({
        data,
      }: {
        data: { entityType: string; entityId: string };
      }) => {
        outboxEvents.push({
          entityType: data.entityType,
          entityId: data.entityId,
        });
        return { id: `outbox-${outboxEvents.length}`, ...data };
      },
      findMany: async () => [],
    },
    $transaction: async <T>(
      fn: (tx: Prisma.TransactionClient) => Promise<T>,
    ) => {
      // Only a locking read waits for the other transaction to finish.
      const done = Promise.withResolvers<void>();
      const tx = {
        ...primary,
        $queryRaw: async (
          sql: TemplateStringsArray,
          id: string,
          owner: string,
        ) => {
          assert.match(sql.join('?'), /FOR UPDATE/);
          if (primaryAttempts.get(id)?.ownerToken !== owner) return [];
          const previous = unlocked;
          unlocked = done.promise;
          await previous;
          return [{ id }];
        },
      };
      try {
        return await fn(tx as unknown as Prisma.TransactionClient);
      } finally {
        done.resolve();
      }
    },
  };

  const replicaTx = {
    $executeRaw: async () => 1,
    mockTestExam: noExamRows,
    mockTestSet: {
      findUnique: async () => baseSet,
    },
    examRuleVersion: { findMany: async () => [] },
    mockTestAttempt: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: { set?: boolean; ruleVersion?: boolean };
      }) => hydrate(replicaAttempts.get(where.id), include),
      upsert: async ({
        where,
        create,
      }: {
        where: { id: string };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const marked =
          create.markedQuestionIds === Prisma.DbNull
            ? null
            : (create.markedQuestionIds as Prisma.JsonValue | null);
        const result = create.result === Prisma.DbNull ? null : create.result;
        replicaAttempts.set(where.id, {
          ...(create as unknown as FakeAttemptRow),
          markedQuestionIds: marked,
          result,
        });
      },
      deleteMany: async ({ where }: { where: { id: string } }) => {
        replicaAttempts.delete(where.id);
      },
    },
  };

  const replica = {
    ...replicaTx,
    $transaction: async <T>(fn: (tx: typeof replicaTx) => Promise<T>) =>
      fn(replicaTx),
  };

  return {
    primary: primary as unknown as PrismaClient,
    replica: replica as unknown as PrismaClient,
    primaryAttempts,
    outboxEvents,
  };
}

test('concurrent review marks survive together in question order', async () => {
  const { primary, outboxEvents } = createPrimaryAndReplica();
  const store = createMockTestDbAttemptStore(primary);
  const input = {
    examKey: 'ssc-cgl',
    ownerToken: 'alice',
    setSlug: '2024-tier-2-paper-1',
  };
  const start = await store.startAttempt(input);
  assert.ok(start);
  const attempt = { ...input, attemptId: start.attemptId };
  await Promise.all(
    ['q2', 'q1'].map((questionId) =>
      store.saveMark({ ...attempt, questionId, marked: true }),
    ),
  );
  assert.deepEqual((await store.resumeAttempt(attempt))?.markedQuestionIds, [
    'q1',
    'q2',
  ]);
  assert.equal(outboxEvents.length, 3);
});

test('marks require owner sign-in, sync to replica, stay separate from answers and lock after submit', async (t) => {
  const { primary, replica, primaryAttempts, outboxEvents } =
    createPrimaryAndReplica();
  const auth = {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const userId = headers.get('x-user');
        return userId
          ? {
              user: { id: userId, email: `${userId}@example.com` },
              session: { expiresAt: new Date(Date.now() + 60_000) },
            }
          : null;
      },
    },
  } as unknown as Parameters<typeof registerMockTestRoutes>[1];

  const app = Fastify();
  registerMockTestRoutes(app, auth, primary, replica);
  t.after(() => app.close());

  const base = '/api/mock-tests/ssc-cgl/2024-tier-2-paper-1';
  const startRes = await app.inject({
    method: 'POST',
    url: `${base}/start`,
    headers: { 'x-user': 'alice' },
  });
  assert.equal(startRes.statusCode, 200);
  const { attemptId } = startRes.json() as { attemptId: string };

  // Signed-out request and non-POST method are rejected.
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: `${base}/mark`,
        payload: { attemptId, questionId: 'q1', marked: true },
      })
    ).statusCode,
    401,
  );
  const getMark = await app.inject({
    method: 'GET',
    url: `${base}/mark`,
    headers: { 'x-user': 'alice' },
  });
  assert.equal(getMark.statusCode, 405);
  assert.equal(getMark.headers.allow, 'POST');

  // Invalid payloads and questions outside the attempt return 400.
  for (const payload of [
    { attemptId, questionId: 'q1', marked: 'yes' },
    { attemptId, marked: true },
    { attemptId, questionId: 'outside-q', marked: true },
  ]) {
    const res = await app.inject({
      method: 'POST',
      url: `${base}/mark`,
      headers: { 'x-user': 'alice' },
      payload,
    });
    assert.equal(res.statusCode, 400);
  }

  // Only the owner can mark the attempt.
  const otherUserRes = await app.inject({
    method: 'POST',
    url: `${base}/mark`,
    headers: { 'x-user': 'bob' },
    payload: { attemptId, questionId: 'q1', marked: true },
  });
  assert.equal(otherUserRes.statusCode, 404);

  // Save a mark and verify outbox event + untouched selections.
  const outboxBefore = outboxEvents.length;
  const markRes = await app.inject({
    method: 'POST',
    url: `${base}/mark`,
    headers: { 'x-user': 'alice' },
    payload: { attemptId, questionId: 'q1', marked: true },
  });
  assert.equal(markRes.statusCode, 200);
  assert.deepEqual(markRes.json().markedQuestionIds, ['q1']);
  assert.equal(outboxEvents.length, outboxBefore + 1);
  assert.deepEqual(outboxEvents.at(-1), {
    entityType: 'MOCK_TEST_ATTEMPT',
    entityId: attemptId,
  });

  // Saving an answer on q1 does not erase its review mark.
  const answerRes = await app.inject({
    method: 'POST',
    url: `${base}/answer`,
    headers: { 'x-user': 'alice' },
    payload: { attemptId, questionId: 'q1', optionId: 'b' },
  });
  assert.equal(answerRes.statusCode, 200);

  // Sync to replica and read back via GET /attempt (replica-backed).
  await syncMockTestAttempt(attemptId, primary, replica);
  const resumed = await app.inject({
    method: 'GET',
    url: `${base}/attempt?attemptId=${attemptId}`,
    headers: { 'x-user': 'alice' },
  });
  assert.equal(resumed.statusCode, 200);
  assert.deepEqual(resumed.json().markedQuestionIds, ['q1']);
  assert.deepEqual(resumed.json().selections, { q1: 'b' });

  // Another user cannot read the synced marks from the replica.
  assert.equal(
    (
      await app.inject({
        method: 'GET',
        url: `${base}/attempt?attemptId=${attemptId}`,
        headers: { 'x-user': 'bob' },
      })
    ).statusCode,
    404,
  );

  // Unmarking clears the mark and syncs to the replica.
  const unmarkRes = await app.inject({
    method: 'POST',
    url: `${base}/mark`,
    headers: { 'x-user': 'alice' },
    payload: { attemptId, questionId: 'q1', marked: false },
  });
  assert.equal(unmarkRes.statusCode, 200);
  assert.deepEqual(unmarkRes.json().markedQuestionIds, []);
  await syncMockTestAttempt(attemptId, primary, replica);
  const resumedAfterUnmark = await app.inject({
    method: 'GET',
    url: `${base}/attempt?attemptId=${attemptId}`,
    headers: { 'x-user': 'alice' },
  });
  assert.deepEqual(resumedAfterUnmark.json().markedQuestionIds, []);

  // Expired timed deadline blocks marking.
  const row = primaryAttempts.get(attemptId)!;
  row.durationSeconds = 60;
  row.createdAt = new Date(Date.now() - 120_000);
  const expiredMark = await app.inject({
    method: 'POST',
    url: `${base}/mark`,
    headers: { 'x-user': 'alice' },
    payload: { attemptId, questionId: 'q2', marked: true },
  });
  assert.equal(expiredMark.statusCode, 400);

  // Restore time, submit, and confirm marking is rejected after submit.
  row.durationSeconds = null;
  const submitRes = await app.inject({
    method: 'POST',
    url: `${base}/submit`,
    headers: { 'x-user': 'alice' },
    payload: { attemptId, answers: { q1: 'b' } },
  });
  assert.equal(submitRes.statusCode, 200);

  const afterSubmit = await app.inject({
    method: 'POST',
    url: `${base}/mark`,
    headers: { 'x-user': 'alice' },
    payload: { attemptId, questionId: 'q2', marked: true },
  });
  assert.equal(afterSubmit.statusCode, 400);
});

test('palette shows flag icon, answered-and-marked cues, accessible names and marked filter', () => {
  const items = [
    { number: 1, answered: true, marked: true },
    { number: 2, answered: false, marked: true },
    { number: 3, answered: false, marked: false },
  ];
  const allHtml = renderToStaticMarkup(
    createElement(NumberGrid, {
      items,
      current: 1,
      filter: 'all',
      onSelect: () => {},
    }),
  );
  assert.match(
    allHtml,
    /aria-label="Question 1, answered, marked for review, current"/,
  );
  assert.match(
    allHtml,
    /aria-label="Question 2, unanswered, marked for review"/,
  );
  assert.match(allHtml, /aria-label="Question 3, unanswered, not visited"/);
  assert.match(allHtml, /data-answered="true"[^>]*data-marked="true"/);
  assert.match(allHtml, /✓/);
  assert.match(allHtml, /<svg[^>]*aria-hidden="true"/);

  const markedOnly = renderToStaticMarkup(
    createElement(NumberGrid, {
      items,
      current: 1,
      filter: 'marked',
      onSelect: () => {},
    }),
  );
  assert.match(markedOnly, /Question 1, answered, marked for review/);
  assert.match(markedOnly, /Question 2, unanswered, marked for review/);
  assert.doesNotMatch(markedOnly, /Question 3,/);

  const emptyMarked = renderToStaticMarkup(
    createElement(NumberGrid, {
      items: [{ number: 1, answered: true, marked: false }],
      current: 1,
      filter: 'marked',
      onSelect: () => {},
    }),
  );
  assert.match(emptyMarked, /No questions marked for review\./);

  const paletteHtml = renderToStaticMarkup(
    createElement(QuestionPalette, {
      dialog: { current: null },
      items,
      current: 1,
      onSelect: () => {},
    }),
  );
  assert.match(paletteHtml, /All \(3\)/);
  assert.match(paletteHtml, /Unanswered \(2\)/);
  assert.match(paletteHtml, /Marked \(2\)/);
  const buttons = paletteHtml.match(/<button[^>]*>/g) ?? [];
  for (const button of buttons) assert.match(button, /type="button"/);
});

test('QuestionCard, SubmitBar and CSS expose mark toggle, review counts and 48px touch targets', () => {
  const paletteCss = fs.readFileSync(
    new URL(
      '../components/mock-tests/palette/palette.module.css',
      import.meta.url,
    ),
    'utf8',
  );
  const playerCss = fs.readFileSync(
    new URL('../components/mock-tests/mock-tests.module.css', import.meta.url),
    'utf8',
  );
  assert.match(paletteCss, /\.number\s*\{[^}]*min-width:\s*3rem/);
  assert.match(paletteCss, /\.number\s*\{[^}]*min-height:\s*3rem/);
  assert.match(paletteCss, /\.trigger\s*\{[^}]*min-height:\s*3rem/);
  assert.match(playerCss, /\.markButton\s*\{[^}]*min-height:\s*3rem/);
  assert.match(playerCss, /\.markButton\s*\{[^}]*min-width:\s*3rem/);

  let cardHtml = '';
  let submitHtml = '';
  function Probe() {
    const state = useAttemptState(fixtureSet, 'att-1');
    const markedState: AttemptState = {
      ...state,
      markedIds: [fixtureSet.questions[0]!.id],
      confirmingSkip: true,
    };
    const questions = useQuestions(fixtureSet, markedState, null);
    const saving = useAnswerSaving(fixtureSet, markedState);
    const timer = useAttemptTimer(fixtureSet, markedState);
    cardHtml = renderToStaticMarkup(
      createElement(QuestionCard, {
        currentQuestion: questions.currentQuestion!,
        questions,
        saving,
        state: markedState,
      }),
    );
    submitHtml = renderToStaticMarkup(
      createElement(SubmitBar, {
        state: markedState,
        questions,
        timer,
      }),
    );
    return null;
  }
  renderToStaticMarkup(createElement(Probe));

  assert.match(cardHtml, /type="button"[^>]*aria-pressed="true"/);
  assert.match(cardHtml, /Marked<span[^>]*> for review<\/span>/);
  assert.match(cardHtml, /<svg[^>]*aria-hidden="true"/);
  const [bar, dialog = ''] = submitHtml.split('<dialog');
  // The first button keeps its name; confirming happens only in the dialog.
  assert.match(bar!, /Review &amp; submit/);
  assert.match(dialog, /Answered: <strong>0<\/strong>/);
  assert.match(dialog, /Not answered: <strong>7<\/strong>/);
  assert.match(dialog, /Marked for review: <strong>1<\/strong>/);
  // showModal focuses the first control, so "Go back" must come first.
  assert.match(
    dialog,
    /<button type="button"[^>]*>Go back<\/button><button type="submit"[^>]*>Submit<\/button>/,
  );
  assert.doesNotMatch(submitHtml, /Confirm &amp; submit/);
});

test('timer expiry closes an open confirm dialog and submits once', (t) => {
  let submits = 0;
  t.mock.method(globalThis, 'fetch', () => {
    submits += 1;
    return new Promise<Response>(() => {});
  });
  t.mock.method(React, 'useEffect', (effect: React.EffectCallback) => {
    effect();
  });
  const confirming: unknown[] = [];
  function Probe() {
    const state = useAttemptState(fixtureSet, 'att-1');
    const open: AttemptState = {
      ...state,
      isTimedMode: true,
      confirmingSkip: true,
      setConfirmingSkip: (value) => confirming.push(value),
    };
    useSubmitAttempt(
      fixtureSet,
      open,
      useQuestions(fixtureSet, open, null),
      useAnswerSaving(fixtureSet, open),
      { finalDeadlineMs: 0, serverNow: 1 } as ReturnType<
        typeof useAttemptTimer
      >,
    );
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  // Closed before the request settles, so a slow network cannot trap the user.
  assert.deepEqual(confirming, [false]);
  return setImmediate().then(() => assert.equal(submits, 1));
});

test('player hooks save marks with retry, restore on resume, clear on restart and confirm before submit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const statuses = [503, 200, 200];
  t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init?: RequestInit) => {
      if (url.includes('/attempt?')) {
        return Response.json({
          attemptId: 'att-1',
          questionIds: ['q1', 'q2'],
          questions: fixtureSet.questions.slice(0, 2),
          selections: {},
          markedQuestionIds: ['q2'],
          deadlineAtMs: null,
          isRetry: false,
        });
      }
      requests.push({
        url,
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });
      return Response.json(
        {
          attemptId: 'att-2',
          questionIds: ['q1'],
          questions: fixtureSet.questions.slice(0, 1),
          markedQuestionIds: ['q1'],
          serverNowMs: Date.now(),
        },
        { status: statuses.shift() ?? 200 },
      );
    },
  );
  const cleanups: (() => void)[] = [];
  t.mock.method(React, 'useEffect', (effect: React.EffectCallback) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  });
  t.after(() => cleanups.splice(0).forEach((cleanup) => cleanup()));

  let saving!: ReturnType<typeof useAnswerSaving>;
  let restoredMarks: string[] = [];
  let startActions!: ReturnType<typeof useStartAttempt>;
  let submitHandler!: ReturnType<typeof useSubmitAttempt>;
  let confirmed = false;

  function Probe() {
    const state = useAttemptState(fixtureSet, 'att-1');
    const q1 = fixtureSet.questions[0]!;
    state.setMarkedIds = (next) => {
      if (Array.isArray(next)) restoredMarks = next;
    };
    useResumeAttempt(fixtureSet, state, 'att-1');
    saving = useAnswerSaving(fixtureSet, state);
    startActions = useStartAttempt(fixtureSet, state, () => {});
    const allAnsweredState: AttemptState = {
      ...state,
      activeIds: [q1.id],
      answers: { [q1.id]: 'a' },
      markedIds: [q1.id],
      setConfirmingSkip: (value) => {
        if (value === true) confirmed = true;
      },
    };
    submitHandler = useSubmitAttempt(
      fixtureSet,
      allAnsweredState,
      useQuestions(fixtureSet, allAnsweredState, null),
      saving,
      // The real hook's effects cannot run during a static render.
      { activeGroup: null } as ReturnType<typeof useAttemptTimer>,
    );
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  await setImmediate();
  assert.deepEqual(restoredMarks, ['q2']);

  // Answer and mark on the same question do not cancel each other, and 503 retries.
  saving.toggleMark('q1', true);
  saving.selectOption('q1', 'a');
  await setImmediate();
  t.mock.timers.tick(2000);
  await setImmediate();
  const markCalls = requests.filter((r) => r.url.endsWith('/mark'));
  const answerCalls = requests.filter((r) => r.url.endsWith('/answer'));
  assert.equal(markCalls.length, 2);
  assert.equal(markCalls[0]!.body.questionId, 'q1');
  assert.equal(markCalls[0]!.body.marked, true);
  assert.equal(answerCalls.length, 1);
  assert.equal(answerCalls[0]!.body.questionId, 'q1');
  assert.equal(answerCalls[0]!.body.optionId, 'a');

  // Starting a fresh attempt clears marks.
  await startActions.handlePracticeAgain();
  assert.deepEqual(restoredMarks, []);

  // Even with 0 unanswered questions, 1 marked question triggers confirmation first.
  await submitHandler({
    preventDefault() {},
  } as React.FormEvent<HTMLFormElement>);
  assert.equal(confirmed, true);
});

test('five-minute warning activates on timed sessions, announces once and resets per group', (t: TestContext) => {
  assert.equal(isFiveMinuteWarningActive(false, FIVE_MINUTE_WARNING_MS), false);
  assert.equal(
    isFiveMinuteWarningActive(true, FIVE_MINUTE_WARNING_MS + 1),
    false,
  );
  assert.equal(isFiveMinuteWarningActive(true, FIVE_MINUTE_WARNING_MS), true);
  assert.equal(isFiveMinuteWarningActive(true, 0), false);

  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const refs: { current: unknown }[] = [];
  const states: unknown[] = [];
  const effectDeps: (readonly unknown[] | undefined)[] = [];
  const cleanups: ((() => void) | undefined)[] = [];
  const announcements: (string | null)[] = [];
  let refIdx = 0;
  let stateIdx = 0;
  let effectIdx = 0;

  t.mock.method(React, 'useRef', <T>(initial: T) => {
    const i = refIdx++;
    if (!(i in refs)) refs[i] = { current: initial };
    return refs[i] as { current: T };
  });
  t.mock.method(React, 'useState', <T>(initial: T | (() => T)) => {
    const i = stateIdx++;
    if (!(i in states)) {
      states[i] =
        typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    const set = (next: T | ((prev: T) => T)) => {
      const value =
        typeof next === 'function'
          ? (next as (prev: T) => T)(states[i] as T)
          : next;
      if (Object.is(states[i], value)) return;
      states[i] = value;
      if (typeof value === 'string') announcements.push(value);
    };
    return [states[i] as T, set] as const;
  });
  t.mock.method(
    React,
    'useEffect',
    (effect: React.EffectCallback, deps?: readonly unknown[]) => {
      const i = effectIdx++;
      const prev = effectDeps[i];
      const changed =
        !prev ||
        !deps ||
        deps.length !== prev.length ||
        deps.some((dep, idx) => !Object.is(dep, prev[idx]));
      if (changed) {
        cleanups[i]?.();
        effectDeps[i] = deps;
        const cleanup = effect();
        cleanups[i] = typeof cleanup === 'function' ? cleanup : undefined;
      }
    },
  );
  t.after(() => cleanups.forEach((cleanup) => cleanup?.()));

  const timedSet: ClientMockTestSet = {
    ...fixtureSet,
    isTimed: true,
    timedGroups: [
      {
        groupId: 'g1',
        label: 'Section I',
        order: 1,
        durationSeconds: 600,
        sectionIds: ['quantitative-aptitude'],
      },
      {
        groupId: 'g2',
        label: 'Section II',
        order: 2,
        durationSeconds: 600,
        sectionIds: ['english'],
      },
    ],
  };

  const baseState = {
    attemptId: 'att-timed',
    setCurrentIndex: () => {},
    setConfirmingSkip: () => {},
    result: null,
    groupWindows: [],
    serverDeadlineMs: 1_000_000,
    clockOffsetMs: 0,
    nowMs: 1_000_000 - (FIVE_MINUTE_WARNING_MS + 1000),
    setNowMs: () => {},
    isTimedMode: true,
  } as unknown as AttemptState;

  const renderTimer = (overrides: Partial<AttemptState>) => {
    refIdx = 0;
    stateIdx = 0;
    effectIdx = 0;
    return useAttemptTimer(timedSet, { ...baseState, ...overrides });
  };

  // Untimed session never warns.
  assert.equal(renderTimer({ isTimedMode: false }).fiveMinuteWarning, false);
  assert.deepEqual(announcements, []);

  // 5:01 left: no warning yet.
  assert.equal(
    renderTimer({
      resuming: true,
      serverDeadlineMs: null,
      nowMs: 0,
      isTimedMode: true,
    }).fiveMinuteWarning,
    false,
  );
  assert.equal(
    renderTimer({ resuming: true, nowMs: 900_000 }).fiveMinuteWarning,
    false,
  );
  assert.equal(renderTimer({}).fiveMinuteWarning, false);
  assert.deepEqual(announcements, []);

  // 5:00 left: warns and announces once.
  const atFive = renderTimer({ nowMs: 1_000_000 - FIVE_MINUTE_WARNING_MS });
  assert.equal(atFive.fiveMinuteWarning, true);
  assert.deepEqual(announcements, ['5 minutes remaining.']);

  // 4:59 left, then clock jitter above and back below 5:00: no second announcement.
  const atFourFiftyNine = renderTimer({
    nowMs: 1_000_000 - (FIVE_MINUTE_WARNING_MS - 1000),
  });
  assert.equal(atFourFiftyNine.warningAnnouncement, '5 minutes remaining.');
  renderTimer({ nowMs: 1_000_000 - (FIVE_MINUTE_WARNING_MS + 2000) });
  renderTimer({ nowMs: 1_000_000 - (FIVE_MINUTE_WARNING_MS - 2000) });
  assert.deepEqual(announcements, ['5 minutes remaining.']);

  // Switching to a second timed group resets and announces once for that group.
  const groups = [
    {
      groupId: 'g1',
      order: 1,
      opensAtMs: 0,
      closesAtMs: 600_000,
      sectionIds: ['quantitative-aptitude'],
    },
    {
      groupId: 'g2',
      order: 2,
      opensAtMs: 600_000,
      closesAtMs: 1_200_000,
      sectionIds: ['english'],
    },
  ];
  renderTimer({ groupWindows: groups, nowMs: 599_999 });
  renderTimer({ groupWindows: groups, nowMs: 600_000 });
  renderTimer({ groupWindows: groups, nowMs: 599_999 });
  renderTimer({ groupWindows: groups, nowMs: 700_000 });
  const inGroupTwoWarning = renderTimer({
    groupWindows: groups,
    nowMs: 1_200_000 - FIVE_MINUTE_WARNING_MS,
  });
  assert.equal(inGroupTwoWarning.fiveMinuteWarning, true);
  assert.deepEqual(announcements, [
    '5 minutes remaining.',
    'Less than 5 minutes remaining in Section I.',
    '5 minutes remaining in Section II.',
  ]);
});

test('AttemptHeader mounts a persistent screen-reader live region and shows visual warning only when active', () => {
  const baseState = {
    isRetryAttempt: false,
    isTimedMode: true,
    groupWindows: [],
    saveStatus: null,
  } as unknown as AttemptState;
  const questions = {
    answeredCount: 1,
    activeQuestions: fixtureSet.questions,
  } as unknown as ReturnType<typeof useQuestions>;
  const baseTimer = {
    activeGroup: null,
    activeGroupMeta: undefined,
    finalDeadlineMs: 1_000_000,
    remainingMs: 600_000,
    fiveMinuteWarning: false,
    warningAnnouncement: null,
    markingLabel: null,
    serverNow: 400_000,
  } as ReturnType<typeof useAttemptTimer>;

  const beforeHtml = renderToStaticMarkup(
    createElement(AttemptHeader, {
      set: fixtureSet,
      state: baseState,
      questions,
      timer: baseTimer,
    }),
  );
  assert.match(beforeHtml, /role="alert"[^>]*aria-atomic="true"><\/span>/);
  assert.doesNotMatch(beforeHtml, /5-minute warning/);

  const activeHtml = renderToStaticMarkup(
    createElement(AttemptHeader, {
      set: fixtureSet,
      state: baseState,
      questions,
      timer: {
        ...baseTimer,
        remainingMs: FIVE_MINUTE_WARNING_MS,
        fiveMinuteWarning: true,
        warningAnnouncement: '5 minutes remaining.',
      },
    }),
  );
  assert.match(
    activeHtml,
    /role="alert"[^>]*aria-atomic="true">5 minutes remaining\.<\/span>/,
  );
  assert.match(activeHtml, /5-minute warning:/);
  const lateHtml = renderToStaticMarkup(
    createElement(AttemptHeader, {
      set: fixtureSet,
      state: baseState,
      questions,
      timer: {
        ...baseTimer,
        remainingMs: 60_000,
        fiveMinuteWarning: true,
        warningAnnouncement: '5 minutes remaining.',
      },
    }),
  );
  assert.match(lateHtml, /role="alert"[^>]*>5 minutes remaining\.<\/span>/);
  assert.match(
    lateHtml,
    /<strong>5-minute warning:<\/strong> Less than 5 minutes remaining\./,
  );
});
