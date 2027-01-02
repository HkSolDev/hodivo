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
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
  });
}

const online = (await Promise.all([55432, 55433, 56379].map(reachable))).every(
  Boolean,
);
if (!online) {
  test(
    'mock AI languages',
    { skip: 'Start the isolated local stack' },
    () => {},
  );
} else {
  const prefix = `mock-ai-language:${randomUUID()}:`;
  const redis = createRequire(import.meta.url)(
    'redis',
  ) as typeof import('redis');
  const url = `redis://${host}:56379/9`;
  const cleanup = redis.createClient({ url });
  const { createClient } = redis;
  const clients = mock.method(
    redis,
    'createClient',
    (options: Parameters<typeof createClient>[0]) =>
      createClient({ ...options, keyPrefix: prefix }),
  );
  const { createMockAiLimits } = await import('../src/lib/mock-ai/limits.js');
  const limits = createMockAiLimits(url);
  clients.mock.restore();
  const { prisma: primary, prismaRead: replica } = await import('../src/db.js');
  const { createExplanations } =
    await import('../src/lib/mock-ai/explanations.js');
  const { questionFingerprint } =
    await import('../src/lib/mock-ai/question.js');
  const { syncMockExplanation } = await import('../src/worker/sync-mock-ai.js');

  afterEach(async () => {
    if (!cleanup.isOpen) await cleanup.connect();
    const keys = await cleanup.keys(`${prefix}*`);
    if (keys.length) await cleanup.del(keys);
    for (const db of [primary, replica]) {
      const where = { questionId: { startsWith: prefix } };
      const rows = await db.mockExplanation.findMany({
        where,
        select: { id: true },
      });
      await db.syncOutbox.deleteMany({
        where: { entityId: { in: rows.map((row) => row.id) } },
      });
      await db.mockExplanation.deleteMany({ where });
    }
  });
  after(async () => {
    await limits.close();
    if (cleanup.isOpen) cleanup.destroy();
    await Promise.all([primary.$disconnect(), replica.$disconnect()]);
  });

  function review(): ReviewedQuestion {
    const question = {
      id: prefix + randomUUID(),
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
      correctOptionId: 'b',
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
  const { explain } = createExplanations({
    primary,
    replica,
    limits,
    generate,
  });

  test('languages save and count separately, and Hindi is reused', async () => {
    const q = review();
    const user = randomUUID();
    generate.mock.resetCalls();
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const result = await explain(q, user, seen, 'hi');
      assert.equal(result.status, 'ready');
      if (result.status !== 'ready') return;
      seen.push(result.explanation.id);
      await syncMockExplanation(result.explanation.id, primary, replica);
      if (i === 0) {
        const reused = await explain(q, user, [], 'hi');
        assert.equal(reused.status, 'ready');
        if (reused.status !== 'ready') return;
        assert.equal(reused.explanation.id, result.explanation.id);
        assert.equal(generate.mock.callCount(), 1);
      }
    }
    assert.match(
      generate.mock.calls[0].arguments[0].turns[0].text,
      /Devanagari/i,
    );
    assert.equal(generate.mock.callCount(), 3);
    const english = await explain(q, user, [], 'en');
    assert.equal(english.status, 'ready');
    assert.equal(generate.mock.callCount(), 4);
    const rows = await primary.mockExplanation.findMany({
      where: { questionId: q.question.id },
    });
    assert.deepEqual(
      rows
        .filter((row) => row.language === 'hi')
        .map((row) => row.variant)
        .sort(),
      [1, 2, 3],
    );
    assert.deepEqual(
      rows.filter((row) => row.language === 'en').map((row) => row.variant),
      [1],
    );
    assert.ok(rows.every((row) => row.status === 'SHOWN'));
  });

  test('a dispute in either language blocks the other', async () => {
    for (const [disputed, requested] of [
      ['hi', 'en'],
      ['en', 'hi'],
    ] as const) {
      const q = review();
      const row = await primary.mockExplanation.create({
        data: {
          questionId: q.question.id,
          fingerprint: q.fingerprint,
          language: disputed,
          variant: 1,
          ownerUserId: randomUUID(),
          model: 'fake',
          promptVersion: 1,
          status: 'DISPUTED',
          content: reply,
        },
      });
      await syncMockExplanation(row.id, primary, replica);
      generate.mock.resetCalls();
      assert.equal(
        (await explain(q, randomUUID(), [], requested)).status,
        'checking',
      );
      assert.equal(generate.mock.callCount(), 0);
    }
  });
}
