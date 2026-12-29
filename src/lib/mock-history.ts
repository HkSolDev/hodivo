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
