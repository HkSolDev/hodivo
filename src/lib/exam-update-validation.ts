import {
  RecruitmentUpdateKind,
  RecruitmentUpdateScope,
  RecruitmentUpdateStatus,
  type Prisma,
} from '../../generated/prisma/index.js';
import {
  ImportRequestError,
  isRecord,
  sanitizeOfficialUrl,
} from './researched-jobs-validation.js';

export const MAX_EXAM_UPDATES_PER_REQUEST = 500;
const MAX_URL_LENGTH = 2048;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/u;

export interface ValidatedRecruitment {
  identityKey: string;
  issuerKey: string;
  title: string;
  cycleLabel: string;
  advertisementNumber: string | null;
  officialNotificationUrl: string | null;
}

export interface ValidatedExamUpdate {
  recruitment: ValidatedRecruitment;
  slug: string;
  sourceItemKey: string;
  kind: RecruitmentUpdateKind;
  scope: RecruitmentUpdateScope;
  stage: string | null;
  title: string;
  summary: string;
  officialNoticeUrl: string;
  officialPublishedAt: Date | null;
  verifiedAt: Date | null;
  status: RecruitmentUpdateStatus;
  supersedesUpdateId: string | null;
  details: Prisma.InputJsonValue;
  postIds: string[];
}

function fail(message: string): never {
  throw new ImportRequestError(400, message);
}

function requiredText(raw: unknown, field: string, maxLength: number): string {
  if (typeof raw !== 'string' || CONTROL_CHARS.test(raw)) {
    fail(`${field} is required and must be valid single-line text.`);
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) {
    fail(`${field} must be between 1 and ${maxLength} characters.`);
  }
  return trimmed;
}

function optionalText(
  raw: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string' || CONTROL_CHARS.test(raw)) {
    fail(`${field} must be valid single-line text.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length > maxLength) {
    fail(`${field} must be at most ${maxLength} characters.`);
  }
  return trimmed || null;
}

function requiredOfficialUrl(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_URL_LENGTH) {
    fail(`${field} must be a valid official HTTP(S) URL.`);
  }
  const sanitized = sanitizeOfficialUrl(raw);
  if (!sanitized) {
    fail(`${field} must be a valid official HTTP(S) URL.`);
  }
  return sanitized;
}

function optionalOfficialUrl(raw: unknown, field: string): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  return requiredOfficialUrl(raw, field);
}

function optionalDate(raw: unknown, field: string): Date | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || CONTROL_CHARS.test(raw)) {
    fail(`${field} must be an ISO date string.`);
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    fail(`${field} must be an ISO date string.`);
  }
  return parsed;
}

function parseEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (typeof raw !== 'string' || !allowed.includes(raw as T)) {
    fail(`${field} must be one of: ${allowed.join(', ')}.`);
  }
  return raw as T;
}

function assertKnownKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  kind: string,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      fail(`details.${key} is not supported for ${kind} updates.`);
    }
  }
}

function validateAdmitCardDetails(
  raw: Record<string, unknown>,
): Prisma.InputJsonValue {
  assertKnownKeys(
    raw,
    [
      'availability',
      'portalUrl',
      'releaseRule',
      'schedule',
      'instructions',
      'notes',
    ],
    'ADMIT_CARD',
  );
  const availability = parseEnum(
    raw.availability,
    ['AVAILABLE', 'EXPECTED', 'NOT_YET_AVAILABLE', 'UNAVAILABLE'] as const,
    'details.availability',
  );
  return {
    availability,
    portalUrl: optionalOfficialUrl(raw.portalUrl, 'details.portalUrl'),
    releaseRule: optionalText(raw.releaseRule, 'details.releaseRule', 500),
    schedule: optionalText(raw.schedule, 'details.schedule', 1000),
    instructions: optionalText(
      raw.instructions,
      'details.instructions',
      2000,
    ),
    notes: optionalText(raw.notes, 'details.notes', 1000),
  };
}

function validateCityDetails(
  raw: Record<string, unknown>,
): Prisma.InputJsonValue {
  assertKnownKeys(
    raw,
    [
      'availability',
      'portalUrl',
      'releaseRule',
      'schedule',
      'instructions',
      'notes',
    ],
    'CITY_DETAILS',
  );
  const availability = parseEnum(
    raw.availability,
    ['AVAILABLE', 'EXPECTED', 'NOT_YET_AVAILABLE', 'UNAVAILABLE'] as const,
    'details.availability',
  );
  return {
    availability,
    portalUrl: optionalOfficialUrl(raw.portalUrl, 'details.portalUrl'),
    releaseRule: optionalText(raw.releaseRule, 'details.releaseRule', 500),
    schedule: optionalText(raw.schedule, 'details.schedule', 1000),
    instructions: optionalText(
      raw.instructions,
      'details.instructions',
      2000,
    ),
    notes: optionalText(raw.notes, 'details.notes', 1000),
  };
}

function validateResultList(raw: unknown, index: number) {
  if (!isRecord(raw)) {
    fail(`details.lists[${index}] must be an object.`);
  }
  assertKnownKeys(
    raw,
    ['label', 'url', 'postId', 'region'],
    'RESULT list',
  );
  return {
    label: requiredText(raw.label, `details.lists[${index}].label`, 200),
    url: requiredOfficialUrl(raw.url, `details.lists[${index}].url`),
    postId: optionalText(raw.postId, `details.lists[${index}].postId`, 128),
    region: optionalText(raw.region, `details.lists[${index}].region`, 100),
  };
}

function validateNextSteps(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') {
    return [requiredText(raw, 'details.nextSteps', 1000)];
  }
  if (!Array.isArray(raw) || raw.length > 20) {
    fail('details.nextSteps must be a string or up to 20 strings.');
  }
  return raw.map((step, index) =>
    requiredText(step, `details.nextSteps[${index}]`, 1000),
  );
}

function validateCutoff(raw: unknown): string | number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    return requiredText(raw, 'details.cutoff', 500);
  }
  fail('details.cutoff must be text or a finite number.');
}

function validateResultDetails(
  raw: Record<string, unknown>,
): Prisma.InputJsonValue {
  assertKnownKeys(
    raw,
    [
      'listType',
      'lists',
      'scorecardUrl',
      'cutoffUrl',
      'cutoff',
      'nextSteps',
      'notes',
    ],
    'RESULT',
  );
  const listType = requiredText(raw.listType, 'details.listType', 100);
  if (!Array.isArray(raw.lists) || raw.lists.length > 50) {
    fail('details.lists must be an array of at most 50 items.');
  }
  return {
    listType,
    lists: raw.lists.map(validateResultList),
    scorecardUrl: optionalOfficialUrl(
      raw.scorecardUrl,
      'details.scorecardUrl',
    ),
    cutoffUrl: optionalOfficialUrl(raw.cutoffUrl, 'details.cutoffUrl'),
    cutoff: validateCutoff(raw.cutoff),
    nextSteps: validateNextSteps(raw.nextSteps),
    notes: optionalText(raw.notes, 'details.notes', 1000),
  };
}

function validateDetails(
  kind: RecruitmentUpdateKind,
  raw: unknown,
): Prisma.InputJsonValue {
  if (!isRecord(raw)) {
    fail('details must be an object.');
  }
  switch (kind) {
    case 'ADMIT_CARD':
      return validateAdmitCardDetails(raw);
    case 'CITY_DETAILS':
      return validateCityDetails(raw);
    case 'RESULT':
      return validateResultDetails(raw);
  }
}

function validatePostIds(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 200) {
    fail('postIds must be an array of at most 200 post IDs.');
  }
  const ids = raw.map((value, index) =>
    requiredText(value, `postIds[${index}]`, 128),
  );
  return [...new Set(ids)];
}

function validateRecruitment(raw: unknown): ValidatedRecruitment {
  if (!isRecord(raw)) {
    fail('recruitment must be an object.');
  }
  return {
    identityKey: requiredText(raw.identityKey, 'recruitment.identityKey', 200),
    issuerKey: requiredText(raw.issuerKey, 'recruitment.issuerKey', 100),
    title: requiredText(raw.title, 'recruitment.title', 300),
    cycleLabel: requiredText(raw.cycleLabel, 'recruitment.cycleLabel', 100),
    advertisementNumber: optionalText(
      raw.advertisementNumber,
      'recruitment.advertisementNumber',
      200,
    ),
    officialNotificationUrl: optionalOfficialUrl(
      raw.officialNotificationUrl,
      'recruitment.officialNotificationUrl',
    ),
  };
}

export function extractExamUpdates(body: unknown): unknown[] {
  const updates = isRecord(body) && Array.isArray(body.updates)
    ? (body.updates as unknown[])
    : null;
  if (!updates) {
    fail('Request body must be an object containing an updates array.');
  }
  if (updates.length === 0) {
    fail('Import payload must include at least one update item.');
  }
  if (updates.length > MAX_EXAM_UPDATES_PER_REQUEST) {
    fail(
      `Import batch exceeds maximum of ${MAX_EXAM_UPDATES_PER_REQUEST} items per request.`,
    );
  }
  return updates;
}

export function validateExamUpdate(raw: unknown): ValidatedExamUpdate {
  if (!isRecord(raw)) {
    fail('Exam update item must be an object.');
  }
  const kind = parseEnum(
    raw.kind,
    Object.values(RecruitmentUpdateKind),
    'kind',
  );
  const scope = parseEnum(
    raw.scope,
    Object.values(RecruitmentUpdateScope),
    'scope',
  );
  const status = parseEnum(
    raw.publicationStatus ?? RecruitmentUpdateStatus.DRAFT,
    Object.values(RecruitmentUpdateStatus),
    'publicationStatus',
  );
  const verifiedAt = optionalDate(raw.verifiedAt, 'verifiedAt');
  if (status === 'PUBLISHED' && !verifiedAt) {
    fail('verifiedAt is required before an update can be published.');
  }

  return {
    recruitment: validateRecruitment(raw.recruitment),
    slug: requiredText(raw.slug, 'slug', 128),
    sourceItemKey: requiredText(raw.sourceItemKey, 'sourceItemKey', 256),
    kind,
    scope,
    stage: optionalText(raw.stage, 'stage', 200),
    title: requiredText(raw.title, 'title', 300),
    summary: requiredText(raw.summary, 'summary', 2000),
    officialNoticeUrl: requiredOfficialUrl(
      raw.officialNoticeUrl,
      'officialNoticeUrl',
    ),
    officialPublishedAt: optionalDate(
      raw.officialPublishedAt,
      'officialPublishedAt',
    ),
    verifiedAt,
    status,
    supersedesUpdateId: optionalText(
      raw.supersedesUpdateId,
      'supersedesUpdateId',
      128,
    ),
    details: validateDetails(kind, raw.details),
    postIds: validatePostIds(raw.postIds),
  };
}

export function validateExamUpdateBatch(body: unknown): ValidatedExamUpdate[] {
  return extractExamUpdates(body).map(validateExamUpdate);
}
