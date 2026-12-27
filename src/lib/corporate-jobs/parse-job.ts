// The gateway's entrance check: everything the automation sends is untrusted.
import { cleanUrl, safeUrl } from './clean-url.js';
import { FIELDS } from './fields.js';
import { JOB_TYPES } from './job-types.js';
import { locationKey } from './location-key.js';
import { fieldReader } from './read-fields.js';
import { roleKey } from './role-key.js';

const WORK_MODES = ['ONSITE', 'HYBRID', 'REMOTE'] as const;
const REMOTE_SCOPES = ['WORLDWIDE', 'LIMITED', 'UNKNOWN'] as const;
const PERIODS = ['HOUR', 'DAY', 'MONTH', 'YEAR'] as const;

// Anything else is rejected, so a sender cannot set status, slug or dates the
// backend owns.
export const ACCEPTED = new Set(
  `company employerJobId sourceUrl applyUrl title employerTitle seoTitle
  seoDescription field role summary
  countryCode region city employmentType workMode remoteScope remoteRegions
  eligibilityQuote visaSponsorship experienceMinYears experienceMaxYears education mustHaveSkills
  goodToHaveSkills languages licences benefits workingHours officeDaysPerWeek
  salaryMin salaryMax salaryCurrency salaryPeriod commission postedDate
  closingDate`.split(/\s+/),
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readJob(input: Record<string, unknown>, errors: string[]) {
  const read = fieldReader(input, errors);
  const link = (key: string, check: (value: string) => string | null) => {
    const value = read.text(key, 2000);
    return value && check(value);
  };
  // Letters are checked before upper-casing: "ß" would otherwise become "SS".
  const code = (key: string, length: number) => {
    const value = read.text(key, length);
    if (value === null) return null;
    if (value.length === length && /^[A-Za-z]+$/.test(value)) {
      return value.toUpperCase();
    }
    errors.push(key);
    return null;
  };
  // "|" separates the parts of the location key.
  const place = (key: string) => {
    const value = read.text(key);
    if (value?.includes('|')) errors.push(key);
    return value;
  };
  const company = isRecord(input.company) ? input.company : {};
  const companyRead = fieldReader(company, errors);
  const careersUrl = companyRead.text('careersUrl', 2000);
  const countryCode = code('countryCode', 2);
  const region = place('region');
  const city = place('city');

  return {
    company: {
      name: companyRead.text('name'),
      careersUrl: careersUrl && cleanUrl(careersUrl),
    },
    employerJobId: read.text('employerJobId'),
    sourceUrl: link('sourceUrl', cleanUrl),
    applyUrl: link('applyUrl', safeUrl),
    title: read.text('title'),
    employerTitle: read.text('employerTitle'),
    // Google cuts off longer text in results, so it is refused here.
    seoTitle: read.text('seoTitle', 70),
    seoDescription: read.text('seoDescription', 170),
    field: read.oneOf('field', FIELDS),
    role: read.text('role'),
    summary: read.text('summary', 2000),
    countryCode,
    region,
    city,
    locationKey: locationKey(countryCode, region, city),
    employmentType: read.oneOf('employmentType', JOB_TYPES),
    workMode: read.oneOf('workMode', WORK_MODES),
    remoteScope: read.oneOf('remoteScope', REMOTE_SCOPES),
    remoteRegions: read.list('remoteRegions'),
    eligibilityQuote: read.text('eligibilityQuote', 1000),
    visaSponsorship: read.flag('visaSponsorship'),
    experienceMinYears: read.amount('experienceMinYears'),
    experienceMaxYears: read.amount('experienceMaxYears'),
    education: read.text('education', 500),
    mustHaveSkills: read.list('mustHaveSkills'),
    goodToHaveSkills: read.list('goodToHaveSkills'),
    languages: read.list('languages'),
    licences: read.list('licences'),
    benefits: read.text('benefits', 1000),
    workingHours: read.text('workingHours'),
    officeDaysPerWeek: read.amount('officeDaysPerWeek'),
    salaryMin: read.amount('salaryMin'),
    salaryMax: read.amount('salaryMax'),
    salaryCurrency: code('salaryCurrency', 3),
    salaryPeriod: read.oneOf('salaryPeriod', PERIODS),
    commission: read.text('commission', 500),
    postedDate: read.date('postedDate'),
    closingDate: read.date('closingDate'),
  };
}

type Draft = ReturnType<typeof readJob>;
type Required =
  | 'title'
  | 'employerTitle'
  | 'seoTitle'
  | 'seoDescription'
  | 'field'
  | 'role'
  | 'summary'
  | 'sourceUrl'
  | 'applyUrl';

export type ParsedCorporateJob = Omit<Draft, Required | 'company'> & {
  [K in Required]: NonNullable<Draft[K]>;
} & { company: { name: string; careersUrl: string } };

export function parseCorporateJob(
  input: unknown,
): { ok: true; job: ParsedCorporateJob } | { ok: false; errors: string[] } {
  if (!isRecord(input)) return { ok: false, errors: ['body'] };
  const errors = Object.keys(input).filter((key) => !ACCEPTED.has(key));
  const job = readJob(input, errors);
  if (isRecord(input.company)) {
    const extra = Object.keys(input.company).filter(
      (key) => key !== 'name' && key !== 'careersUrl',
    );
    errors.push(...extra);
  }

  const required: Required[] = [
    'title',
    'employerTitle',
    'seoTitle',
    'seoDescription',
    'field',
    'role',
    'summary',
    'sourceUrl',
    'applyUrl',
  ];
  for (const key of required) {
    if (!job[key]) errors.push(key);
  }
  // A name of only punctuation would match no videos.
  if (job.role && !roleKey(job.role)) errors.push('role');
  if (!job.company.name) errors.push('name');
  if (!job.company.careersUrl) errors.push('careersUrl');
  // Without an ID, two openings listed on one page would merge into one job.
  const listPage =
    job.company.careersUrl &&
    cleanUrl(job.company.careersUrl) === job.sourceUrl;
  if (listPage && !job.employerJobId) errors.push('sourceUrl');
  const officeBased = job.workMode === 'ONSITE' || job.workMode === 'HYBRID';
  if (job.locationKey === 'remote' && (!job.remoteScope || officeBased)) {
    errors.push('location');
  }
  const hasPay = job.salaryMin !== null || job.salaryMax !== null;
  if (hasPay && !job.salaryCurrency) errors.push('salaryCurrency');
  if (
    job.salaryMin !== null &&
    job.salaryMax !== null &&
    job.salaryMin > job.salaryMax
  ) {
    errors.push('salaryMax');
  }
  if (job.experienceMinYears !== null && job.experienceMinYears > 60) {
    errors.push('experienceMinYears');
  }
  // The top of a "2 to 5 years" range. Shown to people, never used to hide a job.
  if (
    job.experienceMaxYears !== null &&
    (job.experienceMaxYears > 60 ||
      job.experienceMaxYears < (job.experienceMinYears ?? 0))
  ) {
    errors.push('experienceMaxYears');
  }
  if (
    job.officeDaysPerWeek !== null &&
    (!Number.isInteger(job.officeDaysPerWeek) || job.officeDaysPerWeek > 7)
  ) {
    errors.push('officeDaysPerWeek');
  }

  return errors.length
    ? { ok: false, errors: [...new Set(errors)] }
    : { ok: true, job: job as ParsedCorporateJob };
}
