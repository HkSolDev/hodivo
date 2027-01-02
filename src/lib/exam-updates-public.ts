import type {
  Prisma,
  RecruitmentUpdateKind,
} from '../../generated/prisma/index.js';
import { prismaRead } from '../db.js';
import { examUpdateRedirects } from './exam-update-redirects.js';

export const EXAM_UPDATE_KIND_FILTERS: Record<string, RecruitmentUpdateKind[]> =
  {
    RESULT: ['RESULT'],
    RESULTS: ['RESULT'],
    ADMIT_CARD: ['ADMIT_CARD'],
    ADMIT_CARDS: ['ADMIT_CARD', 'CITY_DETAILS'],
    CITY_DETAILS: ['CITY_DETAILS'],
    CITY: ['CITY_DETAILS'],
  };

const recruitmentFields = {
  id: true,
  identityKey: true,
  issuerKey: true,
  title: true,
  cycleLabel: true,
  advertisementNumber: true,
  officialNotificationUrl: true,
} satisfies Prisma.RecruitmentSelect;

export const publicExamUpdateSummaryFields = {
  id: true,
  slug: true,
  kind: true,
  scope: true,
  stage: true,
  title: true,
  seoTitle: true,
  summary: true,
  officialNoticeUrl: true,
  officialPublishedAt: true,
  verifiedAt: true,
  status: true,
  publishedAt: true,
  recruitment: { select: recruitmentFields },
} satisfies Prisma.RecruitmentUpdateSelect;

export const publicExamUpdateDetailFields = {
  ...publicExamUpdateSummaryFields,
  recruitmentId: true,
  supersedesUpdateId: true,
  details: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RecruitmentUpdateSelect;

const relatedJobFields = {
  id: true,
  slug: true,
  postName: true,
  organization: true,
  publishedAt: true,
  reviewedDetails: true,
} satisfies Prisma.PostSelect;

export type PublicExamUpdateSummary = Prisma.RecruitmentUpdateGetPayload<{
  select: typeof publicExamUpdateSummaryFields;
}>;

export interface ListPublicExamUpdatesOptions {
  q?: string;
  kinds?: RecruitmentUpdateKind[];
  limit?: number;
  cursor?: string;
  page?: number;
  includeArchived?: boolean;
}

export interface ExamUpdatesPagination {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_PAGE = 10000;
const MAX_RELATED_JOBS = 50;
const listedUpdates = {
  status: 'PUBLISHED',
  slug: { notIn: Object.keys(examUpdateRedirects) },
} as const;

function currentPublicUpdates(): Prisma.RecruitmentUpdateWhereInput {
  const cutoff = new Date(Date.now() - 30 * 86_400_000);
  return {
    ...listedUpdates,
    AND: {
      OR: [
        { officialPublishedAt: { gt: cutoff } },
        { officialPublishedAt: null, publishedAt: { gt: cutoff } },
      ],
    },
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function boundedLimit(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(raw)));
}

function boundedPage(raw: number | undefined): number | undefined {
  if (raw === undefined || !Number.isFinite(raw)) return undefined;
  return Math.max(1, Math.min(MAX_PAGE, Math.trunc(raw)));
}

function publishedWhere(
  options: ListPublicExamUpdatesOptions,
): Prisma.RecruitmentUpdateWhereInput {
  const where: Prisma.RecruitmentUpdateWhereInput = options.includeArchived
    ? { ...listedUpdates }
    : currentPublicUpdates();
  if (options.kinds && options.kinds.length > 0) {
    where.kind = { in: options.kinds };
  }
  const query = options.q?.trim();
  if (query) {
    const keyword = escapeLike(query);
    where.OR = [
      { title: { contains: keyword, mode: 'insensitive' } },
      { summary: { contains: keyword, mode: 'insensitive' } },
      {
        recruitment: {
          is: {
            OR: [
              { title: { contains: keyword, mode: 'insensitive' } },
              { cycleLabel: { contains: keyword, mode: 'insensitive' } },
              {
                advertisementNumber: {
                  contains: keyword,
                  mode: 'insensitive',
                },
              },
            ],
          },
        },
      },
    ];
  }
  return where;
}

function mapExamUpdateItems(
  items: Array<PublicExamUpdateSummary & { details: unknown }>,
): Array<PublicExamUpdateSummary & { nextStage?: string }> {
  return items.map(({ details, ...item }) => {
    const nextStage =
      item.kind === 'RESULT' &&
      details &&
      typeof details === 'object' &&
      !Array.isArray(details) &&
      typeof (details as { nextStage?: unknown }).nextStage === 'string'
        ? (details as { nextStage: string }).nextStage.trim().slice(0, 120)
        : '';
    return nextStage ? { ...item, nextStage } : item;
  });
}

export async function listPublicExamUpdates(
  options: ListPublicExamUpdatesOptions = {},
  database: typeof prismaRead = prismaRead,
): Promise<{
  items: Array<PublicExamUpdateSummary & { nextStage?: string }>;
  nextCursor: string | null;
  pagination?: ExamUpdatesPagination;
}> {
  const limit = boundedLimit(options.limit);
  const page = boundedPage(options.page);
  const where = publishedWhere(options);
  const orderBy = [
    { publishedAt: { sort: 'desc' as const, nulls: 'last' as const } },
    { id: 'asc' as const },
  ];
  const select = { ...publicExamUpdateSummaryFields, details: true };

  if (page !== undefined) {
    const [items, totalItems] = await Promise.all([
      database.recruitmentUpdate.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit + 1,
        select,
      }),
      database.recruitmentUpdate.count({ where }),
    ]);
    return {
      items: mapExamUpdateItems(items.slice(0, limit)),
      nextCursor: items.length > limit ? items[limit - 1].id : null,
      pagination: {
        page,
        pageSize: limit,
        totalItems,
        totalPages: Math.ceil(totalItems / limit),
      },
    };
  }

  const items = await database.recruitmentUpdate.findMany({
    where,
    orderBy,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    take: limit + 1,
    select,
  });
  return {
    items: mapExamUpdateItems(items.slice(0, limit)),
    nextCursor: items.length > limit ? items[limit - 1].id : null,
  };
}

async function listRelatedJobs(
  update: {
    id: string;
    scope: string;
    recruitmentId: string;
  },
  database: typeof prismaRead,
) {
  if (update.scope === 'RECRUITMENT_WIDE') {
    return database.post.findMany({
      where: {
        recruitmentId: update.recruitmentId,
        slug: { not: null },
      },
      orderBy: [
        { publishedAt: { sort: 'desc', nulls: 'last' } },
        { id: 'asc' },
      ],
      take: MAX_RELATED_JOBS,
      select: relatedJobFields,
    });
  }

  const links = await database.recruitmentUpdatePost.findMany({
    where: {
      updateId: update.id,
      post: {
        is: {
          slug: { not: null },
          recruitmentId: update.recruitmentId,
        },
      },
    },
    orderBy: { postId: 'asc' },
    take: MAX_RELATED_JOBS,
    select: { post: { select: relatedJobFields } },
  });
  return links.map(({ post: { reviewedDetails, ...post } }) => {
    const title = (reviewedDetails as { display_title?: unknown } | null)
      ?.display_title;
    return typeof title === 'string' && title.trim()
      ? { ...post, reviewedDetails: { display_title: title.trim() } }
      : post;
  });
}

async function listRelatedUpdates(
  update: { id: string; scope: string; recruitmentId: string },
  relatedJobIds: string[],
  database: typeof prismaRead,
) {
  if (update.scope === 'LIMITED_OR_UNRESOLVED') return [];

  const scopeFilter =
    update.scope === 'POST_SCOPED'
      ? relatedJobIds.length > 0
        ? {
            OR: [
              { scope: 'RECRUITMENT_WIDE' as const },
              { posts: { some: { postId: { in: relatedJobIds } } } },
            ],
          }
        : null
      : { scope: 'RECRUITMENT_WIDE' as const };

  if (!scopeFilter) return [];

  const baseWhere = {
    recruitmentId: update.recruitmentId,
    ...listedUpdates,
    id: { not: update.id },
    ...scopeFilter,
  };
  const select = {
    ...publicExamUpdateSummaryFields,
    supersedesUpdateId: true,
  };
  const orderBy = [
    { officialPublishedAt: { sort: 'desc' as const, nulls: 'last' as const } },
    { publishedAt: { sort: 'desc' as const, nulls: 'last' as const } },
    { id: 'asc' as const },
  ];

  const [directCorrection, recent] = await Promise.all([
    database.recruitmentUpdate.findFirst({
      where: { ...baseWhere, supersedesUpdateId: update.id },
      orderBy,
      select,
    }),
    database.recruitmentUpdate.findMany({
      where: baseWhere,
      orderBy,
      take: 5,
      select,
    }),
  ]);

  if (!directCorrection) return recent;
  return [
    directCorrection,
    ...recent.filter((item) => item.id !== directCorrection.id),
  ];
}

export async function getPublicExamUpdateDetail(
  slug: string,
  database: typeof prismaRead = prismaRead,
) {
  const update = await database.recruitmentUpdate.findFirst({
    where: { slug, status: 'PUBLISHED' },
    select: publicExamUpdateDetailFields,
  });
  if (!update) return null;
  const relatedJobs = await listRelatedJobs(update, database);
  const relatedUpdates = await listRelatedUpdates(
    update,
    relatedJobs.map((job) => job.id),
    database,
  );
  return { ...update, relatedJobs, relatedUpdates };
}

export async function listPublicExamUpdatesForJob(
  jobSlug: string,
  database: typeof prismaRead = prismaRead,
): Promise<{ items: PublicExamUpdateSummary[] }> {
  const post = await database.post.findUnique({
    where: { slug: jobSlug },
    select: { id: true, recruitmentId: true },
  });
  if (!post?.recruitmentId) return { items: [] };

  const items = await database.recruitmentUpdate.findMany({
    where: {
      recruitmentId: post.recruitmentId,
      ...listedUpdates,
      OR: [
        { scope: 'RECRUITMENT_WIDE' },
        { posts: { some: { postId: post.id } } },
      ],
    },
    orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
    take: MAX_LIMIT,
    select: publicExamUpdateSummaryFields,
  });
  return { items };
}
