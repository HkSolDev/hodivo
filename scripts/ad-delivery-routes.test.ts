import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { registerAdDeliveryRoutes } from '../src/routes/ad-delivery.js';

const origin = 'http://localhost:8080';
const id = '66508993-710b-4ba8-a7ac-c4210f7ca2ce';

test('Hodivo promotion can take a slot without issuing a paid delivery', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const sample = t.mock.method(Math, 'random', () => 0.19);
  let issued = 0;
  registerAdDeliveryRoutes(app, {
    nodeEnv: 'development',
    campaignId: id,
    origin,
    async place() {
      issued++;
      return { deliveryId: id };
    },
    async record() {
      assert.fail('Placement requests must not bill');
    },
  });
  const request = {
    method: 'POST' as const,
    url: '/api/ad-delivery/placements',
    headers: { origin },
    payload: { placement: 'home-job' },
  };
  assert.equal((await app.inject(request)).statusCode, 204);
  assert.equal(issued, 0);
  sample.mock.mockImplementation(() => 0.2);
  assert.equal((await app.inject(request)).statusCode, 200);
  assert.equal(issued, 1);
});

test('local pilot bounds view batches and only a POST bills a click', async () => {
  const app = Fastify();
  const calls: string[] = [];
  registerAdDeliveryRoutes(app, {
    nodeEnv: 'development',
    campaignId: id,
    origin,
    async place() {
      return { deliveryId: id, headline: 'Sample ad', imageUrl: null };
    },
    async record(deliveryId, event) {
      calls.push(event + ':' + deliveryId);
      return { outcome: 'counted', destination: 'https://example.test/' };
    },
  });
  try {
    const headers = { origin };
    const oversized = await app.inject({
      method: 'POST',
      url: '/api/ad-delivery/views',
      headers,
      payload: { ids: Array(11).fill(id) },
    });
    assert.equal(oversized.statusCode, 400);
    assert.equal(
      (
        await app.inject({
          method: 'GET',
          url: '/api/ad-delivery/click?deliveryId=' + id,
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: '/api/ad-delivery/views',
          payload: { ids: [id] },
        })
      ).statusCode,
      403,
    );
    assert.deepEqual(calls, []);

    const batch = await app.inject({
      method: 'POST',
      url: '/api/ad-delivery/views',
      headers,
      payload: { ids: [id, id] },
    });
    assert.deepEqual(batch.json(), { results: [{ id, status: 'counted' }] });
    const click = await app.inject({
      method: 'POST',
      url: '/api/ad-delivery/click',
      headers: {
        ...headers,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: 'deliveryId=' + id,
    });
    assert.equal(click.statusCode, 303);
    assert.equal(click.headers.location, 'https://example.test/');
    assert.deepEqual(calls, ['view:' + id, 'click:' + id]);
  } finally {
    await app.close();
  }
});
