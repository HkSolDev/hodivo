// The filters of the jobs page. Unknown names are ignored, because shared links
// carry tracking extras; a known name with a bad value is refused.
import { FIELDS } from './fields.js';
import { JOB_TYPES, type JobType } from './job-types.js';
import { idFromRoleSlug } from './role-slug.js';
import { VISIBLE_DAYS } from './visibility.js';

export const MAX_PAGE = 500;
const WORK_MODES = ['REMOTE', 'HYBRID', 'ONSITE'] as const;
type WorkMode = (typeof WORK_MODES)[number];

export type JobQuery = {
  q?: string;
  field?: (typeof FIELDS)[number];
  country?: string;
  city?: string;
  workModes?: WorkMode[];
  types?: JobType[];
  roleId?: string;
  visa?: true;
  experience?: number;
  days?: number;
  page: number;
};

export function parseJobQuery(
  params: URLSearchParams,
): { ok: true; query: JobQuery } | { ok: false; error: string } {
  const query: JobQuery = { page: 1 };
  let error = '';
  const read = <T>(name: string, parse: (value: string) => T | undefined) => {
    const value = params.get(name)?.trim();
    if (!value) return undefined;
    const result = parse(value);
    if (result === undefined) error ||= `Invalid ${name}`;
    return result;
  };
  const text = (value: string) => (value.length <= 100 ? value : undefined);
  const whole = (min: number, max: number) => (value: string) =>
    /^\d{1,4}$/.test(value) && +value >= min && +value <= max
      ? +value
      : undefined;
  const yes = (value: string) => (value === 'true' ? true : undefined);

  // Comma list, so "hybrid or on-site" is one link. One bad word refuses all.
  const someOf =
    <W extends string>(allowed: readonly W[]) =>
    (value: string) => {
      const words = value.toUpperCase().split(',');
      const known = allowed.filter((word) => words.includes(word));
      return words.every((word) => known.some((one) => one === word))
        ? known
        : undefined;
    };

  const values = {
    q: read('q', text),
    field: read('field', (value) => FIELDS.find((field) => field === value)),
    country: read('country', (value) =>
      /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : undefined,
    ),
    city: read('city', text),
    workModes: read('workMode', someOf(WORK_MODES)),
    types: read('type', someOf(JOB_TYPES)),
    roleId: read('role', (value) => idFromRoleSlug(value) ?? undefined),
    visa: read('visa', yes),
    experience: read('experience', whole(0, 60)),
    days: read('days', whole(1, VISIBLE_DAYS)),
    page: read('page', whole(1, MAX_PAGE)),
  };
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) Object.assign(query, { [key]: value });
  }
  return error ? { ok: false, error } : { ok: true, query };
}
