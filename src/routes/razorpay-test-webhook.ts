import type { FastifyInstance } from 'fastify';
import { confirmCampaignWebhook } from '../lib/ad-campaign-payment.js';
import {
  matchesRazorpaySignature,
  parseRazorpayWebhook,
  razorpayLiveWebhook,
  razorpayTestClient,
} from '../lib/razorpay-test.js';

export function registerRazorpayTestWebhook(
  app: FastifyInstance,
  secret: string,
) {
  registerRazorpayWebhook(
    app,
    '/api/webhooks/razorpay-test',
    secret,
    razorpayTestClient,
  );
}

export function registerRazorpayLiveWebhook(app: FastifyInstance) {
  const pilot = razorpayLiveWebhook();
  if (pilot) {
    registerRazorpayWebhook(
      app,
      '/api/webhooks/razorpay-live',
      pilot.webhookSecret,
      () => pilot.gateway,
    );
  }
}

function registerRazorpayWebhook(
  app: FastifyInstance,
  path: string,
  secret: string,
  getGateway: typeof razorpayTestClient,
) {
  app.register((scope, _options, ready) => {
    // Razorpay signs the original bytes, and other routes still need Fastify's JSON parser.
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_request, body, done) => done(null, body),
    );
    scope.post<{ Body: Buffer }>(
      path,
      { bodyLimit: 64 * 1024 },
      async (request, reply) => {
        if (
          !Buffer.isBuffer(request.body) ||
          !matchesRazorpaySignature(
            request.headers['x-razorpay-signature'],
            secret,
            request.body,
          )
        )
          return reply.code(400).send();

        let payload: unknown;
        try {
          payload = JSON.parse(request.body.toString('utf8'));
        } catch {
          return reply.code(400).send();
        }
        const webhook = parseRazorpayWebhook(payload);
        if (!webhook) return reply.code(400).send();
        if (!webhook.capture) return reply.code(204).send();

        const gateway = getGateway();
        if (!gateway) return reply.code(503).send();
        try {
          await confirmCampaignWebhook(
            webhook.capture.orderId,
            webhook.capture.paymentId,
            gateway,
          );
          return reply.code(204).send();
        } catch {
          return reply.code(503).send();
        }
      },
    );
    ready();
  });
}
