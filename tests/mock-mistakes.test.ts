import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Fastify from 'fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import {
  parseStartSetup,
  PracticeValidationError,
} from '../src/lib/mock-practice';
import { importMockTestsV0 } from '../src/lib/mock-test-importer';
import { registerMockTestRoutes } from '../src/routes/mock-tests';
import { SEO_ROUTE_REGISTRY } from '../lib/seo-registry';
import {
  openMistakeIds,
  resolveMistakeQuestions,
} from '../src/lib/mock-test-store/mistakes';
import type { ClientMockTestSet } from '../src/lib/mock-tests';
import { useAttemptState } from '../components/mock-tests/player/use-attempt-state';
import { useStartAttempt } from '../components/mock-tests/player/use-start-attempt';
import { MistakesStartForm } from '../components/mock-tests/setup/mistakes-start-form';

const connect = () =>
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  });

// The rule lives in SQL, so its cases run against real saved results.
async function openAfter(...attempts: [string, string][][]) {
  const db = connect();
  const owner = `rule-${Math.random()}`;
  try {
    await importMockTestsV0(db);
    const set = await db.mockTestSet.findFirstOrThrow({
      where: { examKey: 'ssc-cgl' },
    });
    for (const [index, review] of attempts.entries()) {
      await db.mockTestAttempt.create({
        data: {
          setId: set.id,
          ownerToken: owner,
          questionIds: [],
          questionSnapshots: [],
          status: 'finalized',
          // Saved newest first, so only the finish time can order them.
          finalizedAt: new Date(Date.UTC(2026, 0, index + 1)),
          createdAt: new Date(Date.UTC(2027, 0, attempts.length - index)),
          result: {
            review: review.map(([id, status]) => ({ id, status })),
          },
        },
      });
    }
    return await openMistakeIds(db, 'ssc-cgl', owner);
  } finally {
    await db.mockTestAttempt.deleteMany({ where: { ownerToken: owner } });
    await db.$disconnect();
  }
}

const skip = !process.env.DATABASE_URL && 'DATABASE_URL is required.';

test(
  'latest answer decides, one correct clears, skips change nothing',
  { skip },
  async () => {
    assert.deepEqual(
      await openAfter(
        [
          ['a', 'incorrect'],
          ['b', 'incorrect'],
          ['c', 'skipped'],
        ],
        [
          ['a', 'skipped'],
          ['b', 'correct'],
          ['d', 'correct'],
        ],
        [['d', 'incorrect']],
      ),
      ['a', 'd'],
    );
  },
);

test('longest-standing mistakes come first', { skip }, async () => {
  assert.deepEqual(
    await openAfter(
      [
        ['a', 'incorrect'],
        ['b', 'incorrect'],
      ],
      [['a', 'incorrect']],
      // Cleared and missed again: a new mistake, so it moves to the back.
      [['a', 'correct']],
      [
        ['c', 'incorrect'],
        ['a', 'incorrect'],
      ],
    ),
    ['b', 'c', 'a'],
  );
});

test('questions withdrawn mid-start leave no empty attempt', async () => {
  let reads = 0;
  const database = {
    mockTestSet: {
      findUnique: async () => null,
      findMany: async () => [{ questionIds: ['a'] }],
    },
    $queryRaw: async () => [{ id: 'a' }],
    // Found while counting, gone by the time the question is read.
    mockQuestion: {
      findMany: async () => (reads++ ? [] : [{ id: 'a' }]),
    },
  } as unknown as PrismaClient;
  await assert.rejects(
    resolveMistakeQuestions(database, 'ssc-cgl', {
      setup: { mistakes: true, count: 10 },
      ownerToken: 'owner',
    }),
    PracticeValidationError,
  );
});

test('Practise again sends the chosen count, not the last session size', async (t) => {
  const bodies: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/start')) bodies.push(JSON.parse(String(init.body)));
    return Response.json({
      attemptId: 'x',
      questionIds: ['a'],
      questions: [],
    });
  });
  const set = {
    examKey: 'demo',
    setSlug: 'mistakes',
    kind: 'mistakes',
    questions: [],
  } as unknown as ClientMockTestSet;
  const hook = () => {
    let actions!: ReturnType<typeof useStartAttempt>;
    function Probe() {
      actions = useStartAttempt(set, useAttemptState(set, 'prior'), () => {});
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    return actions;
  };

  const chosen = hook();
  await chosen.handlePracticeAgain({ mistakes: true, count: 25 });
  await chosen.handleRetryMissed();
  await chosen.handleRestart();
  // A resumed session does not know the choice.
  await hook().handleRestart();

  assert.deepEqual(
    bodies.map((body) => (body as { count: number }).count),
    [25, 25, 10],
  );
});

test('a mistake start takes only mistakes and count', () => {
  assert.deepEqual(parseStartSetup({ mistakes: true, count: 10 }), {
    mistakes: true,
    count: 10,
  });
  for (const body of [
    { mistakes: false, count: 10 },
    { mistakes: true, count: 0 },
    { mistakes: true },
    { mistakes: true, count: 1, questionIds: ['x'] },
  ])
    assert.throws(() => parseStartSetup(body), PracticeValidationError);
});

test('the start form offers 10 by default, capped to the mistakes', () => {
  const form = (total: number) =>
    renderToStaticMarkup(
      createElement(MistakesStartForm, {
        total,
        starting: false,
        error: null,
        onStart: () => {},
      }),
    );
  assert.match(form(30), /30 questions to retry/);
  assert.match(form(30), /10 questions, no time limit/);
  assert.match(form(3), /3 questions, no time limit/);
});

test('the mistakes page is registered and not indexable', () => {
  const policy = SEO_ROUTE_REGISTRY.find(
    (route) => route.pattern === '/mock-tests/[examKey]/mistakes',
  );
  assert.equal(policy?.indexable, false);
  assert.equal(policy?.inSitemap, false);
});

test('mistakes are read from the owner, started oldest first and cleared', async (t) => {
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
  t.after(async () => {
    await app.close();
    await db.$disconnect();
  });
  await importMockTestsV0(db);
  const user = `mistakes-${Date.now()}`;
  const base = '/api/mock-tests/ssc-cgl';
  const post = (path: string, payload?: object, as = user) =>
    app.inject({
      method: 'POST',
      url: `${base}/${path}`,
      headers: { 'x-user': as },
      ...(payload && { payload }),
    });
  const count = (as = user) =>
    app.inject({ url: `${base}/mistakes/count`, headers: { 'x-user': as } });
  const submit = async (
    slug: string,
    attemptId: string,
    chosen: Record<string, string>,
  ) => {
    const res = await post(`${slug}/submit`, { attemptId, answers: chosen });
    assert.equal(res.statusCode, 200, res.body);
  };
  const correct = async (id: string) =>
    (await db.mockQuestion.findUniqueOrThrow({ where: { id } }))
      .correctOptionId;
  const wrong = async (id: string) => {
    const q = await db.mockQuestion.findUniqueOrThrow({ where: { id } });
    const options = q.options as { id: string }[];
    return options.find((o) => o.id !== q.correctOptionId)!.id;
  };

  assert.equal((await count('')).statusCode, 401);
  assert.deepEqual((await count()).json(), { count: 0 });
  const none = await post('mistakes/start', { mistakes: true, count: 10 });
  assert.equal(none.statusCode, 400);
  assert.equal(
    await db.mockTestAttempt.count({ where: { ownerToken: `user:${user}` } }),
    0,
  );

  const paper = '2024-tier-2-paper-1';
  const first = (await post(`${paper}/start`)).json();
  const [q1, q2, q3] = first.questionIds as string[];
  await submit(paper, first.attemptId, {
    [q2]: await wrong(q2),
    [q3]: await correct(q3),
  });
  const second = (await post(`${paper}/start`)).json();
  await submit(paper, second.attemptId, { [q1]: await wrong(q1) });
  // Unfinished attempts do not count.
  const open = (await post(`${paper}/start`)).json();
  await post(`${paper}/answer`, {
    attemptId: open.attemptId,
    questionId: q2,
    optionId: await correct(q2),
  });

  const counted = await count();
  assert.deepEqual(counted.json(), { count: 2 });
  assert.equal(counted.headers['cache-control'], 'private, no-store');
  assert.deepEqual((await count('someone-else')).json(), { count: 0 });

  const one = await post('mistakes/start', { mistakes: true, count: 1 });
  assert.deepEqual(one.json().questionIds, [q2]);
  const all = (
    await post('mistakes/start', { mistakes: true, count: 10 })
  ).json();
  assert.deepEqual(all.questionIds, [q2, q1]);
  assert.equal(all.setSlug, 'mistakes');
  assert.match(all.title, /Mistakes \(2 questions\)/);
  assert.equal(all.deadlineAtMs, null);
  await submit('mistakes', all.attemptId, { [q2]: await correct(q2) });
  assert.deepEqual((await count()).json(), { count: 1 });

  const history = await app.inject({
    url: '/api/mock-tests/attempts',
    headers: { 'x-user': user },
  });
  assert.ok(
    history
      .json()
      .attempts.some(
        (a: { examName: string; set: { setSlug: string } }) =>
          a.set.setSlug === 'mistakes' && a.examName,
      ),
  );
  // The slug is only for mistake sessions.
  assert.equal((await post('mistakes/start')).statusCode, 400);
  assert.equal(
    (await post(`${paper}/start`, { mistakes: true, count: 1 })).statusCode,
    400,
  );
});
