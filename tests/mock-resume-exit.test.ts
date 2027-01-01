import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import Fastify from 'fastify';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { resumeLabel } from '../src/lib/mock-history';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import { registerMockTestRoutes } from '../src/routes/mock-tests';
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

test('the resume label says how long is left', () => {
  assert.equal(resumeLabel(null), 'Resume');
  assert.equal(resumeLabel(61_000), 'Resume (2 min left)');
  assert.equal(resumeLabel(0), 'Time is up · See result');
});

test('time left comes from the server clock, and failures still resume', async (t) => {
  let detail = Response.json({ deadlineAtMs: 90_000, serverNowMs: 30_000 });
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const { pathname, search } = new URL(url);
    if (pathname !== '/api/mock-tests/attempts') return detail;
    const attempts =
      search === '?examKey=ssc-cgl&setSlug=p1' ? [{ id: 'a1' }] : [];
    return Response.json({ attempts });
  });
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

test('a timed paper states its length and marking before it starts', () => {
  const html = startScreen({
    set: { ...paper, overallDurationSeconds: 8100, markingLabel: '+3/−1' },
  });
  assert.match(html, /<strong>135 min<\/strong> <span>time</);
  assert.match(html, /<strong>\+3\/−1<\/strong> <span>marking</);
  assert.match(html, /clock starts when you press Start and does not pause/);
  assert.doesNotMatch(startScreen({ isTimedMode: false }), /clock/);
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
    /href="\/profile\/mock-test-history".*>My attempts</,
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
  assert.doesNotMatch(html, /clock/);
  const timed = renderToStaticMarkup(
    createElement(SaveAndExit, {
      examKey: 'ssc-cgl',
      timed: true,
      flush: async () => true,
      onUnsaved: () => {},
    }),
  );
  assert.match(
    timed,
    /aria-describedby="([^"]+)".*id="\1"[^>]*>The clock keeps running/,
  );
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

test(
  'the open attempt is found behind 50 newer ones and is never a retry',
  { skip: !process.env.DATABASE_URL && 'DATABASE_URL required.' },
  async (t) => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    const examKey = 'resume-' + crypto.randomUUID();
    t.after(async () => {
      await db.mockTestSet.deleteMany({ where: { examKey } });
      await db.$disconnect();
    });
    await db.mockTestSet.create({
      data: {
        id: examKey,
        examKey,
        setSlug: 'paper',
        title: 'Paper',
        questionIds: [],
      },
    });
    const base = {
      ownerToken: examKey,
      setId: examKey,
      questionIds: [],
      questionSnapshots: [],
      status: 'in_progress',
    };
    const at = (ms: number) => ({ ...base, updatedAt: new Date(ms) });
    const inSections = (...ids: string[]) => ({
      practiceSlug: 'practice',
      questionSnapshots: ids.map((sectionId) => ({ sectionId })),
    });
    await db.mockTestAttempt.createMany({
      data: [
        { ...at(1), id: examKey + '-full' },
        { ...at(2), id: examKey + '-maths', ...inSections('maths', 'maths') },
        { ...at(3), ...inSections('maths', 'gk') },
        { ...at(4), priorAttemptId: examKey + '-full' },
        { ...at(5), status: 'finalized' },
        ...Array.from({ length: 50 }, (_, i) => ({
          ...at(10 + i),
          practiceSlug: 'topic-gk--x',
        })),
      ],
    });
    const store = createMockTestDbAttemptStore(db);
    const open = async (setSlug: string, owner = examKey) =>
      (await store.listAttempts(owner, { examKey, setSlug })).map((a) => a.id);

    assert.deepEqual(await open('paper'), [examKey + '-full']);
    assert.deepEqual(await open('section-maths'), [examKey + '-maths']);
    assert.deepEqual(await open('section-gk'), []);
    assert.deepEqual(await open('paper', 'someone-else'), []);
  },
);

test('the list route passes a valid set filter and skips progress', async (t) => {
  const calls: unknown[] = [];
  const app = Fastify();
  t.after(() => app.close());
  const session = {
    session: { expiresAt: new Date(Date.now() + 60_000) },
    user: { id: 'u1' },
  };
  registerMockTestRoutes(
    app,
    { api: { getSession: async () => session } } as never,
    undefined,
    undefined,
    {
      listAttempts: async (...args: unknown[]) => (calls.push(args), []),
      getProgress: async () => assert.fail('progress is not needed'),
    } as never,
  );
  const get = (query: string) =>
    app.inject(`/api/mock-tests/attempts?${query}`);
  const ok = await get('examKey=ssc-cgl&setSlug=p1');
  assert.deepEqual(ok.json(), { attempts: [] });
  assert.deepEqual(calls, [['user:u1', { examKey: 'ssc-cgl', setSlug: 'p1' }]]);
  for (const bad of ['examKey=ssc-cgl', 'examKey=ssc-cgl&setSlug=..%2Fx'])
    assert.equal((await get(bad)).statusCode, 400);
});
