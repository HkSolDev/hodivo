import type { BlockSubjects } from './mock-practice-marks.js';

// The one definition of what may be stored on an exam row and a set's paper,
// shared by the importer, the admin API and the readers.

export interface ExamFields {
  groupId: string;
  groupLabel: string;
  examName: string;
  examFullName: string;
  stageLabel: string;
  paperTypeLabel: string;
  verificationStatus: 'pending' | 'verified';
}

export interface PaperFields {
  examCycleYear: number;
  stageLabel: string;
  paperTypeLabel: string;
  sittingDate: string | null;
  shift: string | null;
  verificationStatus: 'pending' | 'verified';
}

const EXAM_TEXT = [
  'groupId',
  'groupLabel',
  'examName',
  'examFullName',
  'stageLabel',
  'paperTypeLabel',
] as const;
const SLUG_RE = /^[a-z0-9-]{1,120}$/;

export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 200;

const isStatus = (value: unknown) =>
  value === 'pending' || value === 'verified';

// Rejects dates such as 31 February, which Date would roll into March.
function isDay(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function examFieldErrors(input: Record<string, unknown>): string[] {
  const errors: string[] = EXAM_TEXT.filter((key) => !isText(input[key])).map(
    (key) => `${key} is required`,
  );
  if (!isStatus(input.verificationStatus))
    errors.push('verificationStatus must be "pending" or "verified"');
  return errors;
}

export function paperFieldErrors(input: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const year = input.examCycleYear;
  if (!Number.isInteger(year) || Number(year) < 1900 || Number(year) > 2200)
    errors.push('examCycleYear must be a year');
  for (const key of ['stageLabel', 'paperTypeLabel'] as const)
    if (!isText(input[key])) errors.push(`${key} is required`);
  if (input.sittingDate !== null && !isDay(input.sittingDate))
    errors.push('sittingDate must be YYYY-MM-DD or null');
  if (input.shift !== null && !isText(input.shift))
    errors.push('shift must be text or null');
  if (!isStatus(input.verificationStatus))
    errors.push('verificationStatus must be "pending" or "verified"');
  return errors;
}

/** Only the stored fields, so nothing extra from a payload reaches a row. */
export function pickExamFields(input: ExamFields): ExamFields {
  const {
    groupId,
    groupLabel,
    examName,
    examFullName,
    stageLabel,
    paperTypeLabel,
    verificationStatus,
  } = input;
  return {
    groupId,
    groupLabel,
    examName,
    examFullName,
    stageLabel,
    paperTypeLabel,
    verificationStatus,
  };
}

export function pickPaperFields(input: PaperFields): PaperFields {
  const {
    examCycleYear,
    stageLabel,
    paperTypeLabel,
    sittingDate,
    shift,
    verificationStatus,
  } = input;
  return {
    examCycleYear,
    stageLabel,
    paperTypeLabel,
    sittingDate,
    shift,
    verificationStatus,
  };
}

export function readBlockSubjects(value: unknown): BlockSubjects | null {
  if (!value || typeof value !== 'object') return null;
  const { block, subjects } = value as Record<string, unknown>;
  const isSlug = (item: unknown): item is string =>
    typeof item === 'string' && SLUG_RE.test(item);
  return isSlug(block) &&
    Array.isArray(subjects) &&
    subjects.length > 0 &&
    subjects.every(isSlug) &&
    new Set(subjects).size === subjects.length
    ? { block, subjects }
    : null;
}
