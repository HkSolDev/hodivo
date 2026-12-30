import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import test, { type TestContext } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getMockTestSetForClient } from '../src/lib/mock-tests';
import {
  useAttemptState,
  type AttemptState,
} from '../components/mock-tests/player/use-attempt-state';
import { useStartAttempt } from '../components/mock-tests/player/use-start-attempt';
import { useQuestions } from '../components/mock-tests/player/use-questions';
import { useAttemptTimer } from '../components/mock-tests/player/use-attempt-timer';

// Run the player effects under Node's mock clock without a browser or server.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier === 'react' &&
      context.parentURL?.includes('/mock-tests/player/')
    ) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,import React from '${import.meta.resolve('react')}';export const useEffect=(effect)=>React.useEffect(effect);export const {useRef,useState}=React;`,
      };
    }
    return next(specifier, context);
  },
});
const { useResumeAttempt } =
  await import('../components/mock-tests/player/use-resume-attempt');
const { useAnswerSaving } =
  await import('../components/mock-tests/player/use-answer-saving');
const { useSubmitAttempt } =
  await import('../components/mock-tests/player/use-submit-attempt');
hooks.deregister();

const set = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1')!;
function player(
  t: TestContext,
  statuses: (number | Promise<number>)[],
  run: (state: AttemptState) => void,
) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const cleanups: (() => void)[] = [];
  const calls: number[] = [];
  const answers: string[] = [];
  const marks: boolean[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(Date.now());
    if (init.body) {
      const body = JSON.parse(String(init.body));
      if (url.endsWith('/mark')) marks.push(body.marked);
      if (url.endsWith('/answer')) answers.push(body.optionId);
    }
    return Response.json(
      {
        attemptId: 'id',
        questionIds: ['q'],
        questions: [{ id: 'q' }],
        deadlineAtMs: null,
        isRetry: false,
        serverNowMs: Date.now(),
      },
      { status: (await statuses.shift()) ?? 200 },
    );
  });
  t.mock.method(React, 'useEffect', (effect: React.EffectCallback) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  });
  function Probe() {
    const state = useAttemptState(set, 'id');
    run(state);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const unmount = () => cleanups.splice(0).forEach((cleanup) => cleanup());
  t.after(unmount);
  return { calls, answers, marks, unmount };
}

test('start uses the question snapshot returned by the server', async (t) => {
  let questions: AttemptState['attemptQuestions'] = null;
  let start: ReturnType<typeof useStartAttempt>['handlePracticeAgain'];
  player(t, [], (state) => {
    state.setAttemptQuestions = t.mock.fn((value) => {
      if (typeof value !== 'function') questions = value;
    });
    start = useStartAttempt(set, state, () => {}).handlePracticeAgain;
  });
  await start!();
  assert.deepEqual(questions, [{ id: 'q' }]);
});

test('a chosen setup is sent and the returned title is kept', async (t) => {
  const bodies: unknown[] = [];
  const kept: unknown[] = [];
  let start: ReturnType<typeof useStartAttempt>['handlePracticeAgain'];
  player(t, [], (state) => {
    state.setAttemptTitle = (value) => kept.push(value);
    state.setPracticeSetup = (value) => kept.push(value);
    start = useStartAttempt(set, state, () => {}).handlePracticeAgain;
  });
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      bodies.push(init.body);
      return Response.json({
        attemptId: 'id',
        title: 'Two sections (25 questions)',
        questionIds: ['q'],
        questions: [{ id: 'q' }],
      });
    },
  );
  const setup = { sections: ['a', 'b'], count: 25, time: 'pace' } as const;
  await start!({ ...setup, sections: [...setup.sections] });
  assert.deepEqual(bodies, [JSON.stringify(setup)]);
  assert.deepEqual(kept, [setup, 'Two sections (25 questions)']);
  await start!();
  assert.equal(bodies[1], undefined);
});

test('retry sends one request at a time and takes the new title', async (t) => {
  const titles: unknown[] = [];
  let retry: ReturnType<typeof useStartAttempt>['handleRetryMissed'];
  player(t, [], (state) => {
    state.setAttemptTitle = (value) => titles.push(value);
    retry = useStartAttempt(set, state, () => {}).handleRetryMissed;
  });
  const fetched = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      attemptId: 'retry',
      title: 'Retry (2 questions)',
      questionIds: ['q'],
    }),
  );
  await Promise.all([retry!(), retry!()]);
  assert.equal(fetched.mock.callCount(), 1);
  assert.deepEqual(titles, ['Retry (2 questions)']);
  await retry!();
  assert.equal(fetched.mock.callCount(), 2);
});

test('practice sessions carry no exam marking label', (t) => {
  const labels: (string | null)[] = [];
  player(t, [], (state) => {
    labels.push(
      useAttemptTimer({ ...set, kind: 'practice' }, state).markingLabel,
      useAttemptTimer({ ...set, kind: 'source-paper' }, state).markingLabel,
    );
  });
  assert.deepEqual(labels, [null, set.markingLabel ?? '+3/−1']);
});

test('untimed practice resumes without a retry banner', async (t) => {
  const retry = t.mock.fn();
  player(t, [], (state) => {
    state.setIsRetryAttempt = retry;
    useResumeAttempt(set, state, 'id');
  });
  await setImmediate();
  assert.deepEqual(retry.mock.calls[0]?.arguments, [false]);
});

test('late mark and answer responses cannot rewind the attempt clock', async (t) => {
  const slow = Promise.withResolvers<number>();
  let offset = 1_000;
  let saving!: ReturnType<typeof useAnswerSaving>;
  player(t, [slow.promise, 200], (state) => {
    state.clockOffsetMs = offset;
    state.setClockOffsetMs = (next) => {
      offset = typeof next === 'function' ? next(offset) : next;
    };
    saving = useAnswerSaving(set, state);
  });
  saving.toggleMark('q', true);
  await setImmediate();
  t.mock.timers.tick(60_000);
  slow.resolve(200);
  await setImmediate();
  assert.equal(Date.now() + offset, 61_000);
  saving.selectOption('q', 'a');
  await setImmediate();
  assert.equal(Date.now() + offset, 61_000);
});

test('a slow mark delays other marks but not answers before a section locks', async (t) => {
  const slow = Promise.withResolvers<number>();
  let saving!: ReturnType<typeof useAnswerSaving>;
  const { answers, marks } = player(t, [slow.promise, 200, 200], (state) => {
    saving = useAnswerSaving(set, state);
  });
  saving.toggleMark('q1', true);
  await setImmediate();
  saving.toggleMark('q2', true);
  saving.selectOption('q2', 'b');
  await setImmediate();
  assert.deepEqual(answers, ['b']);
  assert.deepEqual(marks, [true]);
  slow.resolve(200);
  await setImmediate();
  assert.deepEqual(marks, [true, true]);
});

test('a failed mark cannot retry after the student removes it', async (t) => {
  const slow = Promise.withResolvers<number>();
  let saving!: ReturnType<typeof useAnswerSaving>;
  const { marks } = player(t, [slow.promise, 200], (state) => {
    saving = useAnswerSaving(set, state);
  });
  saving.toggleMark('q', true);
  await setImmediate();
  saving.toggleMark('q', false);
  slow.resolve(503);
  await setImmediate();
  t.mock.timers.tick(60_000);
  await setImmediate();
  assert.deepEqual(marks, [true, false]);
});

for (const deadline of [0, 2_000, null]) {
  const automatic = deadline === 0;
  const mode = automatic ? 'automatic' : deadline ? 'confirmed' : 'untimed';
  test(`${mode} submission waits for marks within the available time`, async (t) => {
    const slow = Promise.withResolvers<boolean>();
    const confirm = t.mock.fn();
    let submit!: ReturnType<typeof useSubmitAttempt>;
    const { calls } = player(t, [400], (state) => {
      state.isTimedMode = deadline !== null;
      state.serverDeadlineMs = deadline;
      state.markedIds = state.activeIds;
      state.confirmingSkip = !automatic;
      state.setSubmitting = t.mock.fn();
      state.setError = t.mock.fn();
      state.setConfirmingSkip = confirm;
      const saving = useAnswerSaving(set, state);
      saving.pendingMarkRef.current = slow.promise;
      submit = useSubmitAttempt(
        set,
        state,
        useQuestions(set, state, null),
        saving,
        useAttemptTimer(set, state),
      );
    });
    if (!automatic)
      void submit({ preventDefault() {} } as React.FormEvent<HTMLFormElement>);
    t.mock.timers.tick(deadline ?? 0);
    await setImmediate();
    assert.deepEqual(calls, []);
    t.mock.timers.tick(1_500);
    await setImmediate();
    assert.equal(calls.length, deadline === null ? 0 : 1);
    assert.ok(confirm.mock.calls.every(({ arguments: [value] }) => !value));
    slow.resolve(true);
    await setImmediate();
    assert.equal(calls.length, 1);
  });
}

test('automatic submission backs off after a failure and stops on permanent rejection', async (t) => {
  const { calls } = player(t, [503, 503, 503, 503, 400], (state) => {
    state.isTimedMode = true;
    state.serverDeadlineMs = 0;
    const saving = useAnswerSaving(set, state);
    useSubmitAttempt(
      set,
      state,
      useQuestions(set, state, null),
      saving,
      useAttemptTimer(set, state),
    );
  });
  await setImmediate();
  for (const delay of [1000, 2000, 4000, 8000, 60000]) {
    t.mock.timers.tick(delay);
    await setImmediate();
  }
  assert.deepEqual(calls, [0, 1000, 3000, 7000, 15000]);
});

test('failed saves are visible, recover and cannot overwrite newer answers', async (t) => {
  let choose: ReturnType<typeof useAnswerSaving>['selectOption'];
  const statuses: string[] = [];
  const { answers } = player(t, [503, 200, 503, 200], (state) => {
    Object.assign(state, {
      setSaveStatus: (status: string) => statuses.push(status),
    });
    choose = useAnswerSaving(set, state).selectOption;
  });
  choose!('q', 'a');
  await setImmediate();
  assert.deepEqual(statuses, ['Saving', 'Not saved']);
  t.mock.timers.tick(5000);
  await setImmediate();
  assert.equal(statuses.at(-1), 'Saved');
  choose!('q', 'a');
  await setImmediate();
  choose!('q', 'b');
  await setImmediate();
  t.mock.timers.tick(60000);
  await setImmediate();
  assert.deepEqual(answers, ['a', 'a', 'a', 'b']);
});

test('unmount clears pending save and submission retries', async (t) => {
  let choose: ReturnType<typeof useAnswerSaving>['selectOption'];
  const { calls, unmount } = player(t, [503, 503], (state) => {
    state.isTimedMode = true;
    state.serverDeadlineMs = 0;
    const saving = useAnswerSaving(set, state);
    choose = saving.selectOption;
    useSubmitAttempt(
      set,
      state,
      useQuestions(set, state, null),
      saving,
      useAttemptTimer(set, state),
    );
  });
  choose!('q', 'a');
  await setImmediate();
  assert.equal(calls.length, 2);
  unmount();
  t.mock.timers.tick(60_000);
  await setImmediate();
  assert.equal(calls.length, 2);
});

test('a late failure after a new answer cannot start an old retry', async (t) => {
  const first = Promise.withResolvers<number>();
  let choose: ReturnType<typeof useAnswerSaving>['selectOption'];
  const statuses: string[] = [];
  const { answers } = player(t, [first.promise, 200], (state) => {
    state.setSaveStatus = (value) => {
      if (typeof value === 'string') statuses.push(value);
    };
    choose = useAnswerSaving(set, state).selectOption;
  });
  choose!('q', 'a');
  await setImmediate();
  choose!('q', 'b');
  first.resolve(503);
  await setImmediate();
  t.mock.timers.tick(60000);
  await setImmediate();
  assert.deepEqual(answers, ['a', 'b']);
  assert.equal(statuses.at(-1), 'Saved');
});

test('leaving the page still sends an answer queued behind a slow save', async (t) => {
  const first = Promise.withResolvers<number>();
  let choose: ReturnType<typeof useAnswerSaving>['selectOption'];
  const { answers, unmount } = player(t, [first.promise, 503], (state) => {
    choose = useAnswerSaving(set, state).selectOption;
  });
  choose!('q1', 'a');
  await setImmediate();
  choose!('q2', 'b');
  unmount();
  first.resolve(200);
  await setImmediate();
  t.mock.timers.tick(60_000);
  await setImmediate();
  assert.deepEqual(answers, ['a', 'b']);
});
