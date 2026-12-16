import {
  formatMockTestLabel,
  type ClientMockQuestion,
  type ClientMockTestSet,
  type StoredQuestionRecord,
} from './mock-tests.js';
import type {
  ExamRuleVersion,
  FrozenMockAttempt,
  TimedGroupWindow,
} from './mock-test-rules.js';

export const TIMED_DEMO_EXAM_KEY = 'ssc-cgl';
export const TIMED_DEMO_SET_SLUG = 'timed-demo';
export const TIMED_DEMO_TITLE = 'Timed demo · Illustrative questions';

export const TIMED_DEMO_RULE: ExamRuleVersion = {
  id: 'ssc-cgl-tier-2-paper-1-timed-demo-v1',
  examKey: TIMED_DEMO_EXAM_KEY,
  stageId: 'tier-2',
  paperTypeId: 'paper-1',
  version: '2024.1-timed-demo',
  coveredCycles: [2024],
  verificationStatus: 'verified',
  sourceUrl: null,
  sourceReference: 'Local timed demo with shortened clocks (30s / 30s / 20s)',
  overallDurationSeconds: 80,
  timedGroups: [
    {
      groupId: 'section-1',
      label: 'Section I (Maths & Reasoning)',
      order: 1,
      durationSeconds: 30,
      allowRevisit: false,
      sectionIds: ['quantitative-aptitude', 'reasoning'],
    },
    {
      groupId: 'section-2',
      label: 'Section II (English)',
      order: 2,
      durationSeconds: 30,
      allowRevisit: false,
      sectionIds: ['english'],
    },
    {
      groupId: 'section-3-ckt',
      label: 'Section III (Computer Knowledge · Qualifying)',
      order: 3,
      durationSeconds: 20,
      allowRevisit: false,
      sectionIds: ['computer-knowledge'],
    },
  ],
  sections: [
    {
      sectionId: 'quantitative-aptitude',
      label: 'Mathematical Abilities',
      timedGroupId: 'section-1',
      questionQuota: 1,
      qualifyingOnly: false,
      durationSeconds: null,
      allowRevisit: true,
    },
    {
      sectionId: 'reasoning',
      label: 'Reasoning',
      timedGroupId: 'section-1',
      questionQuota: 1,
      qualifyingOnly: false,
      durationSeconds: null,
      allowRevisit: true,
    },
    {
      sectionId: 'english',
      label: 'English',
      timedGroupId: 'section-2',
      questionQuota: 1,
      qualifyingOnly: false,
      durationSeconds: null,
      allowRevisit: true,
    },
    {
      sectionId: 'computer-knowledge',
      label: 'Computer Knowledge',
      timedGroupId: 'section-3-ckt',
      questionQuota: 1,
      qualifyingOnly: true,
      qualifyingThresholdScaled: 300,
      durationSeconds: null,
      allowRevisit: false,
    },
  ],
  markingScale: 100,
  correctAwardScaled: 300,
  incorrectPenaltyScaled: 100,
  blankAwardScaled: 0,
};

export const TIMED_DEMO_QUESTIONS: readonly StoredQuestionRecord[] = [
  {
    id: 'demo-m1',
    sourcePaperId: 'demo-paper',
    sourceQuestionNumber: 1,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'quantitative-aptitude',
    topicId: 'ratio-and-proportion',
    prompt: '[Illustrative] If a:b = 2:3 and b:c = 3:5, what is a:c?',
    options: [
      { id: 'a', text: '2:5' },
      { id: 'b', text: '5:2' },
      { id: 'c', text: '2:3' },
      { id: 'd', text: '3:5' },
    ],
    correctOptionId: 'a',
    answerSource: 'derived',
    explanation: 'Since b is 3 in both ratios, a:b:c = 2:3:5, so a:c = 2:5.',
  },
  {
    id: 'demo-r1',
    sourcePaperId: 'demo-paper',
    sourceQuestionNumber: 2,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'reasoning',
    topicId: 'ranking-and-order',
    prompt:
      '[Illustrative] A student is 4th from the top and 7th from the bottom. How many students are in the row?',
    options: [
      { id: 'a', text: '9' },
      { id: 'b', text: '10' },
      { id: 'c', text: '11' },
      { id: 'd', text: '12' },
    ],
    correctOptionId: 'b',
    answerSource: 'derived',
    explanation: '4 + 7 − 1 = 10 students.',
  },
  {
    id: 'demo-e1',
    sourcePaperId: 'demo-paper',
    sourceQuestionNumber: 3,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'english',
    topicId: 'antonyms',
    prompt: '[Illustrative] Select the ANTONYM of "Brief".',
    options: [
      { id: 'a', text: 'Short' },
      { id: 'b', text: 'Quick' },
      { id: 'c', text: 'Lengthy' },
      { id: 'd', text: 'Crisp' },
    ],
    correctOptionId: 'c',
    answerSource: 'derived',
    explanation: 'Lengthy is the opposite of brief.',
  },
  {
    id: 'demo-c1',
    sourcePaperId: 'demo-paper',
    sourceQuestionNumber: 4,
    officialQuestionId: null,
    language: 'en',
    questionType: 'single-choice',
    sectionId: 'computer-knowledge',
    topicId: 'shortcuts',
    prompt: '[Illustrative] Which shortcut copies selected text on Windows?',
    options: [
      { id: 'a', text: 'Ctrl + V' },
      { id: 'b', text: 'Ctrl + X' },
      { id: 'c', text: 'Ctrl + Z' },
      { id: 'd', text: 'Ctrl + C' },
    ],
    correctOptionId: 'd',
    answerSource: 'derived',
    explanation: 'Ctrl + C copies the selected content to the clipboard.',
  },
];

export function sanitizeQuestionsForClient(
  questions: readonly StoredQuestionRecord[],
): ClientMockQuestion[] {
  return questions.map((q) => ({
    id: q.id,
    sourcePaperId: q.sourcePaperId,
    sourceQuestionNumber: q.sourceQuestionNumber,
    sectionId: q.sectionId,
    sectionLabel: formatMockTestLabel(q.sectionId),
    topicId: q.topicId,
    topicLabel: formatMockTestLabel(q.topicId),
    prompt: q.prompt,
    options: q.options,
  }));
}

export function buildTimedDemoClientSet(
  attempt: FrozenMockAttempt,
): ClientMockTestSet {
  return {
    examKey: attempt.examKey,
    examName: 'SSC CGL',
    setSlug: attempt.setSlug,
    kind: 'source-paper',
    title: attempt.title,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    examCycleYear: 2024,
    sittingDate: null,
    shift: null,
    verificationStatus: 'verified',
    previewNote:
      'Local timed demo with illustrative questions and shortened clocks.',
    questionCount: attempt.questions.length,
    questions: sanitizeQuestionsForClient(attempt.questions),
  };
}

export interface TimedAttemptClientPayload {
  readonly attemptId: string;
  readonly set: ClientMockTestSet;
  readonly groupWindows: readonly TimedGroupWindow[];
  readonly acceptedAnswers: Readonly<Record<string, string | null>>;
  readonly serverNowMs: number;
}
