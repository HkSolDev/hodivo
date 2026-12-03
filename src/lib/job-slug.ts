export interface JobSlugInput {
  id: string;
  postName: string;
  officialPostedDate?: Date | string | null;
  applicationLastDate?: Date | string | null;
  publishedAt?: Date | string | null;
}

const MAX_TITLE_SLUG_LENGTH = 56;
const SHORT_ID_LENGTH = 8;

function extractYear(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : String(value.getUTCFullYear());
  }
  const match = /^(\d{4})/.exec(value.trim());
  return match ? match[1] : null;
}

export interface SlugifySegmentOptions {
  maxLength?: number;
  fallback?: string;
  stripParentheticals?: boolean;
}

export function slugifySegment(
  raw: string,
  options: SlugifySegmentOptions = {},
): string {
  const {
    maxLength,
    fallback = '',
    stripParentheticals = false,
  } = options;
  const source = stripParentheticals ? raw.replace(/\([^)]*\)/g, ' ') : raw;
  const normalized = source
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!normalized) return fallback;
  if (
    maxLength === undefined ||
    maxLength <= 0 ||
    normalized.length <= maxLength
  ) {
    return normalized;
  }

  const cut = normalized.slice(0, maxLength);
  const lastDash = cut.lastIndexOf('-');
  const minWordCut = Math.min(20, Math.floor(maxLength / 2));
  return (lastDash >= minWordCut ? cut.slice(0, lastDash) : cut).replace(
    /-+$/g,
    '',
  );
}

function shortIdSuffix(id: string): string {
  const cleaned = id.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!cleaned) return 'job';
  return cleaned.slice(-SHORT_ID_LENGTH);
}

export function buildJobSlug(
  input: JobSlugInput,
  fallbackYear = new Date().getUTCFullYear(),
): string {
  const titleSlug = slugifySegment(input.postName, {
    maxLength: MAX_TITLE_SLUG_LENGTH,
    fallback: 'govt-job',
    stripParentheticals: true,
  });
  const year =
    extractYear(input.officialPostedDate) ??
    extractYear(input.applicationLastDate) ??
    extractYear(input.publishedAt) ??
    String(fallbackYear);
  const suffix = shortIdSuffix(input.id);

  const hasYearSuffix = titleSlug === year || titleSlug.endsWith(`-${year}`);
  return hasYearSuffix
    ? `${titleSlug}-${suffix}`
    : `${titleSlug}-${year}-${suffix}`;
}
