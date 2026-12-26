import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';
import {
  DAILY_JOB_VISITOR_TTL_SECONDS,
  readDailyJobVisitors,
  saveDailyJobVisitors,
} from '../src/lib/job-visitor-history.js';

const redisUrl = process.env.APTUS_TEST_VISITOR_HISTORY_REDIS_URL;

test('saveDailyJobVisitors sets a 30-day EXPIRE on daily view history keys', async () => {
  let capturedScript = '';
  let capturedKeys: string[] = [];
  let capturedArgs: string[] = [];
  const redis = {
    eval: async (
      script: string,
      options?: { keys?: string[]; arguments?: string[] },
    ) => {
      capturedScript = script;
      capturedKeys = options?.keys ?? [];
      capturedArgs = options?.arguments ?? [];
      return 1;
    },
    hGetAll: async () => ({}),
  };

  await saveDailyJobVisitors(redis, 'job-123', '2026-12-23', 42, 1_700_000_000);

  assert.equal(DAILY_JOB_VISITOR_TTL_SECONDS, 30 * 24 * 60 * 60);
  assert.match(
    capturedScript,
    /redis\.call\('EXPIRE',\s*KEYS\[1\],\s*tonumber\(ARGV\[4\]\)\)/,
  );
  assert.deepEqual(capturedKeys, ['hodivo:jobs:views:daily:v1:job-123']);
  assert.deepEqual(capturedArgs, [
    '2026-12-23',
    '1700000000',
    '42',
    String(30 * 24 * 60 * 60),
  ]);
});

test(
  'daily view history replaces counts, rejects late polls, and preserves legacy visitors',
  {
    skip: !redisUrl,
  },
  async () => {
    assert.equal(new URL(redisUrl!).hostname, '127.0.0.1');
    const redis = await createClient({ url: redisUrl }).connect();
    const jobId = randomUUID();
    const legacyKey = `hodivo:jobs:visitors:daily:v1:${jobId}`;
    try {
      await redis.hSet(legacyKey, '2026-11-30', '100:90');
      await saveDailyJobVisitors(redis, jobId, '2026-11-30', 12, 100);
      await saveDailyJobVisitors(redis, jobId, '2026-11-30', 15, 200);
      await saveDailyJobVisitors(redis, jobId, '2026-12-01', 3, 300);
      await saveDailyJobVisitors(redis, jobId, '2026-11-30', 13, 150);

      assert.deepEqual(await readDailyJobVisitors(redis, jobId), {
        '2026-11-30': 15,
        '2026-12-01': 3,
      });
      const ttl = await redis.ttl(`hodivo:jobs:views:daily:v1:${jobId}`);
      assert.ok(ttl > 0 && ttl <= DAILY_JOB_VISITOR_TTL_SECONDS);
      assert.equal(await redis.hGet(legacyKey, '2026-11-30'), '100:90');
    } finally {
      await redis.del([legacyKey, `hodivo:jobs:views:daily:v1:${jobId}`]);
      await redis.quit();
    }
  },
);
