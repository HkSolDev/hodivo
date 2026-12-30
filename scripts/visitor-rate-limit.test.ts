// Rate limits follow the Cloudflare visitor address, not the proxy every visitor shares.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import Fastify from 'fastify';
import { buildApp } from '../src/app.js';
import { createAuth } from '../src/auth/auth.js';
import { registerAdDeliveryMediaRoutes } from '../src/routes/ad-delivery-media.js';
import { registerDirectAdDeliveryRoutes } from '../src/routes/ad-delivery.js';

const origin = 'https://aptus.example';
const id = '66508993-710b-4ba8-a7ac-c4210f7ca2ce';
const proxy = '172.18.0.5';
const visitorA = { 'cf-connecting-ip': '198.51.100.1' };
const visitorB = { 'cf-connecting-ip': '2001:db8:b::1' };

type Send = (
  headers?: Record<string, string>,
  remoteAddress?: string,
) => Promise<number>;

function adSender(path: string, payload: object) {
  return (t: TestContext): Send => {
    const app = Fastify();
    t.after(() => app.close());
    registerDirectAdDeliveryRoutes(app, {
      origin,
      place: () => Promise.resolve({ deliveryId: id }),
      record: () =>
        Promise.resolve({ outcome: 'counted', destination: `${origin}/ad` }),
      rateLimits: { placements: 2, views: 2, click: 2 },
    });
    return async (headers = {}, remoteAddress = proxy) =>
      (
        await app.inject({
          method: 'POST',
          url: `/api/ad-delivery/${path}`,
          remoteAddress,
          headers: { origin, ...headers },
          payload,
        })
      ).statusCode;
  };
}

function adMediaSender(t: TestContext): Send {
  const app = Fastify();
  t.after(() => app.close());
  registerAdDeliveryMediaRoutes(app, { HODIVO_DIRECT_ADS_ENABLED: '1' }, 2);
  // An unknown size is refused after the limiter, before any database read.
  return async (headers = {}, remoteAddress = proxy) =>
    (
      await app.inject({
        url: `/api/ad-delivery/media/${id}/unknown`,
        remoteAddress,
        headers,
      })
    ).statusCode;
}

function authSender(t: TestContext): Send {
  const app = buildApp(
    createAuth({
      origin,
      secret: 'fictional-test-only-secret-not-for-production-0123456789',
      googleClientId: 'example.apps.googleusercontent.com',
      googleClientSecret: 'fictional-client-secret',
    }),
  );
  t.after(() => app.close());
  // A callback without state reaches the limiter, then fails without DB or OAuth I/O.
  return async (headers = {}, remoteAddress = proxy) =>
    (
      await app.inject({
        url: '/api/auth/callback/google?error=access_denied',
        remoteAddress,
        headers,
      })
    ).statusCode;
}

const limits = [
  { name: 'auth callback', sender: authSender, max: 10, ok: 302 },
  { name: 'ad media', sender: adMediaSender, max: 2, ok: 404 },
  {
    name: 'ad placements',
    sender: adSender('placements', { placement: 'home-job' }),
    max: 2,
    ok: 200,
  },
  {
    name: 'ad views',
    sender: adSender('views', { ids: [id] }),
    max: 2,
    ok: 200,
  },
  {
    name: 'ad click',
    sender: adSender('click', { deliveryId: id }),
    max: 2,
    ok: 303,
  },
];

for (const { name, sender, max, ok } of limits) {
  const setup = (t: TestContext) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const send = sender(t);
    const useAllowance = async (
      headers: (attempt: number) => Record<string, string>,
    ) => {
      for (let attempt = 0; attempt < max; attempt++)
        assert.equal(await send(headers(attempt)), ok);
    };
    return { send, useAllowance };
  };

  void test(`${name}: visitors behind one proxy have separate allowances`, async (t) => {
    const { send, useAllowance } = setup(t);
    await useAllowance(() => visitorA);
    assert.equal(await send(visitorA), 429);
    assert.equal(await send(visitorB), ok);
  });

  void test(`${name}: one visitor stays limited across proxies and forged headers`, async (t) => {
    const { send, useAllowance } = setup(t);
    await useAllowance(() => visitorA);
    const forged = {
      ...visitorA,
      'x-forwarded-for': '203.0.113.9',
      'x-aptus-peer-ip': '203.0.113.9',
    };
    assert.equal(await send(forged, '172.18.0.6'), 429);
  });

  void test(`${name}: a missing or invalid visitor header falls back to request.ip`, async (t) => {
    const { send, useAllowance } = setup(t);
    // Changing forged or invalid values must all count against the same proxy.
    await useAllowance((attempt) => ({
      'cf-connecting-ip': `999.0.0.${attempt}`,
      'x-forwarded-for': `203.0.113.${attempt}`,
      'x-aptus-peer-ip': `203.0.113.${attempt}`,
    }));
    assert.equal(await send(), 429);
    assert.equal(
      await send({ 'cf-connecting-ip': '198.51.100.1, 198.51.100.2' }),
      429,
    );
    assert.equal(await send({}, '172.18.0.6'), ok);
  });
}
