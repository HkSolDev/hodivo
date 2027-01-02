// Shapes the screens share with the API. No imports: the website image copies
// this one file and none of the server code.

/** The student's "My language" choice. Each is saved and rated on its own. */
export type Language = 'en' | 'hi';

export type ExplanationContent = {
  idea: string;
  /** Absent on cards written before prompt 2, or when a picture would confuse. */
  analogy?: string;
  steps: string[];
  options: { id: string; correct: boolean; why: string }[];
  finalAnswer: string;
  remember: string;
};

export type ExplanationView = {
  id: string;
  content: ExplanationContent;
  upCount: number;
  downCount: number;
  myVote: boolean | null;
};

export type ExplainResult =
  | { status: 'ready'; explanation: ExplanationView; canAsk: boolean }
  | { status: 'writing' | 'checking' | 'unavailable' | 'diagram' | 'failed' };
