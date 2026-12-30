import { PRACTICE_SLUG, type SectionAccuracy } from './mock-practice.js';

export interface HistoryMarks {
  overallMarksScaled: number;
  maxMarksScaled: number;
  markingScale: number;
}

export interface HistoryScore {
  correct: number;
  total: number;
  elapsedSeconds: number | null;
  overallMarksScaled: number | null;
  maxMarksScaled: number | null;
  markingScale: number | null;
}

export interface HistoryAttempt {
  id: string;
  status: string;
  updatedAt: string;
  examName: string;
  set: { examKey: string; setSlug: string; title: string };
  /** Sections of a practice attempt; empty for a full paper. */
  sectionIds: string[];
  score: HistoryScore | null;
}

export interface ExamProgress {
  examKey: string;
  examName: string;
  sections: SectionAccuracy[];
  trends: {
    ruleVersionId: string;
    ruleLabel: string;
    maxMarksScaled: number;
    scores: HistoryMarks[];
  }[];
}

export interface OpenAttempt {
  id: string;
  /** null when untimed or unknown. */
  msLeft: number | null;
}

/** The list is newest first, so this is the attempt last worked on. */
export function pickOpenAttempt(
  attempts: readonly HistoryAttempt[],
  examKey: string,
  setSlug: string,
): HistoryAttempt | undefined {
  return attempts.find(
    ({ status, set, sectionIds }) =>
      status === 'in_progress' &&
      set.examKey === examKey &&
      (set.setSlug === setSlug ||
        // Section practice is saved under the shared practice slug.
        (set.setSlug === PRACTICE_SLUG &&
          sectionIds.length === 1 &&
          setSlug === `section-${sectionIds[0]}`)),
  );
}

export function resumeLabel(msLeft: number | null): string {
  if (msLeft === null) return 'Resume';
  // Opening an expired attempt submits it and shows the score.
  if (msLeft <= 0) return 'Time is up · See result';
  return `Resume (${Math.ceil(msLeft / 60_000)} min left)`;
}
