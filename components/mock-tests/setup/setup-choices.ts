import {
  checkPracticeCount,
  MAX_PRACTICE_MINUTES,
  parsePracticeSetup,
  practiceDurationSeconds,
  PracticeValidationError,
  type PracticeSetup,
} from '../../../src/lib/mock-practice';

export const COUNT_PRESETS = [10, 25, 50] as const;
const STORAGE_KEY = 'hodivo-practice-setup';

export type CountChoice =
  `${(typeof COUNT_PRESETS)[number]}` | 'all' | 'custom';
export type TimeChoice = 'none' | 'pace' | 'custom';
export type RememberedChoice = Pick<PracticeSetup, 'count' | 'time'>;

export interface SectionChoice {
  readonly sectionId: string;
  readonly label: string;
  readonly questionCount: number;
}

export function sectionsOf(
  questions: readonly { sectionId: string; sectionLabel: string }[],
): SectionChoice[] {
  const sections = new Map<string, SectionChoice>();
  for (const { sectionId, sectionLabel } of questions) {
    const count = sections.get(sectionId)?.questionCount ?? 0;
    sections.set(sectionId, {
      sectionId,
      label: sectionLabel,
      questionCount: count + 1,
    });
  }
  return [...sections.values()];
}

// Storage can be blocked, full or hand-edited; the form then uses its defaults.
export function readStoredChoice(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeChoice(choice: RememberedChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    return;
  }
}

export function parseStoredChoice(raw: string | null): RememberedChoice | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const { count, time } = parsePracticeSetup({
      sections: ['any'],
      ...value,
    });
    return { count, time };
  } catch {
    return null;
  }
}

// Keep the preference itself, not the value shrunk to fit this pool.
export function preferredChoice(
  setup: RememberedChoice,
  picked: {
    countChoice?: CountChoice;
    countText?: string;
    timeChoice?: TimeChoice;
    minutesText?: string;
  },
  remembered: RememberedChoice | null,
): RememberedChoice {
  return {
    count:
      (picked.countChoice ?? picked.countText)
        ? setup.count
        : (remembered?.count ?? 10),
    time:
      (picked.timeChoice ?? picked.minutesText)
        ? setup.time
        : (remembered?.time ?? 'pace'),
  };
}

export function describePractice(
  count: number,
  time: PracticeSetup['time'],
  pace: number | null,
): string {
  const questions = `${count} ${count === 1 ? 'question' : 'questions'}`;
  const seconds = practiceDurationSeconds(time, count, pace);
  if (seconds === null) return `${questions}, no time limit`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  const about = time === 'pace' ? 'about ' : '';
  return `${questions}, ${about}${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

// A typed field is filled when first opened, never over what is already there.
export function pickCount(
  countChoice: CountChoice,
  shown: { countChoice: CountChoice; countText: string },
  pool: number,
): { countChoice: CountChoice; countText?: string } {
  if (countChoice !== 'custom' || shown.countChoice === 'custom' || !pool)
    return { countChoice };
  return { countChoice, countText: String(Number(shown.countChoice) || pool) };
}

export function pickTime(
  timeChoice: TimeChoice,
  shown: { timeChoice: TimeChoice; minutesText: string },
  count: number,
  pace: number | null,
): { timeChoice: TimeChoice; minutesText?: string } {
  if (timeChoice !== 'custom' || shown.minutesText) return { timeChoice };
  // Start from the exam pace, or a minute a question without one.
  const minutes = Math.round((count * (pace ?? 60)) / 60);
  return {
    timeChoice,
    minutesText: String(Math.min(MAX_PRACTICE_MINUTES, Math.max(1, minutes))),
  };
}

function passes(check: () => unknown): boolean {
  try {
    check();
    return true;
  } catch (error) {
    if (!(error instanceof PracticeValidationError)) throw error;
    return false;
  }
}

type ShownChoices = {
  countChoice: CountChoice;
  countText: string;
  timeChoice: TimeChoice;
  minutesText: string;
};

// Written out so the form can read any field before checking which case it has.
export type SetupForm = ShownChoices &
  (
    | {
        readonly invalid: 'sections' | 'count' | 'minutes';
        readonly error: string;
        readonly setup?: undefined;
        readonly total?: undefined;
        readonly summary?: undefined;
      }
    | {
        readonly setup: PracticeSetup;
        readonly total: number;
        readonly summary: string;
        readonly invalid?: undefined;
        readonly error?: undefined;
      }
  );

/** What the form shows: the user's picks over the remembered ones. */
export function resolveSetupForm({
  sections,
  pool,
  paceSeconds,
  remembered,
  countChoice,
  countText,
  timeChoice,
  minutesText,
}: {
  sections: string[];
  pool: number;
  paceSeconds: number | null;
  remembered?: RememberedChoice | null;
  countChoice?: CountChoice;
  countText?: string;
  timeChoice?: TimeChoice;
  minutesText?: string;
}): SetupForm {
  const count = remembered?.count ?? 10;
  const time = remembered?.time ?? 'pace';
  const preset = count === 'all' || COUNT_PRESETS.some((n) => n === count);
  let shownCount =
    countChoice ?? (preset ? (String(count) as CountChoice) : 'custom');
  const text = countText ?? (shownCount === 'custom' ? String(count) : '');
  // Only what the user typed is an error; anything else shrinks to the pool.
  const typed =
    shownCount === 'custom' && (countChoice ?? countText) !== undefined;
  const wanted = Number(shownCount === 'custom' ? text : shownCount);
  if (!typed && wanted > pool) shownCount = 'all';
  let shownTime =
    timeChoice ?? (typeof time === 'number' ? 'custom' : (time as TimeChoice));
  if (shownTime === 'pace' && paceSeconds === null) shownTime = 'none';
  const minutes = minutesText ?? (typeof time === 'number' ? String(time) : '');
  const shown = {
    countChoice: shownCount,
    countText: text,
    timeChoice: shownTime,
    minutesText: minutes,
  };
  const wantedCount =
    shownCount === 'all'
      ? 'all'
      : Number(shownCount === 'custom' ? text : shownCount);
  const wantedTime = shownTime === 'custom' ? Number(minutes) : shownTime;
  // The shared rules decide what is valid; the wording here is for students.
  const countOk = () =>
    checkPracticeCount(
      parsePracticeSetup({ sections, count: wantedCount, time: 'none' }).count,
      pool,
    );
  const timeOk = () =>
    parsePracticeSetup({ sections, count: 'all', time: wantedTime });
  const problem = (invalid: 'sections' | 'count' | 'minutes', error: string) =>
    ({ ...shown, invalid, error }) as const;
  if (!sections.length)
    return problem('sections', 'Tick at least one section.');
  if (!passes(countOk))
    return problem('count', `Type a number of questions from 1 to ${pool}.`);
  if (!passes(timeOk))
    return problem(
      'minutes',
      `Type minutes from 1 to ${MAX_PRACTICE_MINUTES}.`,
    );
  const setup = parsePracticeSetup({
    sections,
    count: wantedCount,
    time: wantedTime,
  });
  const total = setup.count === 'all' ? pool : setup.count;
  return {
    ...shown,
    setup,
    total,
    summary: describePractice(total, setup.time, paceSeconds),
  };
}
