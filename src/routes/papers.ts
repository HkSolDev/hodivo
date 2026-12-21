import type { FastifyInstance } from 'fastify';
import {
  getPublicPaperDetail,
  getPublicPaperHub,
  listPublicPaperHubs,
} from '../lib/public-papers.js';
import {
  loadStoredAffiliateOffers,
  matchesAffiliateTier,
  resolveAffiliateRecommendation,
} from '../lib/affiliate-recommendations.js';
import type { prismaRead } from '../db.js';
import type { createPublicPapersCache } from '../lib/public-papers-cache.js';

const SLUG_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isValidPaperSegment(value: string): boolean {
  return value.length > 0 && value.length <= 128 && SLUG_SEGMENT_RE.test(value);
}

export function registerPublicPapersRoutes(
  app: FastifyInstance,
  database?: typeof prismaRead,
  cache?: Pick<
    ReturnType<typeof createPublicPapersCache>,
    'readHubs' | 'readHub' | 'readDetail'
  >,
) {
  const readHubs = cache?.readHubs ?? listPublicPaperHubs;
  const readHub = cache?.readHub ?? getPublicPaperHub;
  const readDetail = cache?.readDetail ?? getPublicPaperDetail;

  app.all('/api/papers', {
    onRequest: async (request, reply) => {
      if (request.method !== 'GET') {
        return reply
          .header('Allow', 'GET')
          .code(405)
          .send({ error: 'Method Not Allowed' });
      }
    },
    handler: async (_request, reply) => {
      try {
        const result = await readHubs(database);
        return reply.code(200).send(result);
      } catch {
        return reply.code(503).send({
          error: 'Previous year papers are temporarily unavailable.',
        });
      }
    },
  });

  app.all<{ Params: { examKey: string } }>('/api/papers/:examKey', {
    onRequest: async (request, reply) => {
      if (request.method !== 'GET') {
        return reply
          .header('Allow', 'GET')
          .code(405)
          .send({ error: 'Method Not Allowed' });
      }
    },
    handler: async (request, reply) => {
      const { examKey } = request.params;
      if (!isValidPaperSegment(examKey)) {
        return reply.code(400).send({ error: 'Invalid exam key.' });
      }
      try {
        const result = await readHub(examKey, database);
        if (!result) return reply.code(404).send({ error: 'Not Found' });
        return reply.code(200).send(result);
      } catch {
        return reply.code(503).send({
          error: 'Previous year papers are temporarily unavailable.',
        });
      }
    },
  });

  app.all<{ Params: { examKey: string; slug: string } }>(
    '/api/papers/:examKey/:slug',
    {
      onRequest: async (request, reply) => {
        if (request.method !== 'GET') {
          return reply
            .header('Allow', 'GET')
            .code(405)
            .send({ error: 'Method Not Allowed' });
        }
      },
      handler: async (request, reply) => {
        const { examKey, slug } = request.params;
        if (!isValidPaperSegment(examKey) || !isValidPaperSegment(slug)) {
          return reply.code(400).send({ error: 'Invalid paper identifier.' });
        }
        try {
          const result = await readDetail(examKey, slug, database);
          if (!result) {
            return reply.code(404).send({ error: 'Not Found' });
          }
          const paperContext = {
            examKey: result.paper.examKey,
            examName: result.paper.examName,
            paperSlug: result.paper.slug,
            title: result.paper.title,
            stageOrPaper: result.paper.stageOrPaper,
          };
          const catalog = loadStoredAffiliateOffers();
          const paperRecommendation = resolveAffiliateRecommendation(
            paperContext,
            catalog,
          );
          // Exam-wide related jobs are for navigation. Only the explicit link can supply offers.
          const linkedJob = result.jobs.find(
            ({ id }) => id === result.paper.jobId,
          );
          const jobRecommendation = linkedJob
            ? resolveAffiliateRecommendation(
                {
                  examKey: linkedJob.examKey,
                  postName: linkedJob.postName,
                  title: linkedJob.postName,
                  organization: linkedJob.organization ?? linkedJob.source.name,
                },
                catalog,
              )
            : null;
          let recommendation = paperRecommendation;
          // A null paper recommendation can represent an explicit catalogue suppression.
          if (
            paperRecommendation &&
            jobRecommendation &&
            !jobRecommendation.primary.isSearchFallback
          ) {
            const jobOfferIds = new Set(
              [
                jobRecommendation.primary,
                ...(jobRecommendation.secondaryOffers ?? []),
              ].map((offer) => offer.id),
            );
            const matching = resolveAffiliateRecommendation(
              {
                ...paperContext,
                examKey: linkedJob?.examKey ?? paperContext.examKey,
              },
              {
                ...catalog,
                // The saved paper stage takes precedence over stage words in the title or slug.
                offers: catalog.offers.filter(
                  (offer) =>
                    jobOfferIds.has(offer.id) &&
                    (!paperContext.stageOrPaper?.trim() ||
                      !offer.tier ||
                      matchesAffiliateTier(
                        offer.tier,
                        paperContext.stageOrPaper,
                      )),
                ),
              },
            );
            if (matching && !matching.primary.isSearchFallback) {
              if (recommendation && !recommendation.primary.isSearchFallback) {
                const offers = [
                  ...(recommendation.secondaryOffers ?? []),
                  matching.primary,
                  ...(matching.secondaryOffers ?? []),
                ];
                const seen = new Set([recommendation.primary.url]);
                recommendation = {
                  ...recommendation,
                  secondaryOffers: offers.filter(({ url }) => {
                    if (seen.has(url)) return false;
                    seen.add(url);
                    return true;
                  }),
                };
              } else {
                recommendation = {
                  ...matching,
                  mode: 'CURATED',
                  contextualSearch: null,
                };
              }
            }
          }
          return reply.code(200).send({
            ...result,
            recommendation,
          });
        } catch {
          return reply.code(503).send({
            error: 'Previous year papers are temporarily unavailable.',
          });
        }
      },
    },
  );
}
