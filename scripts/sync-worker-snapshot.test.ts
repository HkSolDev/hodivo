import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '../generated/prisma/index.js';
import { syncSourceContent } from '../src/worker/sync-worker.js';

test('readMasterSnapshot passes isolationLevel RepeatableRead and maxWait 15_000 to master.$transaction', async () => {
  const seenOptions: Array<Record<string, unknown> | undefined> = [];
  const tx = {
    source: {
      findUnique: async () => null,
    },
  };
  const master = {
    $transaction: async (
      fn: (client: typeof tx) => Promise<unknown>,
      options?: Record<string, unknown>,
    ) => {
      seenOptions.push(options);
      return fn(tx);
    },
  } as unknown as PrismaClient;

  const slave = {
    $transaction: async (ops: unknown[]) => ops,
    post: {
      deleteMany: async () => ({ count: 0 }),
    },
    source: {
      deleteMany: async () => ({ count: 0 }),
    },
  } as unknown as PrismaClient;

  const result = await syncSourceContent('missing-source-id', master, slave);
  assert.deepEqual(result, { postIds: [], masterEvents: [] });
  assert.equal(seenOptions.length, 1);
  assert.deepEqual(seenOptions[0], {
    isolationLevel: 'RepeatableRead',
    maxWait: 15_000,
  });
});
