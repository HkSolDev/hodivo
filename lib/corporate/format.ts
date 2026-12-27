// Wording shared by the list and detail pages. Missing facts stay missing:
// nothing here guesses pay, visa or experience.
import type { CorporateCard, CorporatePlace } from './types.js';

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (code: string) => regions.of(code) ?? code;

// "FULL_TIME" -> "Full time".
export const label = (value: string) =>
  value === 'ONSITE'
    ? 'On-site'
    : value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');

export function placeText(places: CorporatePlace[]): string {
  // An unknown place is left blank: it must not be read as "Remote".
  const names = places.flatMap(
    (place) =>
      place.city ?? (place.countryCode ? countryName(place.countryCode) : []),
  );
  return [...new Set(names)].join(' · ');
}

export function payText(job: CorporateCard): string | null {
  const { salaryMin, salaryMax, salaryCurrency, salaryPeriod } = job;
  if (!salaryCurrency || (salaryMin === null && salaryMax === null)) {
    return null;
  }
  const money = new Intl.NumberFormat(
    salaryCurrency === 'INR' ? 'en-IN' : 'en',
    {
      style: 'currency',
      currency: salaryCurrency,
      notation: 'compact',
      maximumFractionDigits: 1,
    },
  );
  const range =
    salaryMin !== null && salaryMax !== null && salaryMin !== salaryMax
      ? `${money.format(salaryMin)} – ${money.format(salaryMax)}`
      : `${salaryMin === null ? 'Up to ' : salaryMax === null ? 'From ' : ''}${money.format(salaryMin ?? salaryMax ?? 0)}`;
  return salaryPeriod ? `${range} / ${salaryPeriod.toLowerCase()}` : `${range}`;
}

export const dateText = (value: string) =>
  new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));

// "Posted" only when the employer gave a date; otherwise it is our own date.
export const postedText = (job: CorporateCard) =>
  job.postedDate
    ? `Posted ${dateText(job.postedDate)}`
    : `Added on Hodivo ${dateText(job.publishedAt)}`;

const MS_PER_DAY = 86_400_000;

function utcDayStart(value: string | Date): number {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return Number.NaN;
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

// Relative age in UTC calendar days; uses "Added" when postedDate is missing.
export function ageText(job: CorporateCard, now = new Date()): string {
  const hasPosted = Boolean(job.postedDate);
  const target = utcDayStart(job.postedDate ?? job.publishedAt);
  const today = utcDayStart(now);
  if (Number.isNaN(target) || Number.isNaN(today)) return postedText(job);

  const days = Math.floor((today - target) / MS_PER_DAY);
  if (days <= 0) return hasPosted ? 'Today' : 'Added today';
  const prefix = hasPosted ? '' : 'Added ';
  if (days === 1) return `${prefix}1 day ago`;
  if (days < 14) return `${prefix}${days} days ago`;
  if (days < 60) {
    const weeks = Math.floor(days / 7);
    return `${prefix}${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  }
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `${prefix}${months} ${months === 1 ? 'month' : 'months'} ago`;
  }
  const years = Math.floor(days / 365);
  return `${prefix}${years} ${years === 1 ? 'year' : 'years'} ago`;
}

export function experienceText(min: number | null, max: number | null): string {
  if (min === null && max === null) return 'Not stated';
  if (min !== null && max !== null && min !== max) return `${min}–${max} years`;
  if (max === null) return `${min}+ years`;
  return min === null ? `Up to ${max} years` : `${min} years`;
}
