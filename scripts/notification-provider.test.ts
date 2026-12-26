import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authDatabase } from './helpers/auth-database.js';
import { sendDeliveryWithFallback } from '../src/lib/notification-provider.js';
import { sendPilotDeliveryOnce } from '../src/lib/notification-delivery-pilot.js';

const connection = process.env.TEST_DATABASE_URL;

const baseEnv: NodeJS.ProcessEnv = {
  NOTIFICATION_TEST_EMAIL: 'pilot@hodivo.app',
  NOTIFICATION_FROM: 'Hodivo Alerts <updates@alerts.hodivo.app>',
  RESEND_API_KEY: 're_test_secret_key',
  BREVO_API_KEY: 'xkeysib-test-secret-key',
  MAILTRAP_API_TOKEN: 'mt_test_secret_token',
};

const sampleEmail = {
  deliveryId: 'deliv-1',
  from: 'Hodivo Alerts <updates@alerts.hodivo.app>',
  to: 'pilot@hodivo.app',
  subject: 'Admit card available: SSC CGL 2026',
  text: 'SSC CGL 2026\n\nhttps://hodivo.app/exam-updates/ssc-cgl-2026',
  html: '<p>SSC CGL 2026</p>',
};

test('Provider fallback: Resend acceptance stops at Resend and sends Idempotency-Key', async () => {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const res = await sendDeliveryWithFallback({
    email: sampleEmail,
    env: baseEnv,
    fetchFn: async (input, init) => {
      calls.push({
        url: String(input),
        headers: init?.headers as Record<string, string>,
      });
      return new Response(JSON.stringify({ id: 're_msg_123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  assert.deepEqual(res, {
    ok: true,
    provider: 'resend',
    messageId: 're_msg_123',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].headers['Idempotency-Key'], 'hodivo-delivery-deliv-1');
});

test('Provider fallback: Resend quota -> Brevo retry-queue acceptance stops fallback', async () => {
  const urls: string[] = [];
  const res = await sendDeliveryWithFallback({
    email: sampleEmail,
    env: baseEnv,
    fetchFn: async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('resend.com')) {
        return new Response(JSON.stringify({ name: 'daily_quota_exceeded' }), {
          status: 429,
        });
      }
      return new Response(JSON.stringify({ messageId: '<brevo-queued-1>' }), {
        status: 201,
      });
    },
  });

  assert.deepEqual(res, {
    ok: true,
    provider: 'brevo',
    messageId: '<brevo-queued-1>',
  });
  assert.deepEqual(urls, [
    'https://api.resend.com/emails',
    'https://api.brevo.com/v3/smtp/email',
  ]);
});

test('Provider fallback: Resend quota + Brevo capacity exhausted -> Mailtrap Live Sending', async () => {
  const urls: string[] = [];
  const attempts: string[] = [];
  const res = await sendDeliveryWithFallback({
    email: sampleEmail,
    env: baseEnv,
    checkCapacity: async (provider) =>
      provider === 'brevo'
        ? { available: false, reason: 'brevo daily cap reached' }
        : { available: true },
    onAttemptEvent: async (ev) => {
      attempts.push(`${ev.provider}:${ev.outcome}`);
    },
    fetchFn: async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('resend.com')) {
        return new Response(
          JSON.stringify({ name: 'monthly_quota_exceeded' }),
          { status: 429 },
        );
      }
      return new Response(
        JSON.stringify({ success: true, message_ids: ['mt_live_999'] }),
        { status: 200 },
      );
    },
  });

  assert.deepEqual(res, {
    ok: true,
    provider: 'mailtrap',
    messageId: 'mt_live_999',
  });
  assert.deepEqual(urls, [
    'https://api.resend.com/emails',
    'https://send.api.mailtrap.io/api/send',
  ]);
  assert.deepEqual(attempts, [
    'resend:ATTEMPTING',
    'resend:QUOTA_REJECTED',
    'brevo:SKIPPED_CAPACITY',
    'mailtrap:ATTEMPTING',
    'mailtrap:ACCEPTED',
  ]);
});

test('Provider fallback: ambiguous timeout stops automatic fallback with zero fallback calls', async () => {
  const urls: string[] = [];
  const res = await sendDeliveryWithFallback({
    email: sampleEmail,
    env: baseEnv,
    fetchFn: async (input) => {
      urls.push(String(input));
      throw new DOMException('Timed out', 'TimeoutError');
    },
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.kind, 'ambiguous');
    assert.equal(res.provider, 'resend');
  }
  assert.deepEqual(urls, ['https://api.resend.com/emails']);
});

test('Provider fallback: all providers unavailable returns no_available_provider', async () => {
  const res = await sendDeliveryWithFallback({
    email: sampleEmail,
    env: baseEnv,
    fetchFn: async (input) => {
      const url = String(input);
      if (url.includes('resend.com')) {
        return new Response(JSON.stringify({ name: 'daily_quota_exceeded' }), {
          status: 429,
        });
      }
      if (url.includes('brevo.com')) {
        return new Response(JSON.stringify({ code: 'not_enough_credits' }), {
          status: 402,
        });
      }
      return new Response(JSON.stringify({ errors: ['Daily limit reached'] }), {
        status: 429,
      });
    },
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.kind, 'no_available_provider');
  }
});

test('Provider fallback: bad key surfaces as error without fallback or leaking credentials', async () => {
  const urls: string[] = [];
  const res = await sendDeliveryWithFallback({
    email: sampleEmail,
    env: baseEnv,
    fetchFn: async (input) => {
      urls.push(String(input));
      return new Response(
        JSON.stringify({ message: 'Invalid key re_test_secret_key' }),
        { status: 401 },
      );
    },
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.kind, 'error');
    assert.equal(res.provider, 'resend');
    assert.equal(res.reason, 'resend: HTTP 401');
    assert.ok(!res.reason.includes('re_test_secret_key'));
  }
  assert.deepEqual(urls, ['https://api.resend.com/emails']);
});

test(
  'Stage 3 local Postgres pilot: concurrency, recipient check, crash window reconciliation, and Neon-unreachable operation',
  { skip: !connection },
  async (t) => {
    const { database: slave } = await authDatabase(t, connection!);

    const pilotUser = await slave.authUser.create({
      data: {
        id: 'u-pilot',
        name: 'Pilot User',
        email: 'pilot@hodivo.app',
      },
    });
    const otherUser = await slave.authUser.create({
      data: {
        id: 'u-other',
        name: 'Other User',
        email: 'other@hodivo.app',
      },
    });

    const rec = await slave.recruitment.create({
      data: {
        id: 'rec-pilot',
        identityKey: 'ssc:cgl-pilot',
        issuerKey: 'ssc',
        title: 'SSC CGL 2026',
        cycleLabel: '2026',
      },
    });

    const admitNotice = await slave.recruitmentUpdate.create({
      data: {
        id: 'upd-admit-pilot',
        recruitmentId: rec.id,
        slug: 'ssc-cgl-admit-2026',
        sourceItemKey: 'ssc-cgl-admit-2026',
        kind: 'ADMIT_CARD',
        scope: 'RECRUITMENT_WIDE',
        title: 'SSC CGL Tier-I Admit Card 2026',
        summary: 'Admit card released.',
        officialNoticeUrl: 'https://ssc.gov.in/admit',
        status: 'PUBLISHED',
        verifiedAt: new Date(),
        publishedAt: new Date(),
        details: { availability: 'AVAILABLE' },
      },
    });

    const admitEvent = await slave.notificationOutboxEvent.create({
      data: {
        id: 'evt-admit-pilot',
        noticeId: admitNotice.id,
        eventType: 'ADMIT_CARD_PUBLISHED',
        dedupeKey: `ADMIT_CARD_PUBLISHED:${admitNotice.id}`,
        status: 'COMPLETED',
        fanoutCompletedAt: new Date(),
      },
    });

    const delivery = await slave.notificationDelivery.create({
      data: {
        id: 'deliv-pilot-1',
        eventId: admitEvent.id,
        userId: pilotUser.id,
        channel: 'EMAIL',
        status: 'QUEUED',
      },
    });

    const wrongInboxDelivery = await slave.notificationDelivery.create({
      data: {
        id: 'deliv-wrong-inbox',
        eventId: admitEvent.id,
        userId: otherUser.id,
        channel: 'EMAIL',
        status: 'QUEUED',
      },
    });

    const neonUnreachableEnv: NodeJS.ProcessEnv = {
      ...baseEnv,
      DATABASE_URL: 'postgresql://127.0.0.1:1/unreachable',
    };

    // 1. Missing ID and wrong inbox are rejected without claiming.
    const missingRes = await sendPilotDeliveryOnce({
      deliveryId: 'missing-id',
      slave,
      env: neonUnreachableEnv,
    });
    assert.equal(missingRes.status, 'not_found');

    const wrongInboxRes = await sendPilotDeliveryOnce({
      deliveryId: wrongInboxDelivery.id,
      slave,
      env: neonUnreachableEnv,
    });
    assert.equal(wrongInboxRes.status, 'recipient_mismatch');
    assert.equal(
      (
        await slave.notificationDelivery.findUniqueOrThrow({
          where: { id: wrongInboxDelivery.id },
        })
      ).status,
      'QUEUED',
    );

    // 2. Two concurrent invocations make at most one provider send attempt.
    let providerCalls = 0;
    let sentProviderId: string | null = null;
    const [r1, r2] = await Promise.all([
      sendPilotDeliveryOnce({
        deliveryId: delivery.id,
        slave,
        env: neonUnreachableEnv,
        fetchFn: async () => {
          providerCalls += 1;
          sentProviderId = 're_conc_1';
          return new Response(JSON.stringify({ id: 're_conc_1' }), {
            status: 200,
          });
        },
      }),
      sendPilotDeliveryOnce({
        deliveryId: delivery.id,
        slave,
        env: neonUnreachableEnv,
        fetchFn: async () => {
          providerCalls += 1;
          sentProviderId = 're_conc_2';
          return new Response(JSON.stringify({ id: 're_conc_2' }), {
            status: 200,
          });
        },
      }),
    ]);
    assert.equal(providerCalls, 1);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, ['already_claimed', 'sent']);

    // 3. Second run on accepted delivery stays closed.
    const repeatRes = await sendPilotDeliveryOnce({
      deliveryId: delivery.id,
      slave,
      env: neonUnreachableEnv,
      fetchFn: async () => {
        throw new Error('Must not call provider on already sent delivery');
      },
    });
    assert.equal(repeatRes.status, 'already_processed');

    const savedDelivery = await slave.notificationDelivery.findUniqueOrThrow({
      where: { id: delivery.id },
      include: { attempts: { orderBy: { createdAt: 'asc' } } },
    });
    assert.equal(savedDelivery.status, 'SENT');
    assert.equal(savedDelivery.provider, 'resend');
    // Either concurrent call may win the claim; the stored id must match the one that sent.
    assert.equal(savedDelivery.providerMessageId, sentProviderId);
    assert.equal(savedDelivery.reconciliationRequired, false);
    assert.deepEqual(
      savedDelivery.attempts.map((a) => `${a.provider}:${a.outcome}`),
      ['resend:ATTEMPTING', 'resend:ACCEPTED'],
    );

    // 4. Crash window: crash after provider accepts before DB receipt leaves
    //    CLAIMED + reconciliationRequired=true; second run refuses to resend!
    const crashEvent = await slave.notificationOutboxEvent.create({
      data: {
        id: 'evt-admit-crash',
        noticeId: admitNotice.id,
        eventType: 'ADMIT_CARD_PUBLISHED',
        dedupeKey: `ADMIT_CARD_PUBLISHED:${admitNotice.id}:crash`,
        status: 'COMPLETED',
        fanoutCompletedAt: new Date(),
      },
    });
    const crashDelivery = await slave.notificationDelivery.create({
      data: {
        id: 'deliv-crash-1',
        eventId: crashEvent.id,
        userId: pilotUser.id,
        channel: 'EMAIL',
        status: 'QUEUED',
      },
    });

    await assert.rejects(
      sendPilotDeliveryOnce({
        deliveryId: crashDelivery.id,
        slave,
        env: neonUnreachableEnv,
        fetchFn: async () =>
          new Response(JSON.stringify({ id: 're_accepted_before_crash' }), {
            status: 200,
          }),
        onAfterProviderAcceptBeforeDb: () => {
          throw new Error('simulated crash before recording receipt');
        },
      }),
    );

    const crashedRow = await slave.notificationDelivery.findUniqueOrThrow({
      where: { id: crashDelivery.id },
    });
    assert.equal(crashedRow.status, 'CLAIMED');
    assert.equal(crashedRow.provider, 'resend');
    assert.equal(crashedRow.reconciliationRequired, true);

    const secondRunAfterCrash = await sendPilotDeliveryOnce({
      deliveryId: crashDelivery.id,
      slave,
      env: neonUnreachableEnv,
      fetchFn: async () => {
        throw new Error('Must not resend when reconciliation is required');
      },
    });
    assert.equal(secondRunAfterCrash.status, 'already_processed');

    // 5. JOB_PUBLISHED pilot delivery sends shared HTML + text through Resend.
    const src = await slave.source.create({
      data: {
        id: 'src-job-pilot',
        name: 'RSSB',
        url: 'https://rssb.rajasthan.gov.in/je-2026',
      },
    });
    const jobPost = await slave.post.create({
      data: {
        id: 'post-job-pilot',
        sourceId: src.id,
        slug: 'rajasthan-junior-engineer-2026',
        postName: 'Rajasthan Junior Engineer 2026',
        organization: 'RSSB',
        applicationLastDate: new Date('2026-12-20T18:29:00.000Z'),
        publishedAt: new Date(),
      },
    });
    const jobEvent = await slave.notificationOutboxEvent.create({
      data: {
        id: 'evt-job-pilot',
        postId: jobPost.id,
        eventType: 'JOB_PUBLISHED',
        dedupeKey: `JOB_PUBLISHED:${jobPost.id}`,
        status: 'COMPLETED',
        fanoutCompletedAt: new Date(),
      },
    });
    const jobDelivery = await slave.notificationDelivery.create({
      data: {
        id: 'deliv-job-pilot-1',
        eventId: jobEvent.id,
        userId: pilotUser.id,
        channel: 'EMAIL',
        status: 'QUEUED',
      },
    });

    let sentPayload: Record<string, unknown> = {};
    const jobRes = await sendPilotDeliveryOnce({
      deliveryId: jobDelivery.id,
      slave,
      env: neonUnreachableEnv,
      fetchFn: async (_input, init) => {
        sentPayload = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        return new Response(JSON.stringify({ id: 're_job_html_1' }), {
          status: 200,
        });
      },
    });
    assert.equal(jobRes.status, 'sent');
    assert.equal(
      sentPayload.subject,
      'New job: Rajasthan Junior Engineer 2026',
    );
    assert.match(String(sentPayload.html ?? ''), /View job details/);
    assert.match(
      String(sentPayload.html ?? ''),
      /Preview sent to your Hodivo pilot inbox\./,
    );
    assert.match(
      String(sentPayload.html ?? ''),
      /https:\/\/hodivo\.app\/jobs\/rajasthan-junior-engineer-2026/,
    );
    assert.match(String(sentPayload.text ?? ''), /20 Dec 2026 \(IST\)/);
  },
);
