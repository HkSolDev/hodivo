// Admin job edit: which fields can change and how each value is checked. No database.
// Files: src/routes/admin-jobs.ts (HTTP), this file (rules), src/lib/job-edit.ts (write).
// Spec: docs/ADMIN_JOB_EDIT_API.md
import { EducationLevel, PostGroup } from '../../generated/prisma/index.js';
import { isEligibilityRules } from '../schemas/eligibility-rules.js';
import { detailError } from './job-edit-details.js';
import {
  ImportRequestError,
  isRecord,
  parseResearchedDate,
  sanitizeOfficialUrl,
} from './researched-jobs-validation.js';
import { officialPublicUrl } from './public-job-presentation.js';

export interface JobEditRequest {
  reason: string;
  dryRun: boolean;
  version: string | null;
  // Columns on Post, columns on the shared Source, and reviewedDetails keys.
  post: Record<string, unknown>;
  links: Record<string, string | null>;
  details: Record<string, unknown>;
}

export function reject(message: string): never {
  throw new ImportRequestError(400, message);
}

// Returns the value to store, or undefined when it is not acceptable.
type Check = (value: unknown) => unknown;

const singleLine =
  (max: number, min = 1): Check =>
  (value) => {
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value))
      return undefined;
    const text = value.trim();
    return text.length >= min && text.length <= max ? text : undefined;
  };
const wholeNumber =
  (max: number): Check =>
  (value) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
      ? value
      : undefined;
const oneOf =
  (values: object): Check =>
  (value) =>
    Object.values(values).includes(value) ? value : undefined;
const calendarDate: Check = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return undefined;
  const date = parseResearchedDate(value);
  return date instanceof Date ? date : undefined;
};

const POST_FIELDS: Record<string, Check> = {
  seoTitle: singleLine(200),
  organization: singleLine(256),
  payLevel: singleLine(256),
  educationRequired: (value) =>
    typeof value === 'string' &&
    value.trim() &&
    value.length <= 4000 &&
    !value.includes('\u0000')
      ? value.trim()
      : undefined,
  vacancies: wholeNumber(1_000_000),
  minAge: wholeNumber(100),
  maxAge: wholeNumber(100),
  minMarksPercent: (value) =>
    typeof value === 'number' && value >= 0 && value <= 100 ? value : undefined,
  minEducationLevel: oneOf(EducationLevel),
  postGroup: oneOf(PostGroup),
  applicationLastDate: calendarDate,
  officialPostedDate: calendarDate,
  ageAsOnDate: calendarDate,
  categoryRelaxationApplies: (value) =>
    typeof value === 'boolean' ? value : undefined,
  categoryRelaxationRules: (value) =>
    isRecord(value) &&
    Object.values(value).every((years) => wholeNumber(30)(years) !== undefined)
      ? value
      : undefined,
  eligibilityRules: (value) => (isEligibilityRules(value) ? value : undefined),
};

export const POST_FIELD_NAMES = Object.keys(POST_FIELDS);
export const LINK_FIELD_NAMES = [
  'officialSiteUrl',
  'applyUrl',
  'notificationPdfUrl',
] as const;

// The importer keeps copies of columns and links in reviewedDetails, and the
// public page prefers some of them, so a copy must follow its column.
export const detailCopyKey = (field: string) =>
  field === 'organization'
    ? 'recruiting_body'
    : field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const COPY_KEYS = new Set(
  [...POST_FIELD_NAMES, ...LINK_FIELD_NAMES].map(detailCopyKey),
);

export function parseJobEdit(body: unknown): JobEditRequest {
  if (!isRecord(body)) reject('The body must be a JSON object.');
  const reason = singleLine(500, 5)(body.reason) as string | undefined;
  if (!reason) reject('reason must be one line of 5 to 500 characters.');
  if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean')
    reject('dryRun must be true or false.');
  const dryRun = body.dryRun === true;
  const version = typeof body.version === 'string' ? body.version : null;
  if (!dryRun && !version) reject('version from a dry run is required.');
  if (!isRecord(body.changes) || Object.keys(body.changes).length === 0)
    reject('changes must name at least one field.');

  const request: JobEditRequest = {
    reason,
    dryRun,
    version,
    post: {},
    links: {},
    details: {},
  };
  for (const [field, value] of Object.entries(body.changes)) {
    if (field === 'reviewedDetails') {
      if (!isRecord(value)) reject('reviewedDetails must be an object.');
      for (const [key, detail] of Object.entries(value)) {
        if (
          COPY_KEYS.has(key) ||
          key === 'display_title' ||
          key === 'post_name'
        )
          reject(`reviewedDetails.${key} is set through its own field.`);
        const error = detailError(key, detail);
        if (error) reject(error);
      }
      Object.assign(request.details, value);
    } else if (field === 'displayTitle') {
      // postName identifies the post for re-imports; readers see display_title.
      const title = value === null ? null : singleLine(300)(value);
      if (title === undefined) reject('Invalid value for displayTitle.');
      request.details.display_title = title;
    } else if ((LINK_FIELD_NAMES as readonly string[]).includes(field)) {
      const url = value === null ? null : sanitizeOfficialUrl(value);
      // The page hides what officialPublicUrl refuses, such as a port.
      if (value !== null && !(url && officialPublicUrl(url)))
        reject(`${field} must be an official http(s) URL.`);
      request.links[field] = url;
    } else if (Object.hasOwn(POST_FIELDS, field)) {
      const stored = value === null ? null : POST_FIELDS[field](value);
      if (stored === undefined) reject(`Invalid value for ${field}.`);
      request.post[field] = stored;
    } else {
      reject(`${field} cannot be changed.`);
    }
  }
  return request;
}

const jsonType = (value: unknown) =>
  Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;

// Keys that may be filled in when the job does not have them yet.
const NEW_DETAIL_TYPES: Record<string, string> = {
  display_title: 'string',
  reader_summary: 'string',
  application_start_date: 'string',
  vacancy_breakdown: 'array',
  locations: 'array',
  selection_process: 'array',
  documents_required: 'array',
  application_steps: 'array',
};

// A key keeps its JSON type; detailError has checked what is inside it.
export function mergeDetails(
  current: Record<string, unknown>,
  changes: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...current };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) {
      delete merged[key];
      continue;
    }
    const expected =
      Object.hasOwn(current, key) && current[key] !== null
        ? jsonType(current[key])
        : NEW_DETAIL_TYPES[key];
    if (jsonType(value) !== expected)
      reject(`reviewedDetails.${key} is unknown or has the wrong type.`);
    merged[key] = value;
  }
  const json = JSON.stringify(merged);
  if (Buffer.byteLength(json) > 65_536 || json.includes('\\u0000'))
    reject('reviewedDetails is too large or holds a null character.');
  return merged;
}
