// The job page: the job, its other cities, related jobs and the way to prepare.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { cardSelect, toCard } from './job-card.js';
import { shownStages } from './role-path.js';
import { roleSlug } from './role-slug.js';
import { isPastVisibility } from './visibility.js';
import { visibleWhere } from './visible-where.js';

const RELATED = 4;

// 'gone' lets the page answer 410, which tells search engines to drop it.
export async function readJob(
  db: PrismaClient,
  slug: string,
  now = new Date(),
) {
  const job = await db.corporateJob.findUnique({
    where: { slug },
    include: {
      company: true,
      role: {
        include: {
          stages: {
            where: shownStages,
            orderBy: { position: 'asc' },
            select: { title: true },
          },
        },
      },
    },
  });
  if (!job) return 'missing';
  if (
    job.status !== 'LIVE' ||
    job.company.removalRequestedAt ||
    job.publishedAt > now ||
    isPastVisibility(job, now)
  ) {
    return 'gone';
  }

  const visible = visibleWhere(now);
  const sameCard = { companyId: job.companyId, title: job.title };
  const related = (where: object) =>
    db.corporateJob.findMany({
      where: { AND: [visible, where, { NOT: sameCard }] },
      select: cardSelect,
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: RELATED,
    });
  const [otherPlaces, similar, fromCompany] = await Promise.all([
    db.corporateJob.findMany({
      where: { AND: [visible, sameCard, { id: { not: job.id } }] },
      select: { slug: true, city: true, countryCode: true },
    }),
    related({ field: job.field, companyId: { not: job.companyId } }),
    related({ companyId: job.companyId }),
  ]);

  // Named one by one, so a column added later is not published by accident.
  return {
    job: toCard({
      id: job.id,
      slug: job.slug,
      title: job.title,
      employerTitle: job.employerTitle,
      seoTitle: job.seoTitle,
      seoDescription: job.seoDescription,
      field: job.field,
      summary: job.summary,
      applyUrl: job.applyUrl,
      sourceUrl: job.sourceUrl,
      countryCode: job.countryCode,
      region: job.region,
      city: job.city,
      employmentType: job.employmentType,
      workMode: job.workMode,
      remoteScope: job.remoteScope,
      remoteRegions: job.remoteRegions,
      eligibilityQuote: job.eligibilityQuote,
      visaSponsorship: job.visaSponsorship,
      experienceMinYears: job.experienceMinYears,
      experienceMaxYears: job.experienceMaxYears,
      education: job.education,
      mustHaveSkills: job.mustHaveSkills,
      goodToHaveSkills: job.goodToHaveSkills,
      languages: job.languages,
      licences: job.licences,
      benefits: job.benefits,
      workingHours: job.workingHours,
      officeDaysPerWeek: job.officeDaysPerWeek,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      salaryCurrency: job.salaryCurrency,
      salaryPeriod: job.salaryPeriod,
      commission: job.commission,
      postedDate: job.postedDate,
      closingDate: job.closingDate,
      publishedAt: job.publishedAt,
      lastCheckedAt: job.lastCheckedAt,
      indexable: job.indexable,
      company: {
        name: job.company.name,
        slug: job.company.slug,
        website: job.company.website,
        logoPath: job.company.logoPath,
      },
    }),
    otherPlaces,
    similar: similar.map(toCard),
    fromCompany: fromCompany.map(toCard),
    prepare: {
      role: job.role.name,
      slug: roleSlug(job.role),
      stages: job.role.stages.map((stage) => stage.title),
    },
  };
}
