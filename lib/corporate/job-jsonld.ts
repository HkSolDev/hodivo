// Builds schema.org JobPosting and BreadcrumbList JSON-LD for active
// corporate job pages using only stored facts (omitting unknown fields).
import {
  DEFAULT_PRODUCTION_ORIGIN,
  trustedPublicOrigin,
} from '../../components/jobs/job-sharing';
import { DAY_MS, VISIBLE_DAYS } from '../../src/lib/corporate-jobs/visibility';
import { countryName } from './format';
import type { CorporateJobPage } from './types';

type Job = CorporateJobPage['job'];

const EMPLOYMENT_TYPES: Record<string, string> = {
  FULL_TIME: 'FULL_TIME',
  PART_TIME: 'PART_TIME',
  CONTRACT: 'CONTRACTOR',
  INTERNSHIP: 'INTERN',
};

const SALARY_UNITS: Record<string, 'HOUR' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'> =
  {
    HOUR: 'HOUR',
    HOURLY: 'HOUR',
    DAY: 'DAY',
    DAILY: 'DAY',
    WEEK: 'WEEK',
    WEEKLY: 'WEEK',
    MONTH: 'MONTH',
    MONTHLY: 'MONTH',
    YEAR: 'YEAR',
    YEARLY: 'YEAR',
    ANNUAL: 'YEAR',
  };

function isoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== raw
    ? null
    : raw;
}

function positiveAmount(value: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function buildBaseSalary(job: Job): Record<string, unknown> | null {
  const currency = job.salaryCurrency?.trim().toUpperCase();
  const min = positiveAmount(job.salaryMin);
  const max = positiveAmount(job.salaryMax);
  if (!currency || (min === null && max === null)) return null;

  const value: Record<string, unknown> = { '@type': 'QuantitativeValue' };
  if (min !== null && max !== null && min !== max) {
    value.minValue = Math.min(min, max);
    value.maxValue = Math.max(min, max);
  } else {
    value.value = min ?? max;
  }
  const unitText = job.salaryPeriod
    ? SALARY_UNITS[job.salaryPeriod.trim().toUpperCase()]
    : undefined;
  if (unitText) value.unitText = unitText;

  return { '@type': 'MonetaryAmount', currency, value };
}

function buildJobPosting(
  job: Job,
  url: string,
): Record<string, unknown> | null {
  const datePosted = isoDate(job.postedDate);
  const description = job.summary.trim() || job.seoDescription.trim();
  const companyName = job.company.name.trim();
  if (!datePosted || !description || !companyName) return null;

  const city = job.city?.trim();
  const country = job.countryCode?.trim().toUpperCase();
  const isRemote = job.workMode === 'REMOTE';
  if (!city && !country) return null;
  // Google needs to know who may apply; say nothing rather than guess it.
  if (isRemote && (job.remoteScope !== 'LIMITED' || !country)) return null;

  const posting: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description,
    hiringOrganization: { '@type': 'Organization', name: companyName },
    datePosted,
    url,
    mainEntityOfPage: url,
  };

  // The page goes at the 14-day limit even when the employer closes later.
  const shownUntil = new Date(
    Date.parse(job.publishedAt) + VISIBLE_DAYS * DAY_MS,
  );
  const closes = isoDate(job.closingDate);
  posting.validThrough =
    closes && Date.parse(`${closes}T23:59:59Z`) < shownUntil.getTime()
      ? `${closes}T23:59:59Z`
      : shownUntil.toISOString();

  const employmentType = job.employmentType
    ? EMPLOYMENT_TYPES[job.employmentType.trim().toUpperCase()]
    : undefined;
  if (employmentType) posting.employmentType = employmentType;

  if (city || country) {
    const address: Record<string, string> = { '@type': 'PostalAddress' };
    if (city) address.addressLocality = city;
    if (country) address.addressCountry = country;
    posting.jobLocation = { '@type': 'Place', address };
  }

  if (isRemote) {
    posting.jobLocationType = 'TELECOMMUTE';
    posting.applicantLocationRequirements = {
      '@type': 'Country',
      name: countryName(country!),
    };
  }

  const baseSalary = buildBaseSalary(job);
  if (baseSalary) posting.baseSalary = baseSalary;

  return posting;
}

export function corporateJobJsonLd(
  job: Job,
  origin?: string,
): Array<Record<string, unknown>> {
  const baseOrigin =
    trustedPublicOrigin(origin, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const url = new URL(`/corporate/jobs/${job.slug}`, baseOrigin).href;

  const breadcrumb: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: new URL('/', baseOrigin).href,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Corporate jobs',
        item: new URL('/corporate/jobs', baseOrigin).href,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: job.title,
        item: url,
      },
    ],
  };

  const posting = buildJobPosting(job, url);
  return posting ? [posting, breadcrumb] : [breadcrumb];
}
