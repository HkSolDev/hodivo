import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  pickOpenAttempt,
  resumeLabel,
  type HistoryAttempt,
} from '../src/lib/mock-history';
import { getMockTestSetForClient } from '../src/lib/mock-tests';
import { fetchOpenAttempt } from '../components/mock-tests/mock-test-data';
import { StartScreen } from '../components/mock-tests/setup/start-screen';
import { useAttemptState } from '../components/mock-tests/player/use-attempt-state';
import { useAnswerSaving } from '../components/mock-tests/player/use-answer-saving';
import { SaveAndExit } from '../components/mock-tests/player/save-and-exit';

// Lets a server render choose who is signed in.
const account = { name: null as string | null };
Object.assign(globalThis, { testAccount: account });
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.endsWith('providers/workspace-provider') &&
      context.parentURL?.includes('my-attempts-link')
    ) {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const useWorkspace=()=>({accountName:globalThis.testAccount.name});',
      };
    }
    return next(specifier, context);
  },
});
const { MyAttemptsLink } =
  await import('../components/mock-tests/my-attempts-link');
hooks.deregister();

const attempt = (
  over: Partial<HistoryAttempt> & { setSlug?: string },
): HistoryAttempt => ({
  id: 'a1',
  status: 'in_progress',
  updatedAt: '2026-12-30T00:00:00Z',
  examName: 'SSC CGL',
  set: { examKey: 'ssc-cgl', setSlug: over.setSlug ?? 'p1', title: 'P1' },
  sectionIds: [],
  score: null,
  ...over,
});

test('the latest open attempt of this set is picked, never a finished one', () => {
  const list = [
    attempt({ id: 'done', status: 'finalized' }),
    attempt({ id: 'other', setSlug: 'p2' }),
    attempt({ id: 'newest' }),
    attempt({ id: 'older' }),
  ];
  assert.equal(pickOpenAttempt(list, 'ssc-cgl', 'p1')?.id, 'newest');
  assert.equal(pickOpenAttempt(list, 'upsc', 'p1'), undefined);
});

test('section practice saved as "practice" matches only its own section', () => {
  const one = attempt({ setSlug: 'practice', sectionIds: ['reasoning'] });
  const mixed = attempt({ setSlug: 'practice', sectionIds: ['a', 'b'] });
  assert.ok(pickOpenAttempt([one], 'ssc-cgl', 'section-reasoning'));
  assert.equal(pickOpenAttempt([one], 'ssc-cgl', 'section-maths'), undefined);
  assert.equal(pickOpenAttempt([mixed], 'ssc-cgl', 'section-a'), undefined);
});

test('the resume label says how long is left', () => {
  assert.equal(resumeLabel(null), 'Resume');
  assert.equal(resumeLabel(61_000), 'Resume (2 min left)');
  assert.equal(resumeLabel(0), 'Time is up · See result');
});

test('time left comes from the server clock, and failures still resume', async (t) => {
  let detail = Response.json({ deadlineAtMs: 90_000, serverNowMs: 30_000 });
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url.endsWith('/api/mock-tests/attempts')
      ? Response.json({ attempts: [attempt({})] })
      : detail,
  );
  assert.deepEqual(await fetchOpenAttempt('ssc-cgl', 'p1', 'c=1'), {
    id: 'a1',
    msLeft: 60_000,
  });
  detail = new Response(null, { status: 503 });
  assert.deepEqual(await fetchOpenAttempt('ssc-cgl', 'p1', 'c=1'), {
    id: 'a1',
    msLeft: null,
  });
  assert.equal(await fetchOpenAttempt('ssc-cgl', 'p2', 'c=1'), null);
});

const paper = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1')!;
const startScreen = (props: object) =>
  renderToStaticMarkup(
    createElement(StartScreen, {
      set: paper,
      sections: [],
      isTimedMode: true,
      starting: false,
      error: null,
      onStart: () => {},
      ...props,
    }),
  );

test('an open attempt makes Resume the main button and start again secondary', () => {
  const html = startScreen({ openAttempt: { id: 'a 1', msLeft: 600_000 } });
  assert.match(
    html,
    /<a[^>]*class="button button-primary[^>]*attemptId=a%201[^>]*>Resume \(10 min left\)<\/a>/,
  );
  assert.match(html, /button-secondary[^>]*>Start again<\/button>/);
  assert.doesNotMatch(html, />Start timed paper</);
  const fresh = startScreen({});
  assert.match(fresh, /button-primary[^>]*>Start timed paper<\/button>/);
  assert.doesNotMatch(fresh, /Resume/);
});

test('practice setup also offers Resume first', () => {
  const html = startScreen({
    set: { ...paper, kind: 'section' },
    openAttempt: { id: 'a1', msLeft: null },
  });
  assert.match(html, /button-primary[^>]*>Resume<\/a>/);
  assert.match(html, /<button type="submit" class="button button-secondary/);
});

test('the setup screen links back to its exam', () => {
  assert.match(
    startScreen({}),
    new RegExp(`href="/mock-tests/${paper.examKey}"[^>]*>← ${paper.examName}<`),
  );
});

test('My attempts is shown only when signed in', () => {
  account.name = null;
  assert.equal(renderToStaticMarkup(createElement(MyAttemptsLink)), '');
  account.name = '';
  assert.match(
    renderToStaticMarkup(createElement(MyAttemptsLink)),
    /href="\/profile\/mock-test-history"[^>]*>My attempts</,
  );
});

function saving(t: TestContext, status: number) {
  const sent: string[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).optionId);
      return new Response(null, { status });
    },
  );
  let hook!: ReturnType<typeof useAnswerSaving>;
  function Probe() {
    hook = useAnswerSaving(paper, useAttemptState(paper, 'att-1'));
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  t.after(() => hook.clearAllNatTimers());
  return { hook, sent };
}

test('leaving first sends a typed answer that is still waiting', async (t) => {
  const { hook, sent } = saving(t, 200);
  hook.handleNatChange('q1', '42');
  assert.deepEqual(sent, []);
  assert.equal(await hook.flush(), true);
  assert.deepEqual(sent, ['42']);
});

test('leaving reports an answer that could not be saved', async (t) => {
  const { hook } = saving(t, 400);
  hook.selectOption('q1', 'a');
  assert.equal(await hook.flush(), false);
});

test('the player can be left, and hides only the phone bottom bar', () => {
  const html = renderToStaticMarkup(
    createElement(SaveAndExit, {
      examKey: 'ssc-cgl',
      flush: async () => true,
      onUnsaved: () => {},
    }),
  );
  assert.match(html, /<button type="button"[^>]*>Save and exit<\/button>/);
  const read = (path: string) =>
    fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.match(
    read('../components/mock-tests/mock-test-practice.tsx'),
    /data-mock-test-running/,
  );
  assert.match(
    read('../public/css/layout.css'),
    /@media \(max-width: 759px\) \{\s*body:has\(\[data-mock-test-running\]\) \.primary-navigation \{\s*display: none !important/,
  );
});
