import fs from 'node:fs';
import path from 'node:path';
import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import {
  extractOptionalDiagramFields,
  type MockDiagramFields,
} from './mock-test-diagrams.js';
import {
  isText,
  paperFieldErrors,
  pickPaperFields,
  type PaperFields,
} from './mock-exam-fields.js';
import { ensureExamRow } from './mock-test-store/exam-records.js';
import { cleanMockQuestionText } from './mock-question-text.js';
import { validateSeoTitle } from './mock-test-display.js';
import { MISTAKES_SLUG, PRACTICE_SLUG } from './mock-practice.js';
import {
  resolveQuestionWeight,
  validateQuestionWeightRanges,
  type QuestionWeightRange,
} from './mock-test-rules.js';
import {
  MockTestValidationError,
  getStoredQuestionsForSet,
  resolveQuestionType,
  type AnswerMatchMode,
  type MockQuestionType,
} from './mock-tests.js';
import {
  ensureExamRule,
  isNonNegativeSafeInteger,
  isPlainObject,
  isWeightedRule,
  MockTestImportValidationError,
  runRuleTransaction,
  type RawExamRuleJson,
} from './mock-test-rule-store.js';
import { recordMockTestSetSyncOutbox } from './sync-outbox.js';

export {
  MockTestImportValidationError,
  type RawExamRuleJson,
} from './mock-test-rule-store.js';

export interface MockTestImportSummary {
  ruleId: string;
  questionIds: string[];
  setId: string;
}

export interface CuratedPaperOption {
  id: string;
  text: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
}

export interface CuratedPaperQuestion {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  sectionId: string;
  topicId: string;
  language: string;
  prompt: string;
  diagramUrl?: string | null;
  diagramSvg?: string | null;
  diagramAlt?: string | null;
  questionType?: MockQuestionType;
  natMin?: number | null;
  natMax?: number | null;
  options: CuratedPaperOption[];
  correctOptionId?: string;
  correctOptionIds?: readonly string[];
  answerMatchMode?: AnswerMatchMode;
  answerSource: string;
  explanation: string;
}

export interface CuratedPaperFixture {
  exam: {
    groupId: string;
    groupLabel: string;
    examKey: string;
    examName: string;
    examFullName?: string;
  };
  sourcePaper: {
    sourcePaperId: string;
    setSlug: string;
    title: string;
    seoTitle?: string | null;
    examCycleYear: number;
    stageId: string;
    stageLabel: string;
    paperTypeId: string;
    paperTypeLabel: string;
    sittingDate: string | null;
    shift: string | null;
    verificationStatus: string;
  };
  questionIds: string[];
  questions: CuratedPaperQuestion[];
}

export interface MultiPaperImportSummary {
  ruleId: string;
  importedSets: number;
  importedQuestions: number;
  paperSummaries: {
    sourcePaperId: string;
    setId: string;
    questionCount: number;
  }[];
}

export interface CuratedPaperImportPayload {
  rule?: RawExamRuleJson;
  paper: CuratedPaperFixture;
  mode?: 'rule-bound' | 'count-only';
  ruleVersionId?: string | null;
}

export interface CuratedPaperImportResult {
  ruleId: string | null;
  sourcePaperId: string;
  setId: string;
  questionCount: number;
  isCountOnly: boolean;
}

const SLUG_RE = /^[a-z0-9-]{1,120}$/;
const VALID_ANSWER_SOURCES = new Set([
  'derived',
  'official_provisional',
  'official_final',
]);

type PrismaTx = Prisma.TransactionClient;

export function loadVerifiedRulesFromDisk(
  rulesDir: string = path.join(process.cwd(), 'content/mock-tests/rules'),
): RawExamRuleJson[] {
  if (!fs.existsSync(rulesDir)) return [];
  const files = fs
    .readdirSync(rulesDir)
    .filter((name) => name.endsWith('.json'))
    .sort();

  return files.map((file) => {
    const rulePath = path.join(rulesDir, file);
    const raw = JSON.parse(
      fs.readFileSync(rulePath, 'utf8'),
    ) as RawExamRuleJson;
    if (
      !raw.id ||
      !raw.examKey ||
      !raw.stageId ||
      !raw.paperTypeId ||
      !raw.version ||
      !Array.isArray(raw.sections) ||
      raw.sections.length === 0
    ) {
      throw new Error(`Invalid exam rule configuration at ${rulePath}`);
    }
    return raw;
  });
}

export function loadVerifiedSscRuleFromDisk(): RawExamRuleJson {
  const rulePath = path.join(
    process.cwd(),
    'content/mock-tests/rules/ssc-cgl-tier-2-paper-1-2024-v1.json',
  );
  const raw = JSON.parse(fs.readFileSync(rulePath, 'utf8')) as RawExamRuleJson;
  if (
    !raw.id ||
    !raw.examKey ||
    !raw.stageId ||
    !raw.paperTypeId ||
    !raw.version ||
    !Array.isArray(raw.sections) ||
    raw.sections.length === 0
  ) {
    throw new Error(`Invalid exam rule configuration at ${rulePath}`);
  }
  return raw;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidQuestionType(value: unknown): value is MockQuestionType {
  return (
    value === 'single-choice' || value === 'multi-select' || value === 'nat'
  );
}

function validateQuestionList(
  questionIds: readonly string[],
  questions: readonly ({
    id: string;
    prompt: string;
    questionType?: MockQuestionType;
    natMin?: number | null;
    natMax?: number | null;
    options: readonly ({ id: string; text?: string } & MockDiagramFields)[];
    correctOptionId?: string;
    correctOptionIds?: readonly string[];
    answerMatchMode?: AnswerMatchMode;
  } & MockDiagramFields)[],
  label: string,
): void {
  const uniqueIds = new Set(questionIds);
  if (uniqueIds.size !== questionIds.length) {
    throw new Error(`Duplicate question IDs found in ${label}.`);
  }
  const seenOwnIds = new Set<string>();
  for (const question of questions) {
    if (seenOwnIds.has(question.id)) {
      throw new Error(`Duplicate question object ${question.id} in ${label}.`);
    }
    seenOwnIds.add(question.id);
    if (!question.prompt.trim()) {
      throw new Error(`Empty prompt on question ${question.id} in ${label}.`);
    }
    extractOptionalDiagramFields(question);
    if (
      question.questionType !== undefined &&
      !isValidQuestionType(question.questionType)
    ) {
      throw new Error(`Question ${question.id} has an invalid questionType.`);
    }
    if (
      question.answerMatchMode !== undefined &&
      question.answerMatchMode !== 'exact' &&
      question.answerMatchMode !== 'any'
    ) {
      throw new Error(
        `Question ${question.id} has an invalid answerMatchMode.`,
      );
    }
    if (question.questionType === 'nat') {
      if (question.options.length !== 0) {
        throw new Error(
          `NAT question ${question.id} in ${label} must not have options.`,
        );
      }
      if (question.correctOptionId !== undefined) {
        throw new Error(
          `NAT question ${question.id} in ${label} must not specify correctOptionId.`,
        );
      }
      if (question.correctOptionIds !== undefined) {
        throw new Error(
          `NAT question ${question.id} in ${label} must not specify correctOptionIds.`,
        );
      }
      if (
        question.answerMatchMode !== undefined &&
        question.answerMatchMode !== 'exact'
      ) {
        throw new Error(
          `NAT question ${question.id} in ${label} must use exact answerMatchMode.`,
        );
      }
      if (
        !isFiniteNumber(question.natMin) ||
        !isFiniteNumber(question.natMax) ||
        question.natMin > question.natMax
      ) {
        throw new Error(
          `NAT question ${question.id} in ${label} must have finite natMin <= natMax.`,
        );
      }
      continue;
    }
    if (
      (question.natMin !== undefined && question.natMin !== null) ||
      (question.natMax !== undefined && question.natMax !== null)
    ) {
      throw new Error(
        `Non-NAT question ${question.id} in ${label} must not specify natMin or natMax.`,
      );
    }
    const optionIds = new Set<string>();
    for (const opt of question.options) {
      const optDiagrams = extractOptionalDiagramFields(opt);
      if (
        (!opt.text || !opt.text.trim()) &&
        !optDiagrams.diagramUrl &&
        !optDiagrams.diagramSvg
      ) {
        throw new Error(
          `Option ${opt.id} on question ${question.id} in ${label} must have text or a diagram.`,
        );
      }
      optionIds.add(opt.id);
    }
    if (optionIds.size !== question.options.length || optionIds.size < 2) {
      throw new Error(
        `Invalid options on question ${question.id} in ${label}.`,
      );
    }
    if (question.questionType === 'multi-select') {
      if (
        question.answerMatchMode === 'any' ||
        !Array.isArray(question.correctOptionIds) ||
        question.correctOptionIds.length < 1 ||
        question.correctOptionId !== undefined
      ) {
        throw new Error(
          `Question ${question.id} has an invalid accepted answer.`,
        );
      }
    }
    if (question.answerMatchMode === 'any') {
      if (
        question.questionType !== undefined &&
        question.questionType !== 'single-choice'
      ) {
        throw new Error(
          `Question ${question.id} has an invalid answerMatchMode for questionType ${question.questionType}.`,
        );
      }
      const accepted = question.correctOptionIds;
      if (
        question.correctOptionId !== undefined ||
        !Array.isArray(accepted) ||
        accepted.length < 2 ||
        new Set(accepted).size !== accepted.length ||
        accepted.some((id) => typeof id !== 'string' || !optionIds.has(id))
      ) {
        throw new Error(
          `Question ${question.id} has an invalid accepted answer.`,
        );
      }
    } else {
      const accepted = question.correctOptionIds ?? [question.correctOptionId];
      if (
        accepted.length === 0 ||
        new Set(accepted).size !== accepted.length ||
        accepted.some((id) => typeof id !== 'string' || !optionIds.has(id)) ||
        (question.correctOptionIds !== undefined &&
          question.correctOptionId !== undefined)
      ) {
        throw new Error(
          `Question ${question.id} has an invalid accepted answer.`,
        );
      }
    }
  }
}

async function upsertMockQuestion(
  tx: PrismaTx,
  question: {
    id: string;
    sourcePaperId: string;
    sourceQuestionNumber: number;
    sectionId: string;
    topicId?: string | null;
    language: string;
    questionType?: MockQuestionType;
    natMin?: number | null;
    natMax?: number | null;
    prompt: string;
    options: readonly ({ id: string; text: string } & MockDiagramFields)[];
    correctOptionId?: string;
    correctOptionIds?: readonly string[];
    answerMatchMode?: AnswerMatchMode;
    explanation?: string | null;
    answerSource: string;
  } & MockDiagramFields,
): Promise<void> {
  const topic = question.topicId ?? 'unknown';
  const questionDiagrams = extractOptionalDiagramFields(question);
  const questionType = resolveQuestionType(question);
  const isNat = questionType === 'nat';
  const options = isNat
    ? []
    : question.options.map((opt) => ({
        id: opt.id,
        text: cleanMockQuestionText(opt.text),
        ...extractOptionalDiagramFields(opt),
      }));
  const prompt = cleanMockQuestionText(question.prompt);
  // Checked after cleaning: a text that was only a PDF label is now empty.
  const blankOption = options.some(
    (opt) => !opt.text.trim() && !opt.diagramUrl && !opt.diagramSvg,
  );
  if (!prompt.trim() || blankOption) {
    throw new MockTestImportValidationError(
      `Question ${question.id} has no text left after cleaning.`,
    );
  }
  const sharedFields = {
    sourcePaperId: question.sourcePaperId,
    sourceQuestionNumber: question.sourceQuestionNumber,
    section: question.sectionId,
    topic,
    language: question.language,
    prompt,
    diagramUrl: questionDiagrams.diagramUrl ?? null,
    diagramSvg: questionDiagrams.diagramSvg ?? null,
    diagramAlt: questionDiagrams.diagramAlt ?? null,
    options,
    correctOptionId: isNat ? '' : (question.correctOptionId ?? ''),
    correctOptionIds: isNat ? [] : [...(question.correctOptionIds ?? [])],
    answerMatchMode: isNat ? 'exact' : (question.answerMatchMode ?? 'exact'),
    questionType,
    natMin: isNat ? (question.natMin ?? null) : null,
    natMax: isNat ? (question.natMax ?? null) : null,
    explanation: cleanMockQuestionText(question.explanation ?? ''),
    answerSource: question.answerSource,
  };
  await tx.mockQuestion.upsert({
    where: { id: question.id },
    create: {
      id: question.id,
      examPaperId: null,
      ...sharedFields,
      revision: 1,
    },
    update: sharedFields,
  });
}

async function upsertRuleBoundMockTestSet(
  tx: PrismaTx,
  input: {
    examKey: string;
    setSlug: string;
    title: string;
    seoTitle?: string | null;
    questionIds: string[];
    ruleVersionId: string | null;
    paper?: PaperFields;
  },
): Promise<string> {
  validateSetSlug(input.setSlug);
  const setId = `${input.examKey}:${input.setSlug}`;
  const isCountOnly = !input.ruleVersionId;
  await tx.mockTestSet.upsert({
    where: { id: setId },
    create: {
      id: setId,
      examKey: input.examKey,
      setSlug: input.setSlug,
      title: input.title,
      seoTitle: input.seoTitle ?? null,
      questionIds: input.questionIds,
      ruleVersionId: input.ruleVersionId,
      isCountOnly,
      ...(input.paper ? { paper: { ...input.paper } } : {}),
    },
    update: {
      examKey: input.examKey,
      setSlug: input.setSlug,
      title: input.title,
      ...(input.seoTitle !== undefined ? { seoTitle: input.seoTitle } : {}),
      questionIds: input.questionIds,
      ruleVersionId: input.ruleVersionId,
      isCountOnly,
      ...(input.paper ? { paper: { ...input.paper } } : {}),
    },
  });
  if (tx.syncOutbox) {
    await recordMockTestSetSyncOutbox(tx, setId);
  }
  return setId;
}

// The exam and paper details that rows keep, checked before any write.
function validateExamAndPaper(paper: CuratedPaperFixture) {
  const { exam, sourcePaper } = paper;
  const errors = paperFieldErrors({ ...sourcePaper });
  for (const key of ['groupId', 'groupLabel', 'examName'] as const)
    if (!isText(exam[key])) errors.push(`exam.${key} is required`);
  if (exam.examFullName !== undefined && !isText(exam.examFullName))
    errors.push('exam.examFullName must be text');
  if (errors.length)
    throw new MockTestImportValidationError(`${errors.join('; ')}.`);
}

/**
 * Loads curated paper fixtures from `content/mock-tests/papers/*.json` in deterministic order.
 */
export function loadCuratedPaperFixtures(
  papersDir: string = path.join(process.cwd(), 'content/mock-tests/papers'),
): CuratedPaperFixture[] {
  if (!fs.existsSync(papersDir)) return [];
  const files = fs
    .readdirSync(papersDir)
    .filter((name) => name.endsWith('.json'))
    .sort();

  return files.map((file) => {
    const fullPath = path.join(papersDir, file);
    const parsed = JSON.parse(
      fs.readFileSync(fullPath, 'utf8'),
    ) as CuratedPaperFixture;
    if (
      !parsed?.exam?.examKey ||
      !parsed?.sourcePaper?.sourcePaperId ||
      !parsed?.sourcePaper?.setSlug ||
      !Array.isArray(parsed.questionIds) ||
      !Array.isArray(parsed.questions)
    ) {
      throw new Error(`Invalid curated paper fixture at ${fullPath}`);
    }
    return parsed;
  });
}

/**
 * Idempotently imports the verified SSC CGL rule, the 7 draft preview questions,
 * and the count-only practice set into PostgreSQL.
 */
export async function importMockTestsV0(
  database: PrismaClient,
): Promise<MockTestImportSummary> {
  const rule = loadVerifiedSscRuleFromDisk();
  const examKey = 'ssc-cgl';
  const setSlug = '2024-tier-2-paper-1';
  const fixture = getStoredQuestionsForSet(examKey, setSlug);
  if (!fixture) {
    throw new Error(`Preview fixture not found for ${examKey}/${setSlug}.`);
  }

  const questionIds = fixture.questions.map((question) => question.id);
  validateQuestionList(questionIds, fixture.questions, `${examKey}/${setSlug}`);

  await runRuleTransaction(
    database,
    async (tx) => {
      await ensureExamRule(tx, rule);
      for (const question of fixture.questions) {
        await upsertMockQuestion(tx, question);
      }
      await upsertRuleBoundMockTestSet(tx, {
        examKey,
        setSlug,
        title: fixture.title,
        questionIds,
        ruleVersionId: rule.id,
      });
    },
    { maxWait: 15_000, timeout: 30_000 },
  );

  return {
    ruleId: rule.id,
    questionIds,
    setId: `${examKey}:${setSlug}`,
  };
}

function coversCycle(rule: RawExamRuleJson, year: number): boolean {
  return Array.isArray(rule.coveredCycles) && rule.coveredCycles.includes(year);
}

/** Prefer the exact sitting. Older unweighted papers can still use the stage rule. */
export function ruleForPaper(
  rules: readonly RawExamRuleJson[],
  paper: CuratedPaperFixture,
  ruleVersionId?: string | null,
): RawExamRuleJson | undefined {
  const { stageId, paperTypeId, examCycleYear } = paper.sourcePaper;
  const candidates = rules.filter(
    (rule) =>
      rule.examKey === paper.exam.examKey &&
      rule.stageId === stageId &&
      (!ruleVersionId || rule.id === ruleVersionId),
  );
  return (
    candidates.find(
      (rule) =>
        rule.paperTypeId === paperTypeId && coversCycle(rule, examCycleYear),
    ) ?? candidates.find((rule) => !isWeightedRule(rule))
  );
}

/**
 * Rule-bound only when the exam's rule covers this sitting and every answer is
 * official; otherwise count-only. Shared by the database and HTTP importers.
 */
export function curatedPaperImportPayload(
  rule: RawExamRuleJson | undefined,
  paper: CuratedPaperFixture,
  // The HTTP importer keeps older SSC CGL sittings timed under the newest
  // unweighted rule. A weighted rule must always match the sitting.
  { unweightedBindsAnySitting = false } = {},
): CuratedPaperImportPayload {
  const ruleBound =
    rule !== undefined &&
    paper.questions.length > 0 &&
    paper.questions.every((q) => q.answerSource === 'official_final') &&
    ((unweightedBindsAnySitting && !isWeightedRule(rule)) ||
      (rule.stageId === paper.sourcePaper.stageId &&
        (!isWeightedRule(rule) ||
          rule.paperTypeId === paper.sourcePaper.paperTypeId) &&
        coversCycle(rule, paper.sourcePaper.examCycleYear)));
  return ruleBound
    ? { paper, mode: 'rule-bound', ruleVersionId: rule.id }
    : { paper, mode: 'count-only' };
}

/**
 * Idempotently imports curated paper fixtures (all or filtered by `paperIds`)
 * one paper transaction at a time into PostgreSQL.
 */
export async function importMockTestPapers(
  database: PrismaClient,
  options?: { paperIds?: readonly string[]; papersDir?: string },
): Promise<MultiPaperImportSummary> {
  const rules = loadVerifiedRulesFromDisk();
  const sscRule =
    rules.find((r) => r.examKey === 'ssc-cgl') ?? loadVerifiedSscRuleFromDisk();
  const allFixtures = loadCuratedPaperFixtures(options?.papersDir);

  let selected = allFixtures;
  if (options?.paperIds && options.paperIds.length > 0) {
    const byId = new Map(
      allFixtures.map((f) => [f.sourcePaper.sourcePaperId, f]),
    );
    selected = options.paperIds.map((id) => {
      const match = byId.get(id);
      if (!match) {
        throw new Error(`Curated paper fixture "${id}" not found.`);
      }
      return match;
    });
  }

  for (const fixture of selected) {
    validateExamAndPaper(fixture);
    validateQuestionList(
      fixture.questionIds,
      fixture.questions,
      fixture.sourcePaper.sourcePaperId,
    );
  }

  // Ensure shared rules exist before per-paper transactions.
  await runRuleTransaction(
    database,
    async (tx) => {
      const toEnsure = rules.length > 0 ? rules : [sscRule];
      for (const rule of toEnsure) {
        await ensureExamRule(tx, rule);
      }
    },
    { maxWait: 15_000 },
  );

  const paperSummaries: MultiPaperImportSummary['paperSummaries'] = [];
  let importedQuestions = 0;

  for (const fixture of selected) {
    const result = await importCuratedPaperPayload(
      database,
      curatedPaperImportPayload(ruleForPaper(rules, fixture), fixture),
    );

    importedQuestions += fixture.questions.length;
    paperSummaries.push({
      sourcePaperId: result.sourcePaperId,
      setId: result.setId,
      questionCount: result.questionCount,
    });
  }

  return {
    ruleId: sscRule.id,
    importedSets: paperSummaries.length,
    importedQuestions,
    paperSummaries,
  };
}

function validateSetSlug(slug: string) {
  if (slug === PRACTICE_SLUG || slug === MISTAKES_SLUG)
    throw new MockTestImportValidationError(
      `The setSlug "${slug}" is reserved.`,
    );
}

export function validateCuratedPaperImportPayload(
  raw: unknown,
): CuratedPaperImportPayload {
  if (!isPlainObject(raw)) {
    throw new MockTestImportValidationError(
      'Request body must be a JSON object.',
    );
  }

  let rule: RawExamRuleJson | undefined;
  if (raw.rule !== undefined) {
    if (!isPlainObject(raw.rule)) {
      throw new MockTestImportValidationError('rule must be a JSON object.');
    }
    const r = raw.rule;
    if (
      typeof r.id !== 'string' ||
      !SLUG_RE.test(r.id) ||
      typeof r.examKey !== 'string' ||
      !SLUG_RE.test(r.examKey) ||
      typeof r.stageId !== 'string' ||
      !r.stageId.trim() ||
      typeof r.paperTypeId !== 'string' ||
      !r.paperTypeId.trim() ||
      typeof r.version !== 'string' ||
      !r.version.trim() ||
      !Array.isArray(r.sections) ||
      r.sections.length === 0
    ) {
      throw new MockTestImportValidationError(
        'Invalid exam rule configuration.',
      );
    }
    if (
      r.natIncorrectPenaltyScaled !== undefined &&
      !isNonNegativeSafeInteger(r.natIncorrectPenaltyScaled)
    ) {
      throw new MockTestImportValidationError('Invalid NAT incorrect penalty.');
    }
    rule = raw.rule as RawExamRuleJson;
  }

  if (!isPlainObject(raw.paper)) {
    throw new MockTestImportValidationError('paper must be a JSON object.');
  }
  const p = raw.paper;
  if (
    !isPlainObject(p.exam) ||
    typeof p.exam.examKey !== 'string' ||
    !SLUG_RE.test(p.exam.examKey) ||
    !isPlainObject(p.sourcePaper) ||
    typeof p.sourcePaper.sourcePaperId !== 'string' ||
    !p.sourcePaper.sourcePaperId.trim() ||
    typeof p.sourcePaper.setSlug !== 'string' ||
    !SLUG_RE.test(p.sourcePaper.setSlug) ||
    typeof p.sourcePaper.title !== 'string' ||
    !p.sourcePaper.title.trim() ||
    !Array.isArray(p.questionIds) ||
    p.questionIds.length === 0 ||
    !Array.isArray(p.questions) ||
    p.questions.length === 0
  ) {
    throw new MockTestImportValidationError(
      'paper must include valid exam, sourcePaper, questionIds, and questions.',
    );
  }

  validateSetSlug(p.sourcePaper.setSlug);
  let validatedSeoTitle: string | null | undefined;
  if (p.sourcePaper.seoTitle !== undefined) {
    const seoTitleResult = validateSeoTitle(p.sourcePaper.seoTitle);
    if (!seoTitleResult.ok) {
      throw new MockTestImportValidationError(seoTitleResult.error);
    }
    validatedSeoTitle = seoTitleResult.value;
  }

  for (const id of p.questionIds) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new MockTestImportValidationError(
        'questionIds must contain non-empty strings.',
      );
    }
  }

  for (const q of p.questions) {
    if (
      !isPlainObject(q) ||
      typeof q.id !== 'string' ||
      !q.id.trim() ||
      typeof q.sourcePaperId !== 'string' ||
      !q.sourcePaperId.trim() ||
      typeof q.sourceQuestionNumber !== 'number' ||
      !Number.isInteger(q.sourceQuestionNumber) ||
      typeof q.sectionId !== 'string' ||
      !q.sectionId.trim() ||
      typeof q.language !== 'string' ||
      !q.language.trim() ||
      typeof q.prompt !== 'string' ||
      !q.prompt.trim() ||
      (q.explanation != null && typeof q.explanation !== 'string') ||
      !Array.isArray(q.options) ||
      (q.answerMatchMode !== undefined &&
        q.answerMatchMode !== 'exact' &&
        q.answerMatchMode !== 'any') ||
      typeof q.answerSource !== 'string' ||
      !VALID_ANSWER_SOURCES.has(q.answerSource)
    ) {
      throw new MockTestImportValidationError(
        'Each question must include valid id, sourcePaperId, sourceQuestionNumber, sectionId, language, prompt, options, answer, and answerSource.',
      );
    }
    if (q.questionType !== undefined && !isValidQuestionType(q.questionType)) {
      throw new MockTestImportValidationError(
        `Question ${q.id} has an invalid questionType.`,
      );
    }
    if (q.questionType === 'nat') {
      if (
        q.options.length !== 0 ||
        q.correctOptionId !== undefined ||
        q.correctOptionIds !== undefined ||
        (q.answerMatchMode !== undefined && q.answerMatchMode !== 'exact') ||
        !isFiniteNumber(q.natMin) ||
        !isFiniteNumber(q.natMax) ||
        q.natMin > q.natMax
      ) {
        throw new MockTestImportValidationError(
          `NAT question ${q.id} must have no options, no correctOptionId or correctOptionIds, exact answerMatchMode, and finite natMin <= natMax.`,
        );
      }
      continue;
    }
    if (
      (q.natMin !== undefined && q.natMin !== null) ||
      (q.natMax !== undefined && q.natMax !== null)
    ) {
      throw new MockTestImportValidationError(
        `Non-NAT question ${q.id} must not specify natMin or natMax.`,
      );
    }
    if (
      q.questionType === 'multi-select' &&
      (q.answerMatchMode === 'any' ||
        !Array.isArray(q.correctOptionIds) ||
        q.correctOptionIds.length < 1 ||
        q.correctOptionId !== undefined)
    ) {
      throw new MockTestImportValidationError(
        `Multi-select question ${q.id} must use exact answerMatchMode and specify non-empty correctOptionIds without correctOptionId.`,
      );
    }
    if (
      q.answerMatchMode === 'any' &&
      q.questionType !== undefined &&
      q.questionType !== 'single-choice'
    ) {
      throw new MockTestImportValidationError(
        `Question ${q.id} cannot combine answerMatchMode "any" with questionType "${q.questionType}".`,
      );
    }
    if (
      q.correctOptionIds === undefined
        ? typeof q.correctOptionId !== 'string'
        : !Array.isArray(q.correctOptionIds) || q.correctOptionId !== undefined
    ) {
      throw new MockTestImportValidationError(
        `Each question must include valid id, sourcePaperId, sourceQuestionNumber, sectionId, language, prompt, options, correctOptionId, and answerSource.`,
      );
    }
    for (const opt of q.options) {
      if (
        !isPlainObject(opt) ||
        typeof opt.id !== 'string' ||
        !opt.id.trim() ||
        typeof opt.text !== 'string'
      ) {
        throw new MockTestImportValidationError(
          `Invalid option entry on question ${q.id}.`,
        );
      }
    }
  }

  const mode =
    raw.mode === undefined
      ? undefined
      : raw.mode === 'rule-bound' || raw.mode === 'count-only'
        ? raw.mode
        : (() => {
            throw new MockTestImportValidationError(
              'mode must be either "rule-bound" or "count-only".',
            );
          })();

  let ruleVersionId: string | null | undefined;
  if (raw.ruleVersionId !== undefined) {
    if (
      raw.ruleVersionId !== null &&
      (typeof raw.ruleVersionId !== 'string' ||
        !SLUG_RE.test(raw.ruleVersionId))
    ) {
      throw new MockTestImportValidationError('Invalid ruleVersionId.');
    }
    ruleVersionId = raw.ruleVersionId;
  }

  const rawPaper = raw.paper as unknown as CuratedPaperFixture;
  const paper: CuratedPaperFixture =
    validatedSeoTitle === undefined
      ? rawPaper
      : {
          ...rawPaper,
          sourcePaper: {
            ...rawPaper.sourcePaper,
            seoTitle: validatedSeoTitle,
          },
        };
  validateExamAndPaper(paper);
  try {
    validateQuestionList(
      paper.questionIds,
      paper.questions,
      paper.sourcePaper.sourcePaperId,
    );
  } catch (error) {
    throw new MockTestImportValidationError(
      error instanceof Error ? error.message : 'Invalid question list.',
    );
  }

  return { rule, paper, mode, ruleVersionId };
}

/**
 * Idempotently imports one curated mock-test paper payload (with optional rule)
 * into a single PostgreSQL target.
 */
export async function importCuratedPaperPayload(
  database: PrismaClient,
  payload: CuratedPaperImportPayload,
  // A replica never makes its own exam row; the worker copies the primary's.
  { createExam = true }: { createExam?: boolean } = {},
): Promise<CuratedPaperImportResult> {
  const { paper } = payload;
  validateExamAndPaper(paper);
  validateQuestionList(
    paper.questionIds,
    paper.questions,
    paper.sourcePaper.sourcePaperId,
  );

  const ownIds = new Set(paper.questions.map((q) => q.id));
  const referencedSharedIds = paper.questionIds.filter((id) => !ownIds.has(id));
  if (referencedSharedIds.length > 0) {
    const existingShared = await database.mockQuestion.findMany({
      where: { id: { in: referencedSharedIds } },
      select: { id: true },
    });
    if (existingShared.length !== referencedSharedIds.length) {
      const foundSet = new Set(existingShared.map((r) => r.id));
      const missing = referencedSharedIds.filter((id) => !foundSet.has(id));
      throw new MockTestImportValidationError(
        `Shared question IDs missing before importing ${paper.sourcePaper.sourcePaperId}: ${missing.join(', ')}.`,
      );
    }
  }

  const isCountOnly = payload.mode === 'count-only';
  const targetRuleId = isCountOnly
    ? null
    : (payload.ruleVersionId ?? payload.rule?.id ?? null);

  if (payload.rule && targetRuleId && payload.rule.id !== targetRuleId) {
    throw new MockTestImportValidationError(
      'The supplied rule ID must match ruleVersionId.',
    );
  }

  const setId = await runRuleTransaction(
    database,
    async (tx) => {
      // Stored even for a count-only paper: practice is marked by this rule.
      if (payload.rule) {
        if (payload.rule.examKey !== paper.exam.examKey) {
          throw new MockTestImportValidationError(
            'The rule must belong to the same exam as the paper.',
          );
        }
        await ensureExamRule(tx, payload.rule);
      }
      if (targetRuleId) {
        const rule = await tx.examRuleVersion.findUnique({
          where: { id: targetRuleId },
          select: { examKey: true, config: true },
        });
        if (!rule || rule.examKey !== paper.exam.examKey) {
          throw new MockTestImportValidationError(
            'The rule must exist and belong to the same exam as the paper.',
          );
        }
        const config = rule.config;
        if (
          !isPlainObject(config) ||
          config.verificationStatus !== 'verified' ||
          config.stageId !== paper.sourcePaper.stageId
        ) {
          throw new MockTestImportValidationError(
            'The rule must be verified and match the paper stage.',
          );
        }
        if (
          isPlainObject(config) &&
          config.multiSelectIncorrectPenaltyScaled !== undefined &&
          !isNonNegativeSafeInteger(config.multiSelectIncorrectPenaltyScaled)
        ) {
          throw new MockTestImportValidationError(
            'Invalid multiple-select penalty.',
          );
        }
        if (
          isPlainObject(config) &&
          config.natIncorrectPenaltyScaled !== undefined &&
          !isNonNegativeSafeInteger(config.natIncorrectPenaltyScaled)
        ) {
          throw new MockTestImportValidationError(
            'Invalid NAT incorrect penalty.',
          );
        }
        if (isPlainObject(config)) {
          const validPositiveInt = (value: unknown): value is number =>
            typeof value === 'number' &&
            Number.isSafeInteger(value) &&
            value > 0;
          const hasValidWeightedRuleMetadata =
            validPositiveInt(config.markingScale) &&
            validPositiveInt(config.correctAwardScaled) &&
            typeof config.incorrectPenaltyScaled === 'number' &&
            Number.isSafeInteger(config.incorrectPenaltyScaled) &&
            config.incorrectPenaltyScaled >= 0 &&
            Number.isSafeInteger(config.blankAwardScaled) &&
            validPositiveInt(config.overallDurationSeconds) &&
            config.verificationStatus === 'verified' &&
            config.stageId === paper.sourcePaper.stageId &&
            config.paperTypeId === paper.sourcePaper.paperTypeId &&
            Array.isArray(config.coveredCycles) &&
            config.coveredCycles.includes(paper.sourcePaper.examCycleYear);

          if (
            config.questionWeights !== undefined &&
            config.questionWeightRanges !== undefined
          ) {
            throw new MockTestImportValidationError(
              'Weighted rules cannot define both questionWeights and questionWeightRanges.',
            );
          }

          if (config.questionWeights !== undefined) {
            const weights = config.questionWeights;
            if (
              !isPlainObject(weights) ||
              Object.keys(weights).length !== paper.questionIds.length ||
              !paper.questionIds.every(
                (id) =>
                  Object.hasOwn(weights, id) && validPositiveInt(weights[id]),
              ) ||
              !hasValidWeightedRuleMetadata
            ) {
              throw new MockTestImportValidationError(
                'Weighted rules must match the verified sitting and cover every question in the set.',
              );
            }
          }

          if (config.questionWeightRanges !== undefined) {
            const ruleIdForError =
              typeof config.id === 'string'
                ? config.id
                : paper.sourcePaper.sourcePaperId;
            const ranges =
              config.questionWeightRanges as unknown as readonly QuestionWeightRange[];
            try {
              validateQuestionWeightRanges({
                id: ruleIdForError,
                questionWeightRanges: ranges,
              });
              if (!hasValidWeightedRuleMetadata) {
                throw new MockTestImportValidationError(
                  'Weighted rules must match the verified sitting and cover every question in the set.',
                );
              }
              for (const question of paper.questions) {
                resolveQuestionWeight(
                  {
                    id: ruleIdForError,
                    questionWeightRanges: ranges,
                  },
                  question,
                );
              }
            } catch (error) {
              if (error instanceof MockTestImportValidationError) {
                throw error;
              }
              if (error instanceof MockTestValidationError) {
                throw new MockTestImportValidationError(
                  'Weighted rules must match the verified sitting and cover every question in the set.',
                );
              }
              throw error;
            }
          }
        }
      }
      for (const question of paper.questions) {
        await upsertMockQuestion(tx, question);
      }
      const { exam, sourcePaper } = paper;
      if (createExam)
        await ensureExamRow(tx, exam.examKey, {
          groupId: exam.groupId,
          groupLabel: exam.groupLabel,
          examName: exam.examName,
          examFullName: exam.examFullName ?? exam.examName,
          stageLabel: sourcePaper.stageLabel,
          paperTypeLabel: sourcePaper.paperTypeLabel,
        });
      return upsertRuleBoundMockTestSet(tx, {
        paper: pickPaperFields(sourcePaper as PaperFields),
        examKey: paper.exam.examKey,
        setSlug: paper.sourcePaper.setSlug,
        title: paper.sourcePaper.title,
        ...(paper.sourcePaper.seoTitle !== undefined
          ? { seoTitle: paper.sourcePaper.seoTitle }
          : {}),
        questionIds: paper.questionIds,
        ruleVersionId: targetRuleId,
      });
    },
    { maxWait: 15_000, timeout: 60_000 },
  );

  return {
    ruleId: targetRuleId,
    sourcePaperId: paper.sourcePaper.sourcePaperId,
    setId,
    questionCount: paper.questionIds.length,
    isCountOnly: !targetRuleId,
  };
}
