import type { SectionAccuracy } from './mock-practice.js';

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

/** Narrows the attempt list to the unfinished attempts of one set. */
export interface OpenSetFilter {
  examKey: string;
  setSlug: string;
}

export interface OpenAttempt {
  id: string;
  /** null when untimed or unknown. */
  msLeft: number | null;
}

export function resumeLabel(msLeft: number | null): string {
  if (msLeft === null) return 'Resume';
  // Opening an expired attempt submits it and shows the score.
  if (msLeft <= 0) return 'Time is up · See result';
  return `Resume (${Math.ceil(msLeft / 60_000)} min left)`;
}
