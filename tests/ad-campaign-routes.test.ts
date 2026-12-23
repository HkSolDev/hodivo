import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { AppAuth } from '../src/auth/auth.js';
import { registerAdCampaignRoutes } from '../src/routes/ad-campaigns.js';

test('ad campaign routes reject non-empty invalid JSON bodies with 400 and allow empty object', async (context) => {
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    HODIVO_LOCAL_AUTH: process.env.HODIVO_LOCAL_AUTH,
    HODIVO_RAZORPAY_TEST_KEY_ID: process.env.HODIVO_RAZORPAY_TEST_KEY_ID,
    HODIVO_RAZORPAY_TEST_KEY_SECRET:
      process.env.HODIVO_RAZORPAY_TEST_KEY_SECRET,
  };
  Object.assign(process.env, {
    NODE_ENV: 'development',
    HODIVO_LOCAL_AUTH: '1',
    HODIVO_RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture123',
    HODIVO_RAZORPAY_TEST_KEY_SECRET: 'secret_fixture',
  });
  context.after(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const origin = 'http://localhost:8080';
  const auth = {
    options: { baseURL: origin },
    api: {
      async getSession() {
        return {
          user: { id: 'user-fixture-1' },
          session: { expiresAt: new Date(Date.now() + 60_000) },
        };
      },
    },
  } as unknown as AppAuth;
  const app = Fastify();
  context.after(() => app.close());
  registerAdCampaignRoutes(app, auth);

  const validId = '0ae2d8a5-3496-4d02-a51b-937ed9e797a4';
  const headers = { origin, 'content-type': 'application/json' };
  for (const payload of ['null', '[]', '"hi"', '{"extra":1}']) {
    const checkout = await app.inject({
      method: 'POST',
      url: `/api/ad-campaigns/${validId}/checkout`,
      headers,
      payload,
    });
    assert.equal(checkout.statusCode, 400);
    assert.deepEqual(checkout.json(), { error: 'Invalid checkout retry.' });

    const confirm = await app.inject({
      method: 'POST',
      url: `/api/ad-campaigns/${validId}/confirm`,
      headers,
      payload,
    });
    assert.equal(confirm.statusCode, 400);
    assert.deepEqual(confirm.json(), { error: 'Invalid payment details.' });
  }

  // Empty plain object passes body validation and proceeds past the 400/415 checks
  // (404 when Postgres is reachable in CI, 503 when running without a DB locally).
  for (const action of ['checkout', 'confirm', 'checkout-status'] as const) {
    const response = await app.inject({
      method: 'POST',
      url: `/api/ad-campaigns/${validId}/${action}`,
      headers,
      payload: '{}',
    });
    assert.notEqual(response.statusCode, 400);
    assert.notEqual(response.statusCode, 415);
    const body = response.json() as { error?: string };
    assert.ok(
      (response.statusCode === 404 &&
        body.error === 'Campaign unavailable.') ||
        (response.statusCode === 503 &&
          body.error === 'Could not check payment. Try again.'),
      `Unexpected ${action} response: ${response.statusCode} ${JSON.stringify(body)}`,
    );
  }
});
