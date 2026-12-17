import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';
import {
  readDailyJobVisitors,
  saveDailyJobVisitors,
} from '../src/lib/job-visitor-history.js';

const redisUrl = process.env.APTUS_TEST_VISITOR_HISTORY_REDIS_URL;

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
      assert.equal(await redis.hGet(legacyKey, '2026-11-30'), '100:90');
    } finally {
      await redis.del([legacyKey, `hodivo:jobs:views:daily:v1:${jobId}`]);
      await redis.quit();
    }
  },
);
