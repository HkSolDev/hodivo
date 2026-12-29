import { prismaRead } from '../db.js';
import type { Prisma } from '../../generated/prisma/index.js';
import { listJobPresentation } from './public-job-presentation.js';

export const publicPaperSummaryFields = {
  id: true,
  examKey: true,
  slug: true,
  examName: true,
  title: true,
  year: true,
  stageOrPaper: true,
  language: true,
  questionCount: true,
  durationMinutes: true,
  maxMarks: true,
  questionPaperR2Url: true,
  questionPaperOfficialUrl: true,
  questionPaperSizeBytes: true,
  answerKeyR2Url: true,
  answerKeyOfficialUrl: true,
  answerKeySizeBytes: true,
  answerKeyStatus: true,
  updatedAt: true,
} satisfies Prisma.ExamPaperSelect;

export const publicPaperDetailFields = {
  ...publicPaperSummaryFields,
  jobId: true,
  seoTitle: true,
  questionPaperReaderUrl: true,
  answerKeyReaderUrl: true,
  previewQuestions: true,
  createdAt: true,
} satisfies Prisma.ExamPaperSelect;

export type PublicPaperSummary = Prisma.ExamPaperGetPayload<{
  select: typeof publicPaperSummaryFields;
}>;

export type PublicPaperDetail = Prisma.ExamPaperGetPayload<{
  select: typeof publicPaperDetailFields;
}>;

export interface PublicPaperHubSummary {
  examKey: string;
  examName: string;
  paperCount: number;
  latestYear: number;
}

const linkedPostFields = {
  id: true,
  reviewedDetails: true,
  slug: true,
  examKey: true,
  postName: true,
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

export async function listPublicPapersForExamKey(
  examKey: string | null | undefined,
  database: typeof prismaRead = prismaRead,
): Promise<PublicPaperSummary[]> {
  if (!examKey) return [];
  return database.examPaper.findMany({
    where: { examKey, isPublished: true },
    orderBy: [{ year: 'desc' }, { title: 'asc' }],
    take: 20,
    select: publicPaperSummaryFields,
  });
}

export async function listPublicPaperHubs(
  database: typeof prismaRead = prismaRead,
): Promise<{ hubs: PublicPaperHubSummary[] }> {
  const rows = await database.examPaper.findMany({
    where: { isPublished: true },
    orderBy: [{ year: 'desc' }, { updatedAt: 'desc' }],
    select: {
      examKey: true,
      examName: true,
      year: true,
    },
  });

  const byKey = new Map<string, PublicPaperHubSummary>();
  for (const row of rows) {
    const existing = byKey.get(row.examKey);
    if (!existing) {
      byKey.set(row.examKey, {
        examKey: row.examKey,
        examName: row.examName,
        paperCount: 1,
        latestYear: row.year,
      });
    } else {
      existing.paperCount += 1;
      if (row.year > existing.latestYear) {
        existing.latestYear = row.year;
        existing.examName = row.examName;
      }
    }
  }

  const hubs = [...byKey.values()].sort(
    (a, b) =>
      b.latestYear - a.latestYear ||
      b.paperCount - a.paperCount ||
      a.examName.localeCompare(b.examName),
  );
  return { hubs };
}

export async function getPublicPaperHub(
  examKey: string,
  database: typeof prismaRead = prismaRead,
) {
  const [papers, posts] = await Promise.all([
    database.examPaper.findMany({
      where: { examKey, isPublished: true },
      orderBy: [{ year: 'desc' }, { title: 'asc' }],
      select: publicPaperSummaryFields,
    }),
    database.post.findMany({
      where: { examKey },
      orderBy: [
        { publishedAt: { sort: 'desc', nulls: 'last' } },
        { id: 'asc' },
      ],
      take: 12,
      select: linkedPostFields,
    }),
  ]);

  if (papers.length === 0 && posts.length === 0) return null;

  return {
    examKey,
    examName: papers[0]?.examName ?? null,
    paperCount: papers.length,
    latestYear: papers[0]?.year ?? null,
    papers,
    jobs: posts.map((post) => listJobPresentation(post)),
  };
}

export async function getPublicPaperDetail(
  examKey: string,
  slug: string,
  database: typeof prismaRead = prismaRead,
) {
  const record = await database.examPaper.findFirst({
    where: { examKey, slug, isPublished: true },
    select: { ...publicPaperDetailFields, job: { select: linkedPostFields } },
  });
  if (!record) return null;
  const { job, ...paper } = record;

  const posts = await database.post.findMany({
    where: { examKey, ...(job ? { id: { not: job.id } } : {}) },
    orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
    take: job ? 7 : 8,
    select: linkedPostFields,
  });

  return {
    paper,
    jobs: (job ? [job, ...posts] : posts).map((post) =>
      listJobPresentation(post),
    ),
  };
}
