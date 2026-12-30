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
  /** Full paper, Section: names, Retry or Mistakes. */
  typeLabel: string;
  set: { examKey: string; setSlug: string; title: string };
  score: HistoryScore | null;
}

/** Unfinished attempts first; each group keeps the newest-first order. */
export function groupAttempts(attempts: readonly HistoryAttempt[]) {
  const finished = (attempt: HistoryAttempt) => attempt.status === 'finalized';
  return [
    { heading: 'In progress', attempts: attempts.filter((a) => !finished(a)) },
    { heading: 'Finished', attempts: attempts.filter(finished) },
  ].filter((group) => group.attempts.length > 0);
}

/** null for count-only scores, which have no marks to take a share of. */
export function scorePercent({
  overallMarksScaled,
  maxMarksScaled,
}: HistoryScore): number | null {
  return overallMarksScaled == null || !maxMarksScaled
    ? null
    : Math.round((overallMarksScaled / maxMarksScaled) * 100);
}

/** "1h 58m", "18m" or "45s", for reading rather than a running clock. */
export function formatTimeTaken(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [hours && `${hours}h`, minutes && `${minutes}m`]
    .filter(Boolean)
    .join(' ');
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
