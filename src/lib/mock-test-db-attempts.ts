import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { publishPendingOutbox, recordSyncOutbox } from './sync-outbox.js';
import {
  buildGroupWindows,
  defaultMockTestRuleRegistry,
  formatScaledMarks,
  scoreQuestionsWithRule,
  type ExamRuleVersion,
  type TimedGroupWindow,
} from './mock-test-rules.js';
import {
  PRACTICE_SLUG,
  pickPracticeQuestions,
  practiceDurationSeconds,
  practicePace,
  PracticeValidationError,
  type PracticeSetup,
} from './mock-practice.js';
import { pickSafeOptionalDiagramFields } from './mock-test-diagrams.js';
import {
  formatMockTestLabel,
  gradeQuestionList,
  isMultiSelectQuestion,
  isNatQuestion,
  MockTestValidationError,
  resolveQuestionType,
  type AnswerMatchMode,
  type ClientMockTestSet,
  type MockQuestionType,
  type MockTestAnswer,
  validateMockTestAnswer,
  type MockTestExamCatalogueItem,
  type MockTestExamPageData,
  type MockTestGradeResult,
  type MockTestSectionSummary,
  type MockTestSourcePaperSummary,
  type MockTestTopicSummary,
} from './mock-tests.js';

interface DbMockTestOption {
  id: string;
  text: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
}

interface DbMockTestStoredQuestion {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  officialQuestionId: string | null;
  questionType: MockQuestionType;
  sectionId: string;
  topicId: string;
  language: string;
  prompt: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  options: DbMockTestOption[];
  correctOptionId: string;
  correctOptionIds?: string[];
  answerMatchMode?: AnswerMatchMode;
  natMin?: number | null;
  natMax?: number | null;
  explanation: string;
  answerSource: 'derived' | 'official_provisional' | 'official_final';
}

const EXAM_CATALOGUE_METADATA: Readonly<
  Record<
    string,
    {
      groupId: string;
      groupLabel: string;
      examKey: string;
      examName: string;
      examFullName: string;
      stageLabel: string;
      paperTypeLabel: string;
      latestCycleYear: number;
      verificationStatus: 'pending' | 'verified';
    }
  >
> = {
  'ssc-cgl': {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    examFullName:
      'Staff Selection Commission Combined Graduate Level Examination',
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    latestCycleYear: 2025,
    verificationStatus: 'verified',
  },
  'upsc-epfo': {
    groupId: 'upsc',
    groupLabel: 'UPSC',
    examKey: 'upsc-epfo',
    examName: 'UPSC EPFO',
    examFullName:
      'UPSC EPFO Enforcement Officer / Accounts Officer & APFC Recruitment Test',
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'General Ability Test',
    latestCycleYear: 2025,
    verificationStatus: 'verified',
  },
  'gate-ee': {
    groupId: 'gate',
    groupLabel: 'GATE',
    examKey: 'gate-ee',
    examName: 'GATE Electrical (EE)',
    examFullName:
      'Graduate Aptitude Test in Engineering — Electrical Engineering (EE)',
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    latestCycleYear: 2026,
    verificationStatus: 'pending',
  },
  'rrb-ntpc-graduate': {
    groupId: 'rrb',
    groupLabel: 'RRB',
    examKey: 'rrb-ntpc-graduate',
    examName: 'RRB NTPC Graduate',
    examFullName:
      'Railway Recruitment Board Non-Technical Popular Categories — Graduate Level (CEN 06/2025)',
    stageLabel: 'CBT-1',
    paperTypeLabel: 'CBT-1',
    latestCycleYear: 2025,
    verificationStatus: 'pending',
  },
  'ssc-gd': {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-gd',
    examName: 'SSC GD Constable',
    examFullName:
      'SSC Constable (GD) in CAPFs, NIA, SSF and Rifleman (GD) in Assam Rifles',
    stageLabel: 'CBT',
    paperTypeLabel: 'Paper 1',
    latestCycleYear: 2025,
    verificationStatus: 'verified',
  },
};

const SET_SOURCE_METADATA: Readonly<
  Record<
    string,
    {
      examCycleYear: number;
      stageLabel: string;
      paperTypeLabel: string;
      sittingDate: string | null;
      shift: string | null;
      verificationStatus: 'pending' | 'verified';
    }
  >
> = {
  'ssc-cgl:2024-tier-2-paper-1': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-20',
    shift: null,
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-02': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-02',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-03': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-03',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-06': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-06',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-07': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-07',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2023-tier-2-paper-1-2023-10-26': {
    examCycleYear: 2023,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-10-26',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2024-tier-2-paper-1-2025-01-18': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-18',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2024-tier-2-paper-1-2025-01-20': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-20',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2025-tier-2-paper-1-2026-01-19': {
    examCycleYear: 2025,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2026-01-19',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'upsc-epfo:2023-eo-ao': {
    examCycleYear: 2023,
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'EO / AO',
    sittingDate: '2023-07-02',
    shift: 'Series A',
    verificationStatus: 'verified',
  },
  'upsc-epfo:2023-apfc': {
    examCycleYear: 2023,
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'APFC',
    sittingDate: '2023-07-02',
    shift: 'Series A',
    verificationStatus: 'verified',
  },
  'upsc-epfo:2025-eo-ao-apfc': {
    examCycleYear: 2025,
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'Combined EO/AO & APFC',
    sittingDate: '2025-11-30',
    shift: 'Series A',
    verificationStatus: 'pending',
  },
  'gate-ee:2026': {
    examCycleYear: 2026,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2026-02-07',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2025': {
    examCycleYear: 2025,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2025-02-02',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2024': {
    examCycleYear: 2024,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2024-02-11',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2023': {
    examCycleYear: 2023,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2023-02-05',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2020': {
    examCycleYear: 2020,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2020-02-08',
    shift: '09:30-12:30',
    verificationStatus: 'verified',
  },
  'rrb-ntpc-graduate:2025-cbt1-16mar-9am': {
    examCycleYear: 2025,
    stageLabel: 'CBT-1',
    paperTypeLabel: 'CBT-1',
    sittingDate: '2026-03-16',
    shift: '09:00-10:30',
    verificationStatus: 'pending',
  },
  'ssc-gd:2025-cbt-paper-1-2025-02-07-shift-1': {
    examCycleYear: 2025,
    stageLabel: 'CBT',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-02-07',
    shift: 'Shift 1',
    verificationStatus: 'verified',
  },
};

export const MOCK_TEST_OWNER_COOKIE = 'hodivo_mock_owner';

export function readMockTestOwnerToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [rawName, ...rest] = part.trim().split('=');
    if (rawName === MOCK_TEST_OWNER_COOKIE) {
      const value = rest.join('=').trim();
      return value.length > 0 ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export function createMockTestOwnerToken(): string {
  return crypto.randomUUID();
}

function sanitizeOption(opt: DbMockTestOption): DbMockTestOption {
  return {
    id: opt.id,
    text: opt.text,
    ...pickSafeOptionalDiagramFields(opt),
  };
}

export function toStoredQuestion(row: {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  section: string;
  topic: string;
  language: string;
  questionType?: string | null;
  prompt: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  options: unknown;
  correctOptionId: string;
  correctOptionIds?: string[];
  answerMatchMode?: string;
  natMin?: number | null;
  natMax?: number | null;
  explanation: string;
  answerSource: string;
}): DbMockTestStoredQuestion {
  const questionType = resolveQuestionType(row);
  if (questionType === 'nat') {
    return {
      id: row.id,
      sourcePaperId: row.sourcePaperId,
      sourceQuestionNumber: row.sourceQuestionNumber,
      officialQuestionId: null,
      questionType: 'nat',
      sectionId: row.section,
      topicId: row.topic,
      language: row.language,
      prompt: row.prompt,
      ...pickSafeOptionalDiagramFields(row),
      options: [],
      correctOptionId: '',
      ...(typeof row.natMin === 'number' && Number.isFinite(row.natMin)
        ? { natMin: row.natMin }
        : {}),
      ...(typeof row.natMax === 'number' && Number.isFinite(row.natMax)
        ? { natMax: row.natMax }
        : {}),
      explanation: row.explanation,
      answerSource:
        row.answerSource as DbMockTestStoredQuestion['answerSource'],
    };
  }
  return {
    id: row.id,
    sourcePaperId: row.sourcePaperId,
    sourceQuestionNumber: row.sourceQuestionNumber,
    officialQuestionId: null,
    questionType,
    sectionId: row.section,
    topicId: row.topic,
    language: row.language,
    prompt: row.prompt,
    ...pickSafeOptionalDiagramFields(row),
    options: (row.options as DbMockTestOption[]).map(sanitizeOption),
    correctOptionId: row.correctOptionId,
    correctOptionIds: row.correctOptionIds,
    ...(row.answerMatchMode === 'any' || row.answerMatchMode === 'exact'
      ? { answerMatchMode: row.answerMatchMode }
      : {}),
    explanation: row.explanation,
    answerSource: row.answerSource as DbMockTestStoredQuestion['answerSource'],
  };
}

export interface SanitizedMockQuestion {
  allowsMultiple?: boolean;
  questionType?: MockQuestionType;
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  sectionId: string;
  sectionLabel: string;
  topicId: string;
  topicLabel: string;
  language: string;
  prompt: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  options: DbMockTestOption[];
  answerSource: 'derived' | 'official_provisional' | 'official_final';
}

export function toSanitizedQuestion(
  q: DbMockTestStoredQuestion,
): SanitizedMockQuestion {
  if (isNatQuestion(q)) {
    return {
      questionType: 'nat',
      id: q.id,
      sourcePaperId: q.sourcePaperId,
      sourceQuestionNumber: q.sourceQuestionNumber,
      sectionId: q.sectionId,
      sectionLabel: formatMockTestLabel(q.sectionId),
      topicId: q.topicId,
      topicLabel: formatMockTestLabel(q.topicId),
      language: q.language,
      prompt: q.prompt,
      ...pickSafeOptionalDiagramFields(q),
      options: [],
      answerSource: q.answerSource,
    };
  }
  return {
    id: q.id,
    sourcePaperId: q.sourcePaperId,
    sourceQuestionNumber: q.sourceQuestionNumber,
    sectionId: q.sectionId,
    sectionLabel: formatMockTestLabel(q.sectionId),
    topicId: q.topicId,
    topicLabel: formatMockTestLabel(q.topicId),
    language: q.language,
    prompt: q.prompt,
    ...pickSafeOptionalDiagramFields(q),
    options: q.options.map(sanitizeOption),
    ...(isMultiSelectQuestion(q) ? { allowsMultiple: true } : {}),
    answerSource: q.answerSource,
  };
}

export async function resolveDbSetQuestions(
  database: PrismaClient,
  examKey: string,
  setSlug: string,
) {
  const exactSet =
    setSlug === PRACTICE_SLUG
      ? null
      : await database.mockTestSet.findUnique({
          where: {
            examKey_setSlug: {
              examKey,
              setSlug,
            },
          },
        });

  if (exactSet) {
    const setQuestionIds = exactSet.questionIds as string[];
    const rows = await database.mockQuestion.findMany({
      where: { id: { in: setQuestionIds } },
    });
    const byId = new Map(rows.map((row) => [row.id, toStoredQuestion(row)]));
    const ordered = setQuestionIds
      .map((id) => byId.get(id))
      .filter((q): q is DbMockTestStoredQuestion => Boolean(q));
    return ordered.length > 0
      ? {
          baseSet: exactSet,
          questions: ordered,
          isTimedSet: Boolean(!exactSet.isCountOnly && exactSet.ruleVersionId),
        }
      : null;
  }

  let filter: { section: string; topic?: string } | null = null;
  if (setSlug.startsWith('section-')) {
    const sectionId = setSlug.slice('section-'.length);
    if (!sectionId) return null;
    filter = { section: sectionId };
  } else if (setSlug.startsWith('topic-')) {
    const rest = setSlug.slice('topic-'.length);
    const sepIndex = rest.indexOf('--');
    if (sepIndex <= 0) return null;
    const sectionId = rest.slice(0, sepIndex);
    const topicId = rest.slice(sepIndex + 2);
    if (!topicId) return null;
    filter = { section: sectionId, topic: topicId };
  } else if (setSlug !== PRACTICE_SLUG) {
    return null;
  }

  const allSets = await database.mockTestSet.findMany({
    where: { examKey },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const baseSet = allSets[0];
  if (!baseSet) return null;

  // Aggregate across every set for this exam so section/topic counts and attempts stay 1:1.
  const allIds = Array.from(
    new Set(allSets.flatMap((s) => s.questionIds as string[])),
  );
  if (allIds.length === 0) return null;

  const rows = await database.mockQuestion.findMany({
    where: {
      id: { in: allIds },
      ...filter,
    },
  });
  const byId = new Map(rows.map((row) => [row.id, toStoredQuestion(row)]));
  const ordered = allIds
    .map((id) => byId.get(id))
    .filter((q): q is DbMockTestStoredQuestion => Boolean(q));

  return ordered.length > 0
    ? { baseSet, questions: ordered, isTimedSet: false }
    : null;
}

function parseExamRule(
  row: { config: unknown } | null | undefined,
): ExamRuleVersion | null {
  if (!row || !row.config || typeof row.config !== 'object') return null;
  const cfg = row.config as ExamRuleVersion;
  if (!cfg.id || !Array.isArray(cfg.sections)) return null;
  return cfg;
}

function filterOpenAnswers(
  snapshots: readonly DbMockTestStoredQuestion[],
  incoming: Readonly<Record<string, MockTestAnswer>>,
  groupWindows: readonly TimedGroupWindow[],
  atMs: number,
): Record<string, MockTestAnswer> {
  if (groupWindows.length === 0) return { ...incoming };
  const sectionByQuestionId = new Map(
    snapshots.map((q) => [q.id, q.sectionId]),
  );
  const filtered: Record<string, MockTestAnswer> = {};
  for (const [questionId, optionId] of Object.entries(incoming)) {
    const sectionId = sectionByQuestionId.get(questionId);
    if (!sectionId) continue;
    const win = groupWindows.find((g) => g.sectionIds.includes(sectionId));
    if (!win || (atMs >= win.opensAtMs && atMs < win.closesAtMs)) {
      filtered[questionId] = optionId;
    }
  }
  return filtered;
}

export function formatRuleMarkingLabel(
  rule: ExamRuleVersion | null,
): string | null {
  if (!rule) return null;
  const plus = formatScaledMarks(rule.correctAwardScaled, rule.markingScale);
  const minus = formatScaledMarks(
    rule.incorrectPenaltyScaled,
    rule.markingScale,
  );
  const marks = `+${plus}/−${minus}`;
  const isWeighted = Boolean(rule.questionWeights || rule.questionWeightRanges);
  if (!isWeighted) {
    return marks;
  }
  const hasZeroNatOrMsqPenalty =
    rule.natIncorrectPenaltyScaled === 0 ||
    rule.multiSelectIncorrectPenaltyScaled === 0;
  const rangeWeights = rule.questionWeightRanges
    ? Array.from(new Set(rule.questionWeightRanges.map((r) => r.weight))).sort(
        (a, b) => a - b,
      )
    : [];
  const schemeParts: string[] = [];
  if (rangeWeights.length > 0) {
    schemeParts.push(`${rangeWeights.join('/')}-mark scheme`);
  }
  if (hasZeroNatOrMsqPenalty) {
    schemeParts.push('0 penalty for NAT/MSQ');
  }
  if (schemeParts.length > 0) {
    return `${marks} per mark of question weight (${schemeParts.join('; ')})`;
  }
  return `${marks} per mark of question weight`;
}

export function formatRulePreviewNote(rule: ExamRuleVersion | null): string {
  if (!rule) {
    return 'Untimed practice with official final keys.';
  }
  if (rule.questionWeights || rule.questionWeightRanges) {
    if (
      rule.natIncorrectPenaltyScaled === 0 ||
      rule.multiSelectIncorrectPenaltyScaled === 0
    ) {
      return 'Timed practice with 1/2-mark question weighting (0 negative marking for NAT/MSQ).';
    }
    return 'Timed practice with marking weighted by question.';
  }
  return 'Timed paper with official marking rules and server-enforced section timers.';
}

function practiceTitle(
  examKey: string,
  slug: string,
  questions: readonly { sectionId: string }[],
) {
  const examName =
    EXAM_CATALOGUE_METADATA[examKey]?.examName ?? formatMockTestLabel(examKey);
  const count = questions.length;
  const label =
    slug === PRACTICE_SLUG
      ? [...new Set(questions.map((q) => formatMockTestLabel(q.sectionId)))]
          .sort()
          .join(', ')
      : formatMockTestLabel(
          slug.startsWith('section-')
            ? slug.slice('section-'.length)
            : slug.slice(slug.indexOf('--') + 2),
        );
  return `${examName} · ${label} (${count} ${count === 1 ? 'question' : 'questions'})`;
}

function attemptSet({
  set,
  practiceSlug,
  questionSnapshots,
}: {
  set: { examKey: string; setSlug: string; title: string };
  practiceSlug: string | null;
  questionSnapshots: Prisma.JsonValue;
}) {
  const { examKey, setSlug, title } = set;
  return practiceSlug
    ? {
        examKey,
        setSlug: practiceSlug,
        title: practiceTitle(
          examKey,
          practiceSlug,
          questionSnapshots as unknown as DbMockTestStoredQuestion[],
        ),
      }
    : { examKey, setSlug, title };
}

function attemptTiming(attempt: {
  ruleVersion: { config: unknown } | null;
  priorAttemptId: string | null;
  createdAt: Date;
  durationSeconds: number | null;
}) {
  const rule =
    attempt.priorAttemptId === null ? parseExamRule(attempt.ruleVersion) : null;
  const startedAtMs = attempt.createdAt.getTime();
  const groupWindows =
    attempt.durationSeconds == null ? buildGroupWindows(rule, startedAtMs) : [];
  const overallDurationSeconds =
    attempt.durationSeconds ?? rule?.overallDurationSeconds ?? null;
  const deadlineAtMs =
    groupWindows.at(-1)?.closesAtMs ??
    (overallDurationSeconds !== null && overallDurationSeconds > 0
      ? startedAtMs + overallDurationSeconds * 1000
      : null);
  return { rule, groupWindows, deadlineAtMs, overallDurationSeconds };
}

export function createMockTestDbAttemptStore(
  database: PrismaClient = prisma,
  options?: { now?: () => number; readDatabase?: PrismaClient },
) {
  const now = options?.now ?? (() => Date.now());

  const publishAttempts = () =>
    publishPendingOutbox({
      database,
      entityTypes: ['MOCK_TEST_ATTEMPT'],
    }).catch(() => undefined);

  return {
    async listAttempts(ownerToken: string) {
      const attempts = await database.mockTestAttempt.findMany({
        where: { ownerToken },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: 50,
        select: {
          id: true,
          status: true,
          updatedAt: true,
          practiceSlug: true,
          set: { select: { examKey: true, setSlug: true, title: true } },
        },
      });
      // Snapshots are large; only practice sessions need them for their title.
      const practice = attempts.filter((a) => a.practiceSlug);
      const snapshots = new Map(
        practice.length
          ? (
              await database.mockTestAttempt.findMany({
                where: { id: { in: practice.map((a) => a.id) } },
                select: { id: true, questionSnapshots: true },
              })
            ).map((row) => [row.id, row.questionSnapshots])
          : [],
      );
      return attempts.map(({ id, status, updatedAt, ...attempt }) => ({
        id,
        status,
        updatedAt,
        set: attemptSet({
          ...attempt,
          questionSnapshots: snapshots.get(id) ?? [],
        }),
      }));
    },

    async startAttempt(input: {
      examKey: string;
      setSlug: string;
      ownerToken: string;
      setup?: PracticeSetup;
    }) {
      const { examKey, setSlug, ownerToken, setup } = input;
      const topic = setSlug.startsWith('topic-');
      if (
        setup &&
        !topic &&
        !setSlug.startsWith('section-') &&
        setSlug !== PRACTICE_SLUG
      ) {
        throw new PracticeValidationError(
          'Choose a section or topic for practice.',
        );
      }
      if (!setup && setSlug === PRACTICE_SLUG)
        throw new PracticeValidationError('Choose practice settings.');
      // A practice pool is the whole exam, so it is read from the replica.
      const resolved = await resolveDbSetQuestions(
        setup ? (options?.readDatabase ?? database) : database,
        examKey,
        setup && !topic ? PRACTICE_SLUG : setSlug,
      );
      if (!resolved) return null;

      let orderedQuestions = resolved.questions;
      const paceRule = defaultMockTestRuleRegistry.latestVerified(examKey);
      let durationSeconds = null;
      if (setup) {
        const previous = await (
          options?.readDatabase ?? database
        ).mockTestAttempt.findMany({
          where: { ownerToken, set: { examKey } },
          select: { selections: true },
        });
        const seen = new Set<string>();
        for (const attempt of previous) {
          for (const [id, value] of Object.entries(
            attempt.selections as Record<string, MockTestAnswer>,
          )) {
            if (value?.length) seen.add(id);
          }
        }
        orderedQuestions = pickPracticeQuestions(orderedQuestions, setup, seen);
        durationSeconds = practiceDurationSeconds(
          setup.time,
          orderedQuestions.length,
          practicePace(paceRule),
        );
      }

      const targetQuestionIds = orderedQuestions.map((q) => q.id);
      const ruleRow =
        !setup && resolved.isTimedSet && resolved.baseSet.ruleVersionId
          ? await database.examRuleVersion.findUnique({
              where: { id: resolved.baseSet.ruleVersionId },
              select: { config: true },
            })
          : null;
      const startedAtMs = now();
      const { rule, groupWindows, deadlineAtMs, overallDurationSeconds } =
        attemptTiming({
          createdAt: new Date(startedAtMs),
          ruleVersion: ruleRow,
          priorAttemptId: null,
          durationSeconds,
        });
      const created = await database.$transaction(async (tx) => {
        const attempt = await tx.mockTestAttempt.create({
          data: {
            setId: resolved.baseSet.id,
            // A topic keeps its own slug so history and titles keep the topic.
            practiceSlug:
              setup && !topic
                ? PRACTICE_SLUG
                : setSlug === resolved.baseSet.setSlug
                  ? null
                  : setSlug,
            durationSeconds,
            ownerToken: input.ownerToken,
            questionIds: targetQuestionIds,
            questionSnapshots:
              orderedQuestions as unknown as Prisma.InputJsonValue,
            ruleVersionId: rule?.id ?? null,
            selections: {},
            status: 'in_progress',
            createdAt: new Date(startedAtMs),
          },
        });
        await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return attempt;
      });
      await publishAttempts();

      return {
        attemptId: created.id,
        ...attemptSet({ ...created, set: resolved.baseSet }),
        questionCount: targetQuestionIds.length,
        durationSeconds: overallDurationSeconds,
        paceAvailable: practicePace(paceRule) !== null,
        questionIds: targetQuestionIds,
        questions: orderedQuestions.map(toSanitizedQuestion),
        groupWindows,
        deadlineAtMs,
        serverNowMs: startedAtMs,
        ruleLabel: rule?.version ?? null,
        overallDurationSeconds,
      };
    },

    async saveAnswer(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      questionId: string;
      optionId: MockTestAnswer;
    }): Promise<{
      acceptedAnswers: Record<string, MockTestAnswer>;
      serverNowMs: number;
    } | null> {
      const atMs = now();
      const result = await database.$transaction(async (tx) => {
        const attempt = await tx.mockTestAttempt.findUnique({
          where: { id: input.attemptId },
          include: { set: true, ruleVersion: true },
        });
        if (
          !attempt ||
          attempt.ownerToken !== input.ownerToken ||
          attempt.set.examKey !== input.examKey
        ) {
          return null;
        }
        if (attempt.status !== 'in_progress') {
          throw new MockTestValidationError(
            `Attempt "${attempt.id}" has already been finalized.`,
          );
        }
        const snapshots =
          attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
        const question = snapshots.find((q) => q.id === input.questionId);
        if (!question) {
          throw new MockTestValidationError(
            `Question "${input.questionId}" does not belong to this attempt.`,
          );
        }
        validateMockTestAnswer(question, input.optionId);

        const { groupWindows, deadlineAtMs } = attemptTiming(attempt);
        if (groupWindows.length > 0) {
          const win = groupWindows.find((g) =>
            g.sectionIds.includes(question.sectionId),
          );
          if (win) {
            if (atMs < win.opensAtMs) {
              throw new MockTestValidationError(
                `Timed group "${win.groupId}" is not open yet.`,
              );
            }
            if (atMs >= win.closesAtMs) {
              throw new MockTestValidationError(
                `Timed group "${win.groupId}" is locked after its deadline.`,
              );
            }
          }
        } else if (deadlineAtMs !== null && atMs > deadlineAtMs) {
          throw new MockTestValidationError(
            'Submission deadline for this timed attempt has passed.',
          );
        }

        const acceptedAnswers: Record<string, MockTestAnswer> = {
          ...(attempt.selections as Record<string, MockTestAnswer>),
          [input.questionId]: input.optionId,
        };
        const updated = await tx.mockTestAttempt.updateMany({
          where: { id: attempt.id, status: 'in_progress' },
          data: { selections: acceptedAnswers },
        });
        if (!updated.count) return null;
        await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return { acceptedAnswers, serverNowMs: atMs };
      });
      if (result) await publishAttempts();
      return result;
    },

    async resumeAttempt(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
    }) {
      const attempt = await database.mockTestAttempt.findUnique({
        where: { id: input.attemptId },
        include: { set: true, ruleVersion: true },
      });
      if (
        !attempt ||
        attempt.ownerToken !== input.ownerToken ||
        attempt.set.examKey !== input.examKey
      ) {
        return null;
      }
      const snapshots =
        attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const { groupWindows, deadlineAtMs, overallDurationSeconds } =
        attemptTiming(attempt);
      return {
        attemptId: attempt.id,
        ...attemptSet(attempt),
        isRetry: Boolean(attempt.priorAttemptId),
        questionCount: snapshots.length,
        durationSeconds: overallDurationSeconds,
        paceAvailable:
          practicePace(
            defaultMockTestRuleRegistry.latestVerified(input.examKey),
          ) !== null,
        questionIds: attempt.questionIds as string[],
        questions: snapshots.map(toSanitizedQuestion),
        selections: attempt.selections as Record<string, MockTestAnswer>,
        status: attempt.status,
        result:
          attempt.status === 'finalized'
            ? (attempt.result as MockTestGradeResult | null)
            : null,
        groupWindows,
        deadlineAtMs,
        serverNowMs: now(),
        overallDurationSeconds,
      };
    },

    async getAttemptForOwner(attemptId: string, ownerToken: string) {
      const attempt = await database.mockTestAttempt.findUnique({
        where: { id: attemptId },
        include: { set: true },
      });
      if (!attempt || attempt.ownerToken !== ownerToken) {
        return null;
      }
      return attempt;
    },

    async submitAttempt(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      setSlug: string;
      answers: Record<string, MockTestAnswer>;
    }): Promise<MockTestGradeResult | null> {
      const attempt = await database.mockTestAttempt.findUnique({
        where: { id: input.attemptId },
        include: { set: true, ruleVersion: true },
      });

      if (
        !attempt ||
        attempt.ownerToken !== input.ownerToken ||
        attempt.set.examKey !== input.examKey
      ) {
        return null;
      }

      if (attempt.status === 'finalized' && attempt.result) {
        return attempt.result as unknown as MockTestGradeResult;
      }

      const snapshots =
        attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const { rule, groupWindows, deadlineAtMs } = attemptTiming(attempt);
      const storedSelections =
        (attempt.selections as Record<string, MockTestAnswer>) ?? {};
      const atMs = now();
      const allowIncomingOverall =
        groupWindows.length > 0 ||
        deadlineAtMs === null ||
        atMs <= deadlineAtMs + 5000;
      const openIncoming = allowIncomingOverall
        ? filterOpenAnswers(snapshots, input.answers, groupWindows, atMs)
        : {};
      const finalAnswers: Record<string, MockTestAnswer> = {
        ...storedSelections,
        ...openIncoming,
      };

      const graded = rule
        ? scoreQuestionsWithRule(snapshots, finalAnswers, rule)
        : gradeQuestionList(snapshots, finalAnswers);
      const result: MockTestGradeResult = {
        ...attemptSet(attempt),
        ...graded,
      };

      const updated = await database.$transaction(async (tx) => {
        const mutation = await tx.mockTestAttempt.updateMany({
          where: {
            id: attempt.id,
            status: 'in_progress',
          },
          data: {
            status: 'finalized',
            selections: finalAnswers,
            result: result as unknown as Prisma.InputJsonValue,
            finalizedAt: new Date(),
          },
        });

        if (mutation.count)
          await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return mutation;
      });
      if (updated.count) await publishAttempts();

      if (updated.count === 0) {
        const refetched = await database.mockTestAttempt.findUnique({
          where: { id: attempt.id },
        });
        if (refetched?.result) {
          return refetched.result as unknown as MockTestGradeResult;
        }
      }

      return result;
    },

    async startRetryFromAttempt(input: {
      priorAttemptId: string;
      ownerToken: string;
      examKey: string;
      setSlug: string;
    }): Promise<{
      attemptId: string;
      title: string;
      questionIds: string[];
    } | null> {
      const prior = await database.mockTestAttempt.findUnique({
        where: { id: input.priorAttemptId },
        include: { set: true },
      });

      if (
        !prior ||
        prior.ownerToken !== input.ownerToken ||
        prior.set.examKey !== input.examKey
      ) {
        return null;
      }

      if (prior.status !== 'finalized' || !prior.result) {
        throw new MockTestValidationError(
          'Prior attempt must be finalized before starting a retry.',
        );
      }

      const priorResult = prior.result as unknown as MockTestGradeResult;
      const retryQuestionIds = priorResult.review
        .filter(
          (item) => item.status === 'incorrect' || item.status === 'skipped',
        )
        .map((item) => item.id);

      if (retryQuestionIds.length === 0) {
        throw new MockTestValidationError(
          'No missed or skipped questions to retry.',
        );
      }

      const priorSnapshots =
        prior.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const snapshotById = new Map(priorSnapshots.map((q) => [q.id, q]));
      const retrySnapshots = retryQuestionIds
        .map((id) => snapshotById.get(id))
        .filter((q): q is DbMockTestStoredQuestion => Boolean(q));

      const created = await database.$transaction(async (tx) => {
        const attempt = await tx.mockTestAttempt.create({
          data: {
            setId: prior.setId,
            practiceSlug: prior.practiceSlug,
            ownerToken: input.ownerToken,
            questionIds: retryQuestionIds,
            questionSnapshots:
              retrySnapshots as unknown as Prisma.InputJsonValue,
            ruleVersionId: prior.ruleVersionId,
            selections: {},
            status: 'in_progress',
            priorAttemptId: prior.id,
          },
        });
        await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
        return attempt;
      });
      await publishAttempts();

      return {
        attemptId: created.id,
        title: attemptSet({ ...created, set: prior.set }).title,
        questionIds: retryQuestionIds,
      };
    },

    async getCatalogue(): Promise<MockTestExamCatalogueItem[]> {
      const sets = await database.mockTestSet.findMany({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (sets.length === 0) return [];

      const byExam = new Map<string, typeof sets>();
      for (const s of sets) {
        const list = byExam.get(s.examKey) ?? [];
        list.push(s);
        byExam.set(s.examKey, list);
      }

      const allUniqueIds = Array.from(
        new Set(sets.flatMap((s) => s.questionIds as string[])),
      );
      const existingRows =
        allUniqueIds.length > 0
          ? await database.mockQuestion.findMany({
              where: { id: { in: allUniqueIds } },
              select: { id: true },
            })
          : [];
      const existingIds = new Set(existingRows.map((row) => row.id));

      const items: MockTestExamCatalogueItem[] = [];
      for (const [examKey, examSets] of byExam.entries()) {
        const meta = EXAM_CATALOGUE_METADATA[examKey] ?? {
          groupId: 'general',
          groupLabel: 'Exams',
          examKey,
          examName: formatMockTestLabel(examKey),
          examFullName: formatMockTestLabel(examKey),
          stageLabel: 'Tier II',
          paperTypeLabel: 'Paper 1',
          latestCycleYear: 2024,
          verificationStatus: 'pending' as const,
        };
        const uniqueQuestionIds = new Set<string>();
        for (const s of examSets) {
          for (const id of s.questionIds as string[]) {
            if (existingIds.has(id)) {
              uniqueQuestionIds.add(id);
            }
          }
        }
        const questionCount = uniqueQuestionIds.size;
        if (questionCount === 0) continue;
        const latestCycleYear = Math.max(
          meta.latestCycleYear,
          ...examSets.map(
            (s) =>
              SET_SOURCE_METADATA[`${s.examKey}:${s.setSlug}`]?.examCycleYear ??
              meta.latestCycleYear,
          ),
        );
        items.push({
          groupId: meta.groupId,
          groupLabel: meta.groupLabel,
          examKey,
          examName: meta.examName,
          examFullName: meta.examFullName,
          stageLabel: meta.stageLabel,
          paperTypeLabel: meta.paperTypeLabel,
          latestCycleYear,
          questionCount,
          setCount: examSets.length,
          verificationStatus: meta.verificationStatus,
          isTimed: examSets.some(
            (s) => !s.isCountOnly && Boolean(s.ruleVersionId),
          ),
        });
      }
      return items;
    },

    async getExamPage(examKey: string): Promise<MockTestExamPageData | null> {
      const sets = await database.mockTestSet.findMany({
        where: { examKey },
        include: { ruleVersion: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (sets.length === 0) return null;

      const meta = EXAM_CATALOGUE_METADATA[examKey] ?? {
        groupId: 'general',
        groupLabel: 'Exams',
        examKey,
        examName: formatMockTestLabel(examKey),
        examFullName: formatMockTestLabel(examKey),
        stageLabel: 'Tier II',
        paperTypeLabel: 'Paper 1',
        latestCycleYear: 2024,
        verificationStatus: 'pending' as const,
      };

      const allIds = Array.from(
        new Set(sets.flatMap((s) => s.questionIds as string[])),
      );
      const rows = await database.mockQuestion.findMany({
        where: { id: { in: allIds } },
        select: {
          id: true,
          section: true,
          topic: true,
        },
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const orderedQuestions = allIds
        .map((id) => byId.get(id))
        .filter((q): q is (typeof rows)[number] => Boolean(q));

      if (orderedQuestions.length === 0) return null;

      const sectionCounts = new Map<string, number>();
      const topicCounts = new Map<
        string,
        { sectionId: string; topicId: string; count: number }
      >();

      for (const q of orderedQuestions) {
        sectionCounts.set(q.section, (sectionCounts.get(q.section) ?? 0) + 1);
        if (q.topic) {
          const key = `${q.section}--${q.topic}`;
          const prev = topicCounts.get(key);
          if (prev) {
            prev.count += 1;
          } else {
            topicCounts.set(key, {
              sectionId: q.section,
              topicId: q.topic,
              count: 1,
            });
          }
        }
      }

      const sourcePapers: MockTestSourcePaperSummary[] = sets
        .map((s) => {
          const ids = (s.questionIds as string[]).filter((id) => byId.has(id));
          const setMeta = SET_SOURCE_METADATA[`${s.examKey}:${s.setSlug}`];
          const rule = !s.isCountOnly ? parseExamRule(s.ruleVersion) : null;
          return {
            id: s.id,
            setSlug: s.setSlug,
            title: s.title,
            seoTitle: s.seoTitle ?? null,
            examCycleYear: setMeta?.examCycleYear ?? meta.latestCycleYear,
            stageLabel: setMeta?.stageLabel ?? meta.stageLabel,
            paperTypeLabel: setMeta?.paperTypeLabel ?? meta.paperTypeLabel,
            sittingDate: setMeta?.sittingDate ?? null,
            shift: setMeta?.shift ?? null,
            verificationStatus:
              setMeta?.verificationStatus ?? meta.verificationStatus,
            questionCount: ids.length,
            isTimed: Boolean(rule),
            durationSeconds: rule?.overallDurationSeconds ?? null,
            ruleLabel: rule?.version ?? null,
            markingLabel: formatRuleMarkingLabel(rule),
          };
        })
        .filter((p) => p.questionCount > 0);

      const sections: MockTestSectionSummary[] = Array.from(
        sectionCounts.entries(),
      ).map(([sectionId, questionCount]) => ({
        sectionId,
        label: formatMockTestLabel(sectionId),
        setSlug: `section-${sectionId}`,
        questionCount,
      }));

      const topics: MockTestTopicSummary[] = Array.from(
        topicCounts.values(),
      ).map(({ sectionId, topicId, count }) => ({
        sectionId,
        sectionLabel: formatMockTestLabel(sectionId),
        topicId,
        label: formatMockTestLabel(topicId),
        setSlug: `topic-${sectionId}--${topicId}`,
        questionCount: count,
      }));

      return {
        exam: {
          groupId: meta.groupId,
          groupLabel: meta.groupLabel,
          examKey: meta.examKey,
          examName: meta.examName,
          examFullName: meta.examFullName,
        },
        sourcePapers,
        sections,
        topics,
        totalQuestions: orderedQuestions.length,
      };
    },

    async getSetForClient(
      examKey: string,
      setSlug: string,
    ): Promise<ClientMockTestSet | null> {
      const resolved = await resolveDbSetQuestions(database, examKey, setSlug);
      if (!resolved || resolved.questions.length === 0) return null;

      const meta = EXAM_CATALOGUE_METADATA[examKey] ?? {
        groupId: 'general',
        groupLabel: 'Exams',
        examKey,
        examName: formatMockTestLabel(examKey),
        examFullName: formatMockTestLabel(examKey),
        stageLabel: 'Tier II',
        paperTypeLabel: 'Paper 1',
        latestCycleYear: 2024,
        verificationStatus: 'pending' as const,
      };
      const setMeta =
        SET_SOURCE_METADATA[
          `${resolved.baseSet.examKey}:${resolved.baseSet.setSlug}`
        ];

      const ruleRow =
        resolved.isTimedSet && resolved.baseSet.ruleVersionId
          ? await database.examRuleVersion.findUnique({
              where: { id: resolved.baseSet.ruleVersionId },
              select: { config: true },
            })
          : null;
      const rule = parseExamRule(ruleRow);

      let kind: ClientMockTestSet['kind'] = 'source-paper';
      let title = resolved.baseSet.title;
      if (setSlug !== resolved.baseSet.setSlug) {
        kind =
          setSlug === PRACTICE_SLUG
            ? 'practice'
            : setSlug.startsWith('section-')
              ? 'section'
              : 'topic';
        title = practiceTitle(examKey, setSlug, resolved.questions);
      }

      const timedGroups = rule?.timedGroups?.map((g) => ({
        groupId: g.groupId,
        label: g.label,
        order: g.order,
        durationSeconds: g.durationSeconds,
        sectionIds: [...g.sectionIds],
      }));

      return {
        examKey,
        examName: meta.examName,
        setSlug,
        kind,
        title,
        seoTitle:
          kind === 'source-paper' ? (resolved.baseSet.seoTitle ?? null) : null,
        stageLabel: setMeta?.stageLabel ?? meta.stageLabel,
        paperTypeLabel: setMeta?.paperTypeLabel ?? meta.paperTypeLabel,
        examCycleYear: setMeta?.examCycleYear ?? meta.latestCycleYear,
        sittingDate: setMeta?.sittingDate ?? null,
        shift: setMeta?.shift ?? null,
        verificationStatus:
          setMeta?.verificationStatus ?? meta.verificationStatus,
        previewNote: formatRulePreviewNote(rule),
        questionCount: resolved.questions.length,
        paceSeconds: practicePace(
          defaultMockTestRuleRegistry.latestVerified(examKey),
        ),
        questions: resolved.questions.map((q) => {
          if (isNatQuestion(q)) {
            return {
              questionType: 'nat' as const,
              id: q.id,
              sourcePaperId: q.sourcePaperId,
              sourceQuestionNumber: q.sourceQuestionNumber,
              sectionId: q.sectionId,
              sectionLabel: formatMockTestLabel(q.sectionId),
              topicId: q.topicId,
              topicLabel: formatMockTestLabel(q.topicId),
              prompt: q.prompt,
              ...pickSafeOptionalDiagramFields(q),
              options: [],
            };
          }
          return {
            id: q.id,
            sourcePaperId: q.sourcePaperId,
            sourceQuestionNumber: q.sourceQuestionNumber,
            sectionId: q.sectionId,
            sectionLabel: formatMockTestLabel(q.sectionId),
            topicId: q.topicId,
            topicLabel: formatMockTestLabel(q.topicId),
            prompt: q.prompt,
            ...pickSafeOptionalDiagramFields(q),
            options: q.options.map(sanitizeOption),
            ...(isMultiSelectQuestion(q) ? { allowsMultiple: true } : {}),
          };
        }),
        isTimed: Boolean(rule),
        ruleVersionId: rule?.id ?? null,
        ruleLabel: rule?.version ?? null,
        markingLabel: formatRuleMarkingLabel(rule),
        overallDurationSeconds: rule?.overallDurationSeconds ?? null,
        timedGroups,
      };
    },
  };
}

export const mockTestDbAttemptStore = createMockTestDbAttemptStore();
