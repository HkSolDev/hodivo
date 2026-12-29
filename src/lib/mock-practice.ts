import type { ExamRuleVersion } from './mock-test-rules.js';

export const PRACTICE_SLUG = 'practice';
export const MAX_PRACTICE_MINUTES = 240;

export interface PracticeSetup {
  sections: string[];
  count: number | 'all';
  time: number | 'none' | 'pace';
}

export class PracticeValidationError extends Error {}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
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
      (s: unknown): s is string =>
        typeof s === 'string' && /^[a-z0-9-]{1,120}$/.test(s),
    ) ||
    new Set(sections).size !== sections.length
  ) {
    throw new PracticeValidationError('Choose one or more distinct sections.');
  }
  if (count !== 'all' && !positiveInteger(count)) {
    throw new PracticeValidationError(
      'Choose a positive whole number of questions or all.',
    );
  }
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

export function practiceDurationSeconds(
  time: PracticeSetup['time'],
  count: number,
  rule: ExamRuleVersion | null,
): number | null {
  if (time === 'none') return null;
  if (time !== 'pace') return time * 60;
  const pace = practicePace(rule);
  if (pace === null)
    throw new PracticeValidationError(
      'Exam pace is unavailable for this exam.',
    );
  return Math.round(pace * count);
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
  const count = setup.count === 'all' ? pool.length : setup.count;
  if (count > pool.length)
    throw new PracticeValidationError(
      `Choose at most ${pool.length} questions.`,
    );
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool
    .filter((q) => !seen.has(q.id))
    .concat(pool.filter((q) => seen.has(q.id)))
    .slice(0, count);
}
