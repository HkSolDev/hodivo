import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdViewQueue } from '../components/ads/ad-view-queue.js';

const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

test('sends ten IDs at once and flushes the remaining distinct ID in the background', async () => {
  const sent: { ids: readonly string[]; background: boolean }[] = [];
  const queue = createAdViewQueue(async (ids, background) => {
    sent.push({ ids, background });
    return ids;
  });
  for (let index = 0; index < 11; index++) queue.enqueue(id(index));
  queue.enqueue(id(0));
  await queue.flushInBackground();
  assert.deepEqual(sent, [
    {
      ids: Array.from({ length: 10 }, (_, index) => id(index)),
      background: false,
    },
    { ids: [id(10)], background: true },
  ]);
});

test('retries unresolved IDs only, and stops on the third attempt', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const sent: string[][] = [];
  const queue = createAdViewQueue(async (ids) => {
    sent.push([...ids]);
    if (sent.length === 1) return [id(0)];
    throw new Error('retry');
  });
  queue.enqueue(id(0));
  queue.enqueue(id(1));
  await queue.flushInBackground();
  for (let retry = 0; retry < 3; retry++) {
    context.mock.timers.tick(2000);
    await Promise.resolve();
    await Promise.resolve();
  }
  assert.deepEqual(sent, [[id(0), id(1)], [id(1)], [id(1)]]);
});

test('flushes a partial batch two seconds after its oldest queued view', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const sent: string[][] = [];
  const queue = createAdViewQueue(async (ids) => {
    sent.push([...ids]);
    return ids;
  });
  queue.enqueue(id(0));
  context.mock.timers.tick(1500);
  queue.enqueue(id(1));
  context.mock.timers.tick(499);
  assert.deepEqual(sent, []);
  context.mock.timers.tick(1);
  await Promise.resolve();
  assert.deepEqual(sent, [[id(0), id(1)]]);
});
