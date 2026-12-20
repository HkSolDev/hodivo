import type { FastifyInstance } from 'fastify';
import { confirmCampaignWebhook } from '../lib/ad-campaign-payment.js';
import {
  matchesRazorpaySignature,
  parseRazorpayWebhook,
  razorpayTestClient,
} from '../lib/razorpay-test.js';

export function registerRazorpayTestWebhook(
  app: FastifyInstance,
  secret: string,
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
      '/api/webhooks/razorpay-test',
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

        const gateway = razorpayTestClient();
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
