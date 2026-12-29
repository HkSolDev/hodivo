import {
  normalizeJobLocations,
  listJobPresentation,
  publicJobPresentation,
} from './public-job-presentation.js';
import { listPublicPapersForExamKey } from './public-papers.js';
import { effectiveJobTrendingScore } from './job-trending-score.js';
import { prismaRead } from '../db.js';
import type { Prisma } from '../../generated/prisma/index.js';
import type { JobFilters } from '../../frontend/public-job-filters.js';
import {
  activeApplicationWhere,
  closedApplicationWhere,
} from './application-deadline.js';
import { studyBooksSelect, toStudyBooks } from './public-study-books.js';

// Shared by the JSON API and HTML catalogue; never select user/profile data.
export const publicFields = {
  id: true,
  slug: true,
  postName: true,
  departmentLogoPath: true,
  organization: true,
  postGroup: true,
  payLevel: true,
  vacancies: true,
  applicationLastDate: true,
  officialPostedDate: true,
  ageAsOnDate: true,
  minAge: true,
  maxAge: true,
  educationRequired: true,
  minEducationLevel: true,
  minMarksPercent: true,
  // Lists cut this down to display_title: see listJobPresentation.
  reviewedDetails: true,
  source: {
    select: {
      name: true,
      url: true,
      notificationPdfUrl: true,
      officialSiteUrl: true,
      applyUrl: true,
      fetchedAt: true,
    },
  },
} satisfies Prisma.PostSelect;

export type PublicJob = Omit<
  Prisma.PostGetPayload<{ select: typeof publicFields }>,
  'reviewedDetails'
> & { reviewedDetails?: { display_title: string } };

export function listPublicJobs(
  page: number,
  pageSize: number,
  filters?: JobFilters,
  database: typeof prismaRead = prismaRead,
  now = new Date(),
  trendingScores?: ReadonlyMap<string, number>,
) {
  const useRankedFeed =
    filters?.sort === 'newest' || filters?.sort === 'popular';
  const status =
    filters?.sort === 'popular' ? 'open' : (filters?.status ?? 'open');
  const conditions: Prisma.PostWhereInput[] =
    status === 'all'
      ? []
      : [
          status === 'closed'
            ? closedApplicationWhere(now)
            : activeApplicationWhere(now),
        ];
  if (filters?.q) {
    const keyword = filters.q.replace(/[\\%_]/g, '\\$&');
    conditions.push({
      OR: [
        { postName: { contains: keyword, mode: 'insensitive' } },
        { educationRequired: { contains: keyword, mode: 'insensitive' } },
        { organization: { contains: keyword, mode: 'insensitive' } },
        {
          reviewedDetails: {
            path: ['locations'],
            array_contains: [filters.q],
          },
        },
      ],
    });
  }
  if (filters?.state) {
    const stateKeyword = filters.state.replace(/[\\%_]/g, '\\$&');
    conditions.push({
      OR: [
        { postName: { contains: stateKeyword, mode: 'insensitive' } },
        { organization: { contains: stateKeyword, mode: 'insensitive' } },
        {
          reviewedDetails: {
            path: ['locations'],
            array_contains: [filters.state],
          },
        },
      ],
    });
  }
  if (filters?.qualification) {
    conditions.push({
      OR: [
        { minEducationLevel: filters.qualification },
        {
          eligibilityRules: {
            path: ['education_options'],
            array_contains: [{ minimum_level: filters.qualification }],
          },
        },
      ],
    });
  }
  const where: Prisma.PostWhereInput = { AND: conditions };
  // Sorting applies to the entire matching set before pagination.
  // Unknown values (missing deadline / unknown first publication) sort last.
  const orderBy: Prisma.PostOrderByWithRelationInput[] = filters
    ? filters.sort === 'newest' || filters.sort === 'popular'
      ? [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }]
      : [
          {
            applicationLastDate: {
              sort: filters.sort === 'soonest' ? 'asc' : 'desc',
              nulls: 'last',
            },
          },
          { id: 'asc' },
        ]
    : [{ postName: 'asc' }, { id: 'asc' }];
  // Count and rows share a snapshot while the extraction pipeline updates jobs.
  return database.$transaction(
    async (db) => {
      const totalItems = await db.post.count({ where });
      const skip = (page - 1) * pageSize;
      const select = {
        ...publicFields,
        examKey: true,
        reviewedAt: true,
        publishedAt: true,
      } as const;
      const posts = await (async () => {
        if (!useRankedFeed || !trendingScores?.size) {
          return db.post.findMany({
            skip,
            take: pageSize,
            where,
            orderBy,
            select,
          });
        }
        const candidates = await db.post.findMany({
          where,
          orderBy,
          select: { id: true, publishedAt: true },
        });
        const nowMs = now.getTime();
        // Stable sort keeps publication time and ID as tie-breakers.
        candidates.sort(
          (a, b) =>
            effectiveJobTrendingScore(
              b.id,
              b.publishedAt,
              trendingScores,
              nowMs,
            ) -
            effectiveJobTrendingScore(
              a.id,
              a.publishedAt,
              trendingScores,
              nowMs,
            ),
        );
        const rankedIds = candidates
          .slice(skip, skip + pageSize)
          .map(({ id }) => id);
        const ranked = rankedIds.length
          ? await db.post.findMany({ where: { id: { in: rankedIds } }, select })
          : [];
        const byId = new Map(ranked.map((job) => [job.id, job]));
        return rankedIds.flatMap((id) => {
          const job = byId.get(id);
          return job ? [job] : [];
        });
      })();
      const data = posts.map((post, index) => {
        const reviewed = post.reviewedDetails as Record<string, unknown> | null;
        const appointmentType =
          typeof reviewed?.employment_type === 'string' &&
          reviewed.employment_type.trim()
            ? reviewed.employment_type.trim()
            : null;
        const locations = normalizeJobLocations(reviewed?.locations);
        const { reviewedAt, publishedAt, ...item } = listJobPresentation(post);
        return {
          ...item,
          // Sitemap lastmod: last content review, else first publication.
          lastUpdatedAt: (reviewedAt ?? publishedAt)?.toISOString() ?? null,
          appointmentType,
          locations,
          ...(filters?.sort === 'popular'
            ? { popularityRank: skip + index + 1 }
            : {}),
        };
      });
      return {
        data,
        pagination: {
          page,
          pageSize,
          totalItems,
          totalPages: Math.ceil(totalItems / pageSize),
        },
      };
    },
    { isolationLevel: 'RepeatableRead', maxWait: 10_000, timeout: 15_000 },
  );
}

export async function getPublicJob(
  idOrSlug: string,
  database: typeof prismaRead = prismaRead,
) {
  const select = {
    ...publicFields,
    seoTitle: true,
    examKey: true,
    reviewedDetails: true,
    eligibilityRules: true,
    categoryRelaxationApplies: true,
    categoryRelaxationRules: true,
    studyRecommendations: studyBooksSelect,
  } satisfies Prisma.PostSelect;
  const job =
    (await database.post.findUnique({ where: { id: idOrSlug }, select })) ??
    (await database.post.findUnique({ where: { slug: idOrSlug }, select }));
  if (!job) return null;
  const papers = job.examKey
    ? await listPublicPapersForExamKey(job.examKey, database)
    : [];
  const { studyRecommendations, ...fields } = job;
  const studyBooks = toStudyBooks(studyRecommendations);
  return { ...publicJobPresentation(fields), papers, studyBooks };
}
