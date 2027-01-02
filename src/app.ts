import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { prisma, prismaRead } from './db.js';
import { registerTypingPracticeRoutes } from './routes/typing-practice.js';
import { registerTypingAttemptsRoutes } from './routes/typing-attempts.js';
import { registerTypingLeaderboardRoutes } from './routes/typing-leaderboard.js';
import { registerTypingExamRoutes } from './routes/typing-exams.js';
import { registerHealthRoute } from './routes/health.js';
import { createPublicJobsCache } from './lib/public-jobs-cache.js';
import { createPublicPapersCache } from './lib/public-papers-cache.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerPublicPapersRoutes } from './routes/papers.js';
import { registerGovernmentPrepRoutes } from './routes/government-prep.js';
import { registerMockTestRoutes } from './routes/mock-tests.js';
import { registerMockAiRoutes } from './routes/mock-ai.js';
import { geminiGenerate } from './lib/mock-ai/gemini.js';
import { createMockAiLimits } from './lib/mock-ai/limits.js';
import { handleMatch } from './routes/match.js';
import { handleExplain } from './routes/explain.js';
import { handleIngest } from './routes/ingest.js';
import { registerReviewDraftRoutes } from './routes/review-drafts.js';
import {
  registerSyncRetryRoutes,
  type SyncRetryRouteDeps,
} from './routes/sync-retry.js';
import {
  registerImportJobsRoutes,
  type ImportJobsRouteDeps,
} from './routes/import-jobs.js';
import {
  registerImportPapersRoutes,
  type ImportPapersRouteDeps,
} from './routes/import-papers.js';
import {
  registerImportMockTestsRoutes,
  type ImportMockTestsRouteDeps,
} from './routes/import-mock-tests.js';
import {
  registerExamUpdatesRoutes,
  type ExamUpdatesRouteDeps,
} from './routes/exam-updates.js';
import { registerAdminJobRoutes } from './routes/admin-jobs.js';
import { registerEmailDigestRoute } from './email-digest/digest-route.js';
import { registerImportStudyResourcesRoute } from './routes/import-study-resources.js';
import { registerGovernmentCourseRoutes } from './routes/admin-government-courses.js';
import { registerAdminMockExamRoutes } from './routes/admin-mock-exams.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerInterestsRoutes } from './routes/interests.js';
import { registerAppliedJobsRoutes } from './routes/applied-jobs.js';
import { registerAdCampaignRoutes } from './routes/ad-campaigns.js';
import { registerAdWalletRoutes } from './routes/ad-wallet.js';
import { isAdWalletEnabled } from './lib/ads/campaign-funds.js';
import { registerAdminAdCampaignRoutes } from './routes/admin-ad-campaigns.js';
import {
  registerAdDeliveryRoutes,
  registerDirectAdDeliveryRoutes,
} from './routes/ad-delivery.js';
import { registerAdDeliveryMediaRoutes } from './routes/ad-delivery-media.js';
import {
  isIsolatedAdDeliveryDatabase,
  placePilotAd,
  recordPilotAd,
} from './lib/ad-delivery-pilot.js';
import {
  placeDirectAd,
  recordDirectAdEvent,
} from './lib/ad-delivery-service.js';
import {
  registerRazorpayLiveWebhook,
  registerRazorpayTestWebhook,
} from './routes/razorpay-test-webhook.js';
import { registerAdDraftRoutes } from './routes/ad-drafts.js';
import { registerPrepProgressRoutes } from './routes/prep-progress.js';
import { registerSavedJobsRoutes } from './routes/saved-jobs.js';
import { createAuth, type AppAuth } from './auth/auth.js';
import { readAuthConfig } from './auth/config.js';
import { registerAuthRoutes } from './auth/routes.js';
import { requireSession } from './auth/require-session.js';
import { createAuthSecondaryStorage } from './auth/secondary-storage.js';
import { requireIngestToken } from './auth/require-ingest-token.js';
import { registerCorporateIngestRoute } from './routes/corporate-jobs-ingest.js';
import { registerCorporatePrepRoutes } from './routes/corporate-prep.js';
import { registerCorporatePublicRoutes } from './routes/corporate-public.js';
import { registerCorporateTrackingRoutes } from './routes/corporate-tracking.js';
import {
  logSecurityEvent,
  registerRequestLogging,
  safeLoggingOptions,
} from './lib/logging.js';

// Build without listening so tests and startup use the same configuration.
export function buildApp(
  auth?: AppAuth,
  env: NodeJS.ProcessEnv = process.env,
  database?: Parameters<typeof registerPublicRoutes>[1],
  typingDatabase?: Parameters<typeof registerTypingPracticeRoutes>[1],
  examCatalogue?: Parameters<typeof registerTypingExamRoutes>[1],
  adminDeps?: SyncRetryRouteDeps &
    ImportJobsRouteDeps &
    ImportPapersRouteDeps &
    ImportMockTestsRouteDeps &
    ExamUpdatesRouteDeps,
) {
  const app = Fastify({
    ...safeLoggingOptions,
    exposeHeadRoutes: false,
    routerOptions: { maxParamLength: 128 },
    trustProxy: false,
    bodyLimit: 1_048_576,
    requestTimeout: 30_000,
    ajv: { customOptions: { removeAdditional: false } },
  });
  registerRequestLogging(app);

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: 'Not Found' });
  });

  app.setErrorHandler((error, request, reply) => {
    const status =
      error instanceof Error && 'statusCode' in error ? error.statusCode : 500;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply
        .code(status)
        .send({ error: 'Please check your request and try again.' });
    }
    request.log.error(
      { event: 'request_failed', reason: 'internal_error' },
      'Request failed',
    );
    return reply
      .code(500)
      .send({ error: 'Something went wrong. Please try again.' });
  });

  registerHealthRoute(app);
  const publicJobsCache = env.JOBS_REDIS_URL
    ? createPublicJobsCache(env.JOBS_REDIS_URL)
    : undefined;
  if (publicJobsCache) {
    app.addHook('onClose', (_app, done) => {
      publicJobsCache.close();
      done();
    });
  }
  const publicPapersCache = env.JOBS_REDIS_URL
    ? createPublicPapersCache(env.JOBS_REDIS_URL)
    : undefined;
  if (publicPapersCache) {
    app.addHook('onClose', (_app, done) => {
      publicPapersCache.close();
      done();
    });
  }
  registerPublicRoutes(
    app,
    database,
    publicJobsCache?.readDetail,
    publicJobsCache?.readListing,
    publicJobsCache?.readVisitorCounts,
  );
  registerPublicPapersRoutes(app, database, publicPapersCache);
  registerGovernmentPrepRoutes(app, env, database);
  registerTypingPracticeRoutes(app, typingDatabase);
  registerTypingExamRoutes(app, examCatalogue);
  const config = auth ? null : readAuthConfig(env);
  const authStorage = config?.authRedisUrl
    ? createAuthSecondaryStorage(config.authRedisUrl)
    : undefined;
  if (authStorage) {
    app.addHook('onClose', (_app, done) => {
      authStorage.close();
      done();
    });
  }
  const appAuth =
    auth ?? (config ? createAuth(config, undefined, authStorage) : null);
  if (appAuth) registerAuthRoutes(app, appAuth, config?.localDummy);
  registerReviewDraftRoutes(app, appAuth, env);
  registerSyncRetryRoutes(app, env, adminDeps);
  registerImportJobsRoutes(app, env, adminDeps);
  registerAdminJobRoutes(app, env, adminDeps);
  registerImportPapersRoutes(app, env, adminDeps);
  registerImportMockTestsRoutes(app, env, adminDeps);
  registerExamUpdatesRoutes(app, env, database, adminDeps);
  registerImportStudyResourcesRoute(app, env, adminDeps?.database);
  registerGovernmentCourseRoutes(app, env, adminDeps?.database);
  registerAdminMockExamRoutes(app, env, adminDeps?.database);
  registerEmailDigestRoute(app, env, adminDeps?.database);
  registerProfileRoutes(app, appAuth);
  registerInterestsRoutes(app, appAuth);
  registerSavedJobsRoutes(app, appAuth);
  registerPrepProgressRoutes(app, appAuth);
  registerAdDraftRoutes(app, appAuth);
  registerAdCampaignRoutes(app, appAuth, env);
  if (isAdWalletEnabled(env)) registerAdWalletRoutes(app, appAuth);
  registerAdminAdCampaignRoutes(app, appAuth, env);
  registerAdDeliveryMediaRoutes(app, env);
  if (env.HODIVO_DIRECT_ADS_ENABLED === '1') {
    registerDirectAdDeliveryRoutes(app, {
      origin:
        typeof appAuth?.options.baseURL === 'string'
          ? appAuth.options.baseURL
          : env.SITE_URL,
      place: placeDirectAd,
      record: recordDirectAdEvent,
    });
  } else if (
    env.HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID &&
    isIsolatedAdDeliveryDatabase(process.env)
  ) {
    registerAdDeliveryRoutes(app, {
      nodeEnv: env.NODE_ENV,
      campaignId: env.HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID,
      origin: env.SITE_URL,
      place: placePilotAd,
      record: recordPilotAd,
    });
  } else {
    // Fast-path 204 when HODIVO_DIRECT_ADS_ENABLED and the legacy pilot are off,
    // so client HodivoDirectAd slots fall back cleanly without 404 console errors.
    app.post(
      '/api/ad-delivery/placements',
      { bodyLimit: 1024 },
      (_req, reply) =>
        reply.header('cache-control', 'no-store').code(204).send(),
    );
  }
  if (env.HODIVO_RAZORPAY_TEST_WEBHOOK_SECRET)
    registerRazorpayTestWebhook(app, env.HODIVO_RAZORPAY_TEST_WEBHOOK_SECRET);
  registerRazorpayLiveWebhook(app);
  registerAppliedJobsRoutes(app, appAuth);
  registerTypingAttemptsRoutes(app, appAuth);
  registerTypingLeaderboardRoutes(app, appAuth);
  registerMockTestRoutes(app, appAuth, undefined, database ?? prismaRead);
  const mockAiLimits = env.JOBS_REDIS_URL
    ? createMockAiLimits(env.JOBS_REDIS_URL, env)
    : null;
  if (mockAiLimits) {
    app.addHook('onClose', (_app, done) => {
      mockAiLimits.close();
      done();
    });
  }
  registerMockAiRoutes(app, {
    auth: appAuth,
    primary: database ?? prisma,
    replica: database ?? prismaRead,
    generate: geminiGenerate(env),
    limits: mockAiLimits,
  });
  const options = { schema: { body: { type: 'object' } } };
  const protectedOptions = {
    ...options,
    preHandler: appAuth
      ? requireSession(appAuth)
      : async (_request: FastifyRequest, reply: FastifyReply) =>
          reply.code(503).send({
            error:
              'Sign-in is temporarily unavailable. Please try again later.',
          }),
  };
  app.post<{ Body: Parameters<typeof handleMatch>[0]['body'] }>(
    '/api/match',
    {
      ...protectedOptions,
      onRequest: async (request, reply) => {
        // Check the configured origin before any session lookup or profile write.
        if (appAuth && request.headers.origin !== appAuth.options.baseURL) {
          logSecurityEvent(request, 'origin_rejected', 'origin_mismatch');
          return reply.code(403).header('cache-control', 'no-store').send({
            error:
              'This request could not be verified. Refresh Aptus and try again.',
          });
        }
      },
    },
    handleMatch,
  );
  app.post<{ Body: Parameters<typeof handleExplain>[0]['body'] }>(
    '/api/explain',
    protectedOptions,
    handleExplain,
  );
  app.post<{ Body: Parameters<typeof handleIngest>[0]['body'] }>(
    '/api/internal/ingest',
    { ...options, onRequest: requireIngestToken(env) },
    (request, reply) => handleIngest(request, reply, env),
  );
  registerCorporateIngestRoute(app, env);
  registerCorporatePrepRoutes(app, env);
  registerCorporatePublicRoutes(app);
  registerCorporateTrackingRoutes(app, appAuth);
  return app;
}
