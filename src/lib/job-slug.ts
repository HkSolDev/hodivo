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

function slugifyTitle(raw: string): string {
  // Drop parenthetical vacancy breakdowns and post-code lists so URLs stay short.
  const withoutParens = raw.replace(/\([^)]*\)/g, ' ');
  const normalized = withoutParens
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!normalized) return 'govt-job';
  if (normalized.length <= MAX_TITLE_SLUG_LENGTH) return normalized;

  const cut = normalized.slice(0, MAX_TITLE_SLUG_LENGTH);
  const lastDash = cut.lastIndexOf('-');
  return (lastDash >= 20 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, '');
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
  const titleSlug = slugifyTitle(input.postName);
  const year =
    extractYear(input.officialPostedDate) ??
    extractYear(input.applicationLastDate) ??
    extractYear(input.publishedAt) ??
    String(fallbackYear);
  const suffix = shortIdSuffix(input.id);

  const hasYearSuffix =
    titleSlug === year || titleSlug.endsWith(`-${year}`);
  return hasYearSuffix
    ? `${titleSlug}-${suffix}`
    : `${titleSlug}-${year}-${suffix}`;
}
