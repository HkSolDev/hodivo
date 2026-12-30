import type { ExamRuleVersion } from './mock-test-rules.js';

export const PRACTICE_SLUG = 'practice';
export const MISTAKES_SLUG = 'mistakes';
export const MAX_PRACTICE_MINUTES = 240;
export const MAX_QUESTION_SECONDS = 86_400;
export const MAX_QUESTION_SECONDS_KEYS = 500;

const SECTION_ID = /^[a-z0-9-]{1,120}$/;

export interface PracticeSetup {
  sections: string[];
  count: number | 'all';
  time: number | 'none' | 'pace';
}

export interface MistakeSetup {
  mistakes: true;
  count: PracticeSetup['count'];
}

export class PracticeValidationError extends Error {}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function assertCount(count: unknown): asserts count is PracticeSetup['count'] {
  if (count !== 'all' && !positiveInteger(count)) {
    throw new PracticeValidationError(
      'Choose a positive whole number of questions or all.',
    );
  }
}

export function parseStartSetup(input: unknown): PracticeSetup | MistakeSetup {
  if (!input || typeof input !== 'object' || !('mistakes' in input))
    return parsePracticeSetup(input);
  if (
    Object.keys(input).length !== 2 ||
    input.mistakes !== true ||
    !('count' in input)
  )
    throw new PracticeValidationError('Expected only mistakes and count.');
  const { count } = input;
  assertCount(count);
  return { mistakes: true, count };
}

export function parsePracticeSetup(input: unknown): PracticeSetup {
  if (
    !input ||
    typeof input !== 'object' ||
    Object.keys(input).length !== 3 ||
    !('sections' in input) ||
    !('count' in input) ||
    !('time' in input)
  ) {
    throw new PracticeValidationError(
      'Expected only sections, count and time.',
    );
  }
  const { sections, count, time } = input;
  if (
    !Array.isArray(sections) ||
    !sections.length ||
    sections.length > 50 ||
    !sections.every(
      (s: unknown): s is string => typeof s === 'string' && SECTION_ID.test(s),
    ) ||
    new Set(sections).size !== sections.length
  ) {
    throw new PracticeValidationError('Choose one or more distinct sections.');
  }
  assertCount(count);
  if (
    time !== 'none' &&
    time !== 'pace' &&
    (!positiveInteger(time) || time > MAX_PRACTICE_MINUTES)
  ) {
    throw new PracticeValidationError(
      `Choose none, pace or 1 to ${MAX_PRACTICE_MINUTES} whole minutes.`,
    );
  }
  return { sections, count, time };
}

export function practicePace(rule: ExamRuleVersion | null): number | null {
  if (
    rule?.verificationStatus !== 'verified' ||
    !positiveInteger(rule.totalQuestions) ||
    !positiveInteger(rule.overallDurationSeconds)
  )
    return null;
  return rule.overallDurationSeconds / rule.totalQuestions;
}

// Takes seconds per question, not the rule, so the browser shows the same sum.
export function practiceDurationSeconds(
  time: PracticeSetup['time'],
  count: number,
  pace: number | null,
): number | null {
  if (time === 'none') return null;
  if (time !== 'pace') return time * 60;
  if (pace === null)
    throw new PracticeValidationError(
      'Exam pace is unavailable for this exam.',
    );
  return Math.round(pace * count);
}

export function checkPracticeCount(
  count: PracticeSetup['count'],
  poolSize: number,
): void {
  if (count !== 'all' && count > poolSize)
    throw new PracticeValidationError(`Choose at most ${poolSize} questions.`);
}

/** The choices behind a saved session, which does not store them itself. */
export function practiceSetupOf(
  questions: readonly { sectionId: string }[],
  durationSeconds: number | null,
  pace: number | null,
): PracticeSetup {
  const count = questions.length;
  return {
    sections: [...new Set(questions.map((q) => q.sectionId))],
    count,
    time:
      durationSeconds === null
        ? 'none'
        : pace !== null && durationSeconds === Math.round(pace * count)
          ? 'pace'
          : Math.min(
              MAX_PRACTICE_MINUTES,
              Math.max(1, Math.round(durationSeconds / 60)),
            ),
  };
}

/** Old choices may ask for more than the bank or the exam rule now offers. */
export function fitPracticeSetup(
  setup: PracticeSetup,
  sections: readonly { sectionId: string; questionCount: number }[],
  pace: number | null,
): PracticeSetup {
  const chosen = sections.filter((s) => setup.sections.includes(s.sectionId));
  const pool = chosen.reduce((sum, s) => sum + s.questionCount, 0);
  return {
    sections: setup.sections,
    count:
      setup.count !== 'all' && chosen.length === setup.sections.length
        ? Math.min(setup.count, pool)
        : setup.count,
    time: setup.time === 'pace' && pace === null ? 'none' : setup.time,
  };
}

export function pickPracticeQuestions<
  T extends { id: string; sectionId: string },
>(
  questions: readonly T[],
  setup: PracticeSetup,
  seen: ReadonlySet<string>,
  random = Math.random,
): T[] {
  const sections = new Set(setup.sections);
  const pool = questions.filter((q) => sections.has(q.sectionId));
  if (
    !pool.length ||
    new Set(pool.map((q) => q.sectionId)).size !== sections.size
  ) {
    throw new PracticeValidationError(
      'Choose existing sections with questions.',
    );
  }
  checkPracticeCount(setup.count, pool.length);
  const count = setup.count === 'all' ? pool.length : setup.count;
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool
    .filter((q) => !seen.has(q.id))
    .concat(pool.filter((q) => seen.has(q.id)))
    .slice(0, count);
}

export interface SectionAccuracy {
  sectionId: string | null;
  label: string;
  correct: number;
  total: number;
}

/** Weakest first; a skip counts towards the total, as in the score cards. */
export function sectionAccuracy(
  review: readonly (
    | SectionAccuracy
    | {
        sectionId?: string;
        sectionLabel?: string;
        status: string;
      }
  )[],
): SectionAccuracy[] {
  const rows = new Map<string, SectionAccuracy>();
  for (const item of review) {
    const { sectionId } = item;
    // Old saved results may lack an id: still counted, but nothing to open.
    const id = sectionId && SECTION_ID.test(sectionId) ? sectionId : null;
    const label =
      ('label' in item ? item.label : item.sectionLabel) ||
      id ||
      'Other questions';
    const key = id ?? `label:${label}`;
    const row = rows.get(key) ?? {
      sectionId: id,
      label,
      correct: 0,
      total: 0,
    };
    row.total += 'total' in item ? item.total : 1;
    row.correct +=
      'correct' in item ? item.correct : Number(item.status === 'correct');
    rows.set(key, row);
  }
  return [...rows.values()].sort(
    (a, b) =>
      a.correct / a.total - b.correct / b.total ||
      b.total - a.total ||
      a.label.localeCompare(b.label),
  );
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Timing is advisory: a bad entry is dropped so it never blocks an answer or submit.
export function cleanQuestionSeconds(
  input: unknown,
  knownIds?: ReadonlySet<string>,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > MAX_QUESTION_SECONDS_KEYS) return out;
  for (const [id, value] of entries) {
    if (
      id.length === 0 ||
      id.length > 120 ||
      FORBIDDEN_KEYS.has(id) ||
      (knownIds && !knownIds.has(id)) ||
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > MAX_QUESTION_SECONDS
    ) {
      continue;
    }
    out[id] = value;
  }
  return out;
}

export function mergeQuestionSeconds(
  ...sources: readonly (Readonly<Record<string, number>> | null | undefined)[]
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const source of sources) {
    for (const [id, seconds] of Object.entries(cleanQuestionSeconds(source))) {
      if (!Object.hasOwn(merged, id) || seconds > merged[id]) {
        merged[id] = seconds;
      }
    }
  }
  return merged;
}
