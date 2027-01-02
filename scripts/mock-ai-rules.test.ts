import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';
import { after, afterEach, mock, test } from 'node:test';
import type { Generate } from '../src/lib/mock-ai/gemini.js';
import type { ReviewedQuestion } from '../src/lib/mock-ai/question.js';

const host = '127.0.0.1';
const database = (port: number) =>
  `postgresql://hodivo:hodivo-dev@${host}:${port}/hodivo`;
process.env.DATABASE_URL = database(55432);
process.env.SLAVE_DATABASE_URL = database(55433);
process.env.SYNC_REDIS_URL = '';
process.env.JOBS_REDIS_URL = '';
process.env.DOTENV_CONFIG_PATH = '/dev/null';

function reachable(port: number) {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host, port, timeout: 500 });
    function finish(ok: boolean) {
      socket.destroy();
      resolve(ok);
    }
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
  });
}

const online = (await Promise.all([55432, 55433, 56379].map(reachable))).every(
  Boolean,
);
if (!online) {
  test('mock AI rules', { skip: 'Start the isolated local stack' }, () => {});
} else {
  const prefix = `mock-ai-test:${randomUUID()}:`;
  const redis = createRequire(import.meta.url)(
    'redis',
  ) as typeof import('redis');
  const url = `redis://${host}:56379/9`;
  const cleanup = redis.createClient({ url });
  // The limits factory owns its client. Add a namespace while keeping real Redis operations.
  const { createClient } = redis;
  const clients = mock.method(
    redis,
    'createClient',
    (options: Parameters<typeof createClient>[0]) =>
      createClient({ ...options, keyPrefix: prefix }),
  );
  const { createMockAiLimits } = await import('../src/lib/mock-ai/limits.js');
  const limits = createMockAiLimits(url, { MOCK_AI_DAILY_CAP: '2' });
  assert.equal(clients.mock.callCount(), 1);
  clients.mock.restore();

  const { prisma: primary, prismaRead: replica } = await import('../src/db.js');
  const { createExplanations } =
    await import('../src/lib/mock-ai/explanations.js');
  const { createChat } = await import('../src/lib/mock-ai/chat.js');
  const { questionFingerprint } =
    await import('../src/lib/mock-ai/question.js');
  const { syncMockExplanation, syncMockChatMessage } =
    await import('../src/worker/sync-mock-ai.js');
  const deps = { primary, replica, limits };

  const questionId = { startsWith: prefix };

  afterEach(async () => {
    if (!cleanup.isOpen) await cleanup.connect();
    const keys = await cleanup.keys(`${prefix}*`);
    if (keys.length) await cleanup.del(keys);
    for (const db of [primary, replica]) {
      const where = { questionId };
      const select = { id: true };
      const rows = await db.mockExplanation.findMany({ where, select });
      const messages = await db.mockChatMessage.findMany({ where, select });
      await db.syncOutbox.deleteMany({
        where: {
          entityId: { in: [...rows, ...messages].map((row) => row.id) },
        },
      });
      await db.mockChatMessage.deleteMany({ where });
      await db.mockExplanation.deleteMany({ where });
    }
  });
  after(async () => {
    await limits.close();
    if (cleanup.isOpen) cleanup.destroy();
    await Promise.all([primary.$disconnect(), replica.$disconnect()]);
  });

  function review(
    id = prefix + randomUUID(),
    correctOptionId = 'b',
  ): ReviewedQuestion {
    const question = {
      id,
      sourcePaperId: 'math',
      sourceQuestionNumber: 1,
      officialQuestionId: null,
      questionType: 'single-choice' as const,
      sectionId: 's',
      topicId: 't',
      language: 'en',
      prompt: 'Two plus two?',
      options: [
        { id: 'a', text: '3' },
        { id: 'b', text: '4' },
      ],
      correctOptionId,
      explanation: '',
      answerSource: 'official_final' as const,
    };
    return {
      question,
      fingerprint: questionFingerprint(question),
      picked: 'a',
    };
  }

  const reply = {
    idea: 'Add.',
    steps: ['2 + 2 = 4'],
    remember: 'Count.',
    finalAnswer: 'b',
    options: ['a', 'b'].map((id) => ({
      id,
      correct: id === 'b',
      why: 'Count.',
    })),
  };
  const generate = mock.fn<Generate>(async () => JSON.stringify(reply));
  const { explain, vote } = createExplanations({ ...deps, generate });

  for (const people of [2, 12]) {
    test(`${people} simultaneous first clicks share one explanation`, async () => {
      const q = review();
      generate.mock.resetCalls();
      const results = await Promise.all(
        Array.from({ length: people }, () => explain(q, randomUUID())),
      );
      assert.equal(generate.mock.callCount(), 1);
      assert.ok(results.some((r) => r.status === 'ready'));
      if (people === 12) {
        assert.equal((await explain(review(), randomUUID())).status, 'ready');
        assert.equal(
          (await explain(review(), randomUUID())).status,
          'unavailable',
        );
        assert.equal(generate.mock.callCount(), 2);
      }
    });
  }

  async function seedExplanations(q: ReviewedQuestion, variants: number[]) {
    const { question, fingerprint } = q;
    const rows = await primary.mockExplanation.createManyAndReturn({
      data: variants.map((variant) => ({
        questionId: question.id,
        fingerprint,
        variant,
        ownerUserId: randomUUID(),
        model: 'fake',
        promptVersion: 1,
        status: variant <= 3 ? ('SHOWN' as const) : ('PRIVATE' as const),
        content: reply,
      })),
    });
    await Promise.all(
      rows.map((row) => syncMockExplanation(row.id, primary, replica)),
    );
    return rows;
  }

  async function publicCount(q: ReviewedQuestion) {
    return primary.mockExplanation.count({
      where: {
        questionId: q.question.id,
        fingerprint: q.fingerprint,
        status: 'SHOWN',
      },
    });
  }

  test('two readers asking for a third explanation keep the public count at three', async () => {
    const q = review();
    const seen = (await seedExplanations(q, [1, 2])).map((row) => row.id);
    const ask = () => explain(q, randomUUID(), seen);
    const results = await Promise.all([ask(), ask()]);
    assert.ok(results.some((result) => result.status === 'ready'));
    assert.equal(await publicCount(q), 3);
  });

  test('liking two private explanations together still leaves three public', async () => {
    const q = review();
    const rows = await seedExplanations(q, [1, 2, 3, 4, 5]);
    const liked = await Promise.all(
      rows
        .filter((row) => row.status === 'PRIVATE')
        .map((row) =>
          vote(q, row.ownerUserId, { explanationId: row.id, helpful: true }),
        ),
    );
    assert.ok(liked.every((result) => result?.myVote === true));
    assert.equal(await publicCount(q), 3);
  });

  const contradictory = { ...reply, finalAnswer: 'a' };
  const duplicate = { ...reply, options: [...reply.options, reply.options[0]] };
  for (const [name, key, invalid] of [
    [
      'reject flags that contradict the final answer and key',
      'a',
      contradictory,
    ],
    [
      'never show a wrong final answer when the flags agree with the key',
      'b',
      contradictory,
    ],
    ['reject a duplicate option id', 'b', duplicate],
  ] as const) {
    test(name, async () => {
      const model = mock.fn<Generate>(async () => JSON.stringify(invalid));
      const service = createExplanations({ ...deps, generate: model });
      const result = await service.explain(
        review(undefined, key),
        randomUUID(),
      );
      assert.equal(model.mock.callCount(), 1);
      if (key !== invalid.finalAnswer && result.status === 'ready') {
        assert.equal(result.explanation.content.finalAnswer, key);
        return;
      }
      assert.ok(
        result.status === 'failed' || result.status === 'checking',
        result.status,
      );
    });
  }

  test('the site-wide chat cap is shared and refunds restore capacity', async () => {
    const client = mock.method(
      redis,
      'createClient',
      (options: Parameters<typeof createClient>[0]) =>
        createClient({ ...options, keyPrefix: prefix }),
    );
    const capped = createMockAiLimits(url, { MOCK_AI_CHAT_DAILY_CAP: '2' });
    client.mock.restore();
    try {
      const first = await capped.takeChat(randomUUID());
      assert.ok(first);
      assert.ok(await capped.takeChat(randomUUID()));
      assert.equal(await capped.takeChat(randomUUID()), null);
      if (!cleanup.isOpen) await cleanup.connect();
      const keys = await cleanup.keys(`${prefix}hodivo:mockai:chats:*`);
      assert.equal(keys.length, 1);
      assert.equal(await cleanup.ttl(keys[0]), -1);
      await first.refund();
      assert.ok(await capped.takeChat(randomUUID()));
    } finally {
      await capped.close();
    }
  });

  test('a failed model call leaves all 20 messages available', async () => {
    const q = review();
    const user = randomUUID();
    const model = mock.fn<Generate>(async () => {
      throw new Error('offline');
    });
    const chat = createChat({ ...deps, generate: model });
    const result = await chat.send(q, user, 'Help?');
    assert.equal(model.mock.callCount(), 1);
    assert.equal(result.status, 'failed');
    assert.equal(await limits.chatLeft(user), 20);
  });

  test('a corrected question starts a fresh conversation', async () => {
    const q = review();
    const user = randomUUID();
    const model = mock.fn<Generate>(async () => 'OK');
    const chat = createChat({ ...deps, generate: model });
    assert.equal((await chat.send(q, user, 'old turn')).status, 'ready');
    const messages = await primary.mockChatMessage.findMany({
      where: { authUserId: user },
    });
    for (const row of messages)
      await syncMockChatMessage(row.id, primary, replica);
    assert.equal(
      (await chat.send(review(q.question.id, 'a'), user, 'new turn')).status,
      'ready',
    );
    const { turns } = model.mock.calls[1].arguments[0];
    assert.deepEqual(
      turns.map((turn) => turn.text),
      ['new turn'],
    );
  });

  test('chat allows more than five per question and refuses 21 per day', async () => {
    const user = randomUUID();
    const model = mock.fn<Generate>(async () => 'OK');
    const chat = createChat({ ...deps, generate: model });
    const q = review();
    for (let i = 0; i < 6; i++)
      assert.equal((await chat.send(q, user, 'Why?')).status, 'ready');
    const other = review();
    for (let i = 0; i < 14; i++)
      assert.equal((await chat.send(other, user, 'Why?')).status, 'ready');
    assert.equal((await chat.send(review(), user, 'More?')).status, 'limit');
    assert.equal(model.mock.callCount(), 20);
  });
}
