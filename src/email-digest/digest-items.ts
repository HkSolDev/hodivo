import type { PrismaClient } from '../../generated/prisma/index.js';

export type DigestItem = {
  type: 'JOB' | 'EXAM_UPDATE' | 'PAPER' | 'MOCK_TEST';
  id: string;
  title: string;
  url: string;
  publishedAt: string | null;
  closingDate: string | null;
  /** Jobs this item belongs to, so a user's saved jobs can be listed first. */
  postIds: string[];
};

const DAY_MS = 86_400_000;
const MAX_PER_TYPE = 100;
const date = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

/** Everything published since `since`, plus older jobs that close within 3 days. */
export async function listDigestItems(
  database: PrismaClient,
  { since, now, siteUrl }: { since: Date; now: Date; siteUrl: string },
): Promise<DigestItem[]> {
  // Application dates are stored as UTC midnight, so "today" still counts as open.
  const today = new Date(now.toISOString().slice(0, 10));
  const closingSoon = new Date(today.getTime() + 3 * DAY_MS);

  const [jobs, updates, papers, mockTests] = await Promise.all([
    database.post.findMany({
      where: {
        publishedAt: { not: null },
        AND: [
          {
            OR: [
              { applicationLastDate: null },
              { applicationLastDate: { gte: today } },
            ],
          },
          {
            OR: [
              { publishedAt: { gte: since } },
              { applicationLastDate: { gte: today, lte: closingSoon } },
            ],
          },
        ],
      },
      orderBy: [{ applicationLastDate: 'asc' }, { id: 'asc' }],
      take: MAX_PER_TYPE,
      select: {
        id: true,
        slug: true,
        postName: true,
        organization: true,
        publishedAt: true,
        applicationLastDate: true,
      },
    }),
    database.recruitmentUpdate.findMany({
      where: { status: 'PUBLISHED', publishedAt: { gte: since } },
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: MAX_PER_TYPE,
      select: {
        id: true,
        slug: true,
        title: true,
        publishedAt: true,
        posts: { select: { postId: true } },
      },
    }),
    database.examPaper.findMany({
      where: { isPublished: true, createdAt: { gte: since } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: MAX_PER_TYPE,
      select: {
        id: true,
        examKey: true,
        slug: true,
        title: true,
        createdAt: true,
        jobId: true,
      },
    }),
    database.mockTestSet.findMany({
      where: { isCountOnly: false, createdAt: { gte: since } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: MAX_PER_TYPE,
      select: { id: true, examKey: true, title: true, createdAt: true },
    }),
  ]);

  return [
    ...jobs.map((job): DigestItem => ({
      type: 'JOB',
      id: job.id,
      title: job.organization
        ? `${job.postName}, ${job.organization}`
        : job.postName,
      url: `${siteUrl}/jobs/${job.slug ?? job.id}`,
      publishedAt: job.publishedAt?.toISOString() ?? null,
      closingDate: date(job.applicationLastDate),
      postIds: [job.id],
    })),
    ...updates.map((update): DigestItem => ({
      type: 'EXAM_UPDATE',
      id: update.id,
      title: update.title,
      url: `${siteUrl}/exam-updates/${update.slug}`,
      publishedAt: update.publishedAt?.toISOString() ?? null,
      closingDate: null,
      postIds: update.posts.map((link) => link.postId),
    })),
    ...papers.map((paper): DigestItem => ({
      type: 'PAPER',
      id: paper.id,
      title: paper.title,
      url: `${siteUrl}/papers/${paper.examKey}/${paper.slug}`,
      publishedAt: paper.createdAt.toISOString(),
      closingDate: null,
      postIds: paper.jobId ? [paper.jobId] : [],
    })),
    ...mockTests.map((test): DigestItem => ({
      type: 'MOCK_TEST',
      id: test.id,
      title: test.title,
      url: `${siteUrl}/mock-tests/${test.examKey}`,
      publishedAt: test.createdAt.toISOString(),
      closingDate: null,
      postIds: [],
    })),
  ];
}
