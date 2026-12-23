import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateSeoTitle } from '../../src/lib/mock-test-display.js';
import {
  extractOptionalDiagramFields,
  type SanitizedMockDiagramFields,
} from '../../src/lib/mock-test-diagrams.js';
import {
  validateCuratedPaperImportPayload,
  type CuratedPaperFixture,
  type CuratedPaperImportPayload,
  type CuratedPaperOption,
  type CuratedPaperQuestion,
} from '../../src/lib/mock-test-importer.js';
import type {
  AnswerMatchMode,
  MockQuestionType,
} from '../../src/lib/mock-tests.js';
import {
  MAX_DIAGRAM_IMAGE_BYTES,
  buildDiagramR2Key,
  buildR2PublicUrl,
  detectDiagramImageFormat,
  resolveR2Config,
  sha256Hex,
  uploadDiagramImageToR2,
  type DiagramImageExtension,
  type R2Config,
} from '../../src/lib/r2-client.js';

const DEFAULT_IMPORT_URL = 'http://127.0.0.1:8081';
const DEFAULT_PUBLIC_BASE_URL = 'https://files.hodivo.app';

export const BLOCKING_REVIEW_FLAGS = new Set([
  'diagram_crop_failed',
  'blank_diagram_crop',
  'missing_answer_key',
]);

export type ImportMode = 'rule-bound' | 'count-only';

export interface FlaggedQuestionRecord {
  id: string;
  flags: string[];
}

export interface UploadCliOptions {
  inputPath: string;
  outPath: string | null;
  dryRun: boolean;
  uploadR2: boolean;
  post: boolean;
  importUrl: string;
  publicBaseUrl: string;
  publicBaseUrlExplicit: boolean;
  confirmProduction: boolean;
  forceUpload: boolean;
  allowFlagged: boolean;
  mode: ImportMode;
  ruleVersionId: string | null;
}

export interface UploadRecord {
  key: string;
  publicUrl: string;
  sha256: string;
  sizeBytes: number;
  ext: DiagramImageExtension;
  skipped: boolean;
  dryRun: boolean;
}

export interface UploadRunSummary {
  dryRun: boolean;
  uploadR2: boolean;
  posted: boolean;
  sourcePaperId: string;
  questionCount: number;
  excludedCount: number;
  flaggedQuestions: FlaggedQuestionRecord[];
  uploads: UploadRecord[];
  payloadBytes: number;
  importResult: unknown;
}

export interface ProcessCroppedPaperOptions {
  inputPath: string;
  outPath?: string | null;
  dryRun?: boolean;
  uploadR2?: boolean;
  post?: boolean;
  importUrl?: string;
  publicBaseUrl?: string;
  confirmProduction?: boolean;
  forceUpload?: boolean;
  allowFlagged?: boolean;
  mode?: ImportMode;
  ruleVersionId?: string | null;
  env?: NodeJS.ProcessEnv;
  r2Config?: R2Config;
  fetchImpl?: typeof fetch;
  importFetchImpl?: typeof fetch;
}

export interface ProcessCroppedPaperResult {
  payload: CuratedPaperImportPayload;
  summary: UploadRunSummary;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readRequiredString(
  record: Record<string, unknown>,
  field: string,
  context: string,
): string {
  const value = record[field];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${context}.${field} must be a non-empty string.`);
  }
  return value;
}

function readNullableString(
  record: Record<string, unknown>,
  field: string,
  context: string,
): string | null {
  const value = record[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new Error(`${context}.${field} must be a string or null.`);
  }
  return value;
}

function readRequiredInteger(
  record: Record<string, unknown>,
  field: string,
  context: string,
): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${context}.${field} must be an integer.`);
  }
  return value;
}

function readOptionValue(
  argv: readonly string[],
  index: number,
  flag: string,
): { value: string; nextIndex: number } {
  const current = argv[index] ?? '';
  if (current.startsWith(`${flag}=`)) {
    const value = current.slice(flag.length + 1).trim();
    if (!value) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return { value, nextIndex: index };
  }
  const next = argv[index + 1];
  if (typeof next !== 'string' || !next.trim()) {
    throw new Error(`Missing value for ${flag}.`);
  }
  return { value: next.trim(), nextIndex: index + 1 };
}

function parseMode(raw: string): ImportMode {
  if (raw === 'rule-bound' || raw === 'count-only') {
    return raw;
  }
  throw new Error(
    `Invalid --mode value "${raw}". Expected "rule-bound" or "count-only".`,
  );
}

function assertModeRuleVersionConsistency(
  mode: ImportMode,
  ruleVersionId: string | null,
): void {
  if (mode === 'rule-bound' && !ruleVersionId) {
    throw new Error('--rule-version-id is required when --mode is rule-bound.');
  }
  if (ruleVersionId !== null && mode !== 'rule-bound') {
    throw new Error(`--rule-version-id cannot be used when --mode is ${mode}.`);
  }
}

function normalizeRuleVersionId(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('--rule-version-id must be a non-empty string.');
  }
  return trimmed;
}

export function parseCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): UploadCliOptions {
  let inputPath: string | null = null;
  let outPath: string | null = null;
  let dryRunExplicit: boolean | undefined;
  let uploadR2 = false;
  let post = false;
  let importUrl = DEFAULT_IMPORT_URL;
  let publicBaseUrl = env.R2_PUBLIC_BASE_URL?.trim() || DEFAULT_PUBLIC_BASE_URL;
  let publicBaseUrlExplicit = false;
  let confirmProduction = false;
  let forceUpload = false;
  let allowFlagged = false;
  let mode: ImportMode = 'count-only';
  let ruleVersionId: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--input' || arg.startsWith('--input=')) {
      const parsed = readOptionValue(argv, i, '--input');
      inputPath = parsed.value;
      i = parsed.nextIndex;
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      const parsed = readOptionValue(argv, i, '--out');
      outPath = parsed.value;
      i = parsed.nextIndex;
    } else if (arg === '--dry-run') {
      dryRunExplicit = true;
    } else if (arg === '--upload-r2') {
      uploadR2 = true;
    } else if (arg === '--post') {
      post = true;
    } else if (arg === '--import-url' || arg.startsWith('--import-url=')) {
      const parsed = readOptionValue(argv, i, '--import-url');
      importUrl = parsed.value.replace(/\/+$/, '');
      i = parsed.nextIndex;
    } else if (
      arg === '--public-base-url' ||
      arg.startsWith('--public-base-url=')
    ) {
      const parsed = readOptionValue(argv, i, '--public-base-url');
      publicBaseUrl = parsed.value.replace(/\/+$/, '');
      if (!publicBaseUrl) {
        throw new Error('--public-base-url must be a non-empty URL string.');
      }
      publicBaseUrlExplicit = true;
      i = parsed.nextIndex;
    } else if (arg === '--confirm-production') {
      confirmProduction = true;
    } else if (arg === '--force-upload') {
      forceUpload = true;
    } else if (arg === '--allow-flagged') {
      allowFlagged = true;
    } else if (arg === '--mode' || arg.startsWith('--mode=')) {
      const parsed = readOptionValue(argv, i, '--mode');
      mode = parseMode(parsed.value);
      i = parsed.nextIndex;
    } else if (
      arg === '--rule-version-id' ||
      arg.startsWith('--rule-version-id=')
    ) {
      const parsed = readOptionValue(argv, i, '--rule-version-id');
      ruleVersionId = normalizeRuleVersionId(parsed.value);
      i = parsed.nextIndex;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!inputPath) {
    throw new Error('Missing required flag: --input <path>.');
  }

  assertModeRuleVersionConsistency(mode, ruleVersionId);

  const dryRun = dryRunExplicit ?? !(uploadR2 || post);

  return {
    inputPath,
    outPath,
    dryRun,
    uploadR2,
    post,
    importUrl,
    publicBaseUrl,
    publicBaseUrlExplicit,
    confirmProduction,
    forceUpload,
    allowFlagged,
    mode,
    ruleVersionId,
  };
}

export function isLoopbackImportUrl(rawUrl: string): boolean {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `--import-url must use http:// or https:// (got ${parsed.protocol}).`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error('--import-url must not contain embedded credentials.');
  }
  if (parsed.search) {
    throw new Error('--import-url must not contain a query string.');
  }
  if (parsed.hash) {
    throw new Error('--import-url must not contain a URL fragment.');
  }
  const hostname = parsed.hostname.toLowerCase();
  return (
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  );
}

export function resolveSafeCropPath(
  inputDir: string,
  cropPath: string,
): string {
  const trimmed = cropPath.trim();
  if (!trimmed) {
    throw new Error('diagramCropPath must be a non-empty string.');
  }
  if (trimmed.includes('\0')) {
    throw new Error('diagramCropPath contains a null byte.');
  }
  if (
    path.isAbsolute(trimmed) ||
    /^[a-zA-Z]:/.test(trimmed) ||
    trimmed.startsWith('\\\\')
  ) {
    throw new Error(
      `diagramCropPath must be relative to the input directory: ${trimmed}`,
    );
  }

  const baseDir = path.resolve(inputDir);
  const resolved = path.resolve(baseDir, trimmed);
  const rel = path.relative(baseDir, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`diagramCropPath escapes the input directory: ${trimmed}`);
  }

  const realBase = fs.realpathSync(baseDir);
  const realResolved = fs.realpathSync(resolved);
  const realRel = path.relative(realBase, realResolved);
  if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
    throw new Error(
      `diagramCropPath symlink escapes the input directory: ${trimmed}`,
    );
  }

  return realResolved;
}

function readReviewFlags(
  record: Record<string, unknown>,
  context: string,
): string[] {
  const value = record.needsReview;
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${context}.needsReview must be an array of strings.`);
  }
  const flags: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new Error(`${context}.needsReview must be an array of strings.`);
    }
    const trimmed = item.trim();
    if (trimmed) {
      flags.push(trimmed);
    }
  }
  return flags;
}

function collectFlaggedQuestions(
  rawQuestions: readonly unknown[],
): FlaggedQuestionRecord[] {
  const flagged: FlaggedQuestionRecord[] = [];
  for (let i = 0; i < rawQuestions.length; i += 1) {
    const rawQuestion = rawQuestions[i];
    const context = `questions[${i}]`;
    if (!isRecord(rawQuestion)) {
      throw new Error(`${context} must be an object.`);
    }
    const id = readRequiredString(rawQuestion, 'id', context);
    const flagSet = new Set(readReviewFlags(rawQuestion, context));
    if (Array.isArray(rawQuestion.options)) {
      for (let optIdx = 0; optIdx < rawQuestion.options.length; optIdx += 1) {
        const rawOption = rawQuestion.options[optIdx];
        if (!isRecord(rawOption)) {
          throw new Error(`${context}.options[${optIdx}] must be an object.`);
        }
        for (const flag of readReviewFlags(
          rawOption,
          `${context}.options[${optIdx}]`,
        )) {
          flagSet.add(flag);
        }
      }
    }
    if (flagSet.size > 0) {
      flagged.push({ id, flags: [...flagSet] });
    }
  }
  return flagged;
}

function buildCleanDiagramFields(
  raw: Record<string, unknown>,
  uploadedDiagramUrl: string | undefined,
): SanitizedMockDiagramFields {
  const candidate: Record<string, unknown> = {
    ...(uploadedDiagramUrl !== undefined
      ? { diagramUrl: uploadedDiagramUrl }
      : raw.diagramUrl !== undefined
        ? { diagramUrl: raw.diagramUrl }
        : {}),
    ...(raw.diagramSvg !== undefined ? { diagramSvg: raw.diagramSvg } : {}),
    ...(raw.diagramAlt !== undefined ? { diagramAlt: raw.diagramAlt } : {}),
  };
  const extracted = extractOptionalDiagramFields(candidate);
  if (
    extracted.diagramUrl === undefined &&
    extracted.diagramSvg === undefined
  ) {
    return {};
  }
  return extracted;
}

function parseExam(raw: unknown): CuratedPaperFixture['exam'] {
  if (!isRecord(raw)) {
    throw new Error('Input JSON must include an "exam" object.');
  }
  return {
    groupId: readRequiredString(raw, 'groupId', 'exam'),
    groupLabel: readRequiredString(raw, 'groupLabel', 'exam'),
    examKey: readRequiredString(raw, 'examKey', 'exam'),
    examName: readRequiredString(raw, 'examName', 'exam'),
  };
}

function parseSourcePaper(raw: unknown): CuratedPaperFixture['sourcePaper'] {
  if (!isRecord(raw)) {
    throw new Error('Input JSON must include a "sourcePaper" object.');
  }
  let seoTitle: string | null | undefined;
  if (raw.seoTitle !== undefined) {
    const seoTitleResult = validateSeoTitle(raw.seoTitle);
    if (!seoTitleResult.ok) {
      throw new Error(`sourcePaper.${seoTitleResult.error}`);
    }
    seoTitle = seoTitleResult.value;
  }
  return {
    sourcePaperId: readRequiredString(raw, 'sourcePaperId', 'sourcePaper'),
    setSlug: readRequiredString(raw, 'setSlug', 'sourcePaper'),
    title: readRequiredString(raw, 'title', 'sourcePaper'),
    ...(seoTitle !== undefined ? { seoTitle } : {}),
    examCycleYear: readRequiredInteger(raw, 'examCycleYear', 'sourcePaper'),
    stageId: readRequiredString(raw, 'stageId', 'sourcePaper'),
    stageLabel: readRequiredString(raw, 'stageLabel', 'sourcePaper'),
    paperTypeId: readRequiredString(raw, 'paperTypeId', 'sourcePaper'),
    paperTypeLabel: readRequiredString(raw, 'paperTypeLabel', 'sourcePaper'),
    sittingDate: readNullableString(raw, 'sittingDate', 'sourcePaper'),
    shift: readNullableString(raw, 'shift', 'sourcePaper'),
    verificationStatus: readRequiredString(
      raw,
      'verificationStatus',
      'sourcePaper',
    ),
  };
}

function readOptionalCropPath(
  record: Record<string, unknown>,
  context: string,
): string | undefined {
  const value = record.diagramCropPath;
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${context}.diagramCropPath must be a non-empty string.`);
  }
  return value.trim();
}

interface PlannedCrop {
  key: string;
  body: Buffer;
  sha256: string;
  sizeBytes: number;
  ext: DiagramImageExtension;
  previewUrl: string;
}

interface CropPlanner {
  planCrop: (cropPath: string) => string;
  getPlanned: () => PlannedCrop[];
  hasLocalCrops: () => boolean;
}

function createCropPlanner(options: {
  inputDir: string;
  examKey: string;
  sourcePaperId: string;
  publicBaseUrl: string;
}): CropPlanner {
  const bySha = new Map<string, PlannedCrop>();
  const planned: PlannedCrop[] = [];
  let localCropSeen = false;

  return {
    planCrop(cropPath: string): string {
      localCropSeen = true;
      const safePath = resolveSafeCropPath(options.inputDir, cropPath);
      const body = fs.readFileSync(safePath);
      if (body.length === 0) {
        throw new Error(`Diagram crop file is empty: ${cropPath}`);
      }
      if (body.length > MAX_DIAGRAM_IMAGE_BYTES) {
        throw new Error(
          `Diagram crop file exceeds ${MAX_DIAGRAM_IMAGE_BYTES} bytes: ${cropPath}`,
        );
      }

      const sha256 = sha256Hex(body);
      const existing = bySha.get(sha256);
      if (existing) {
        return existing.previewUrl;
      }

      const detected = detectDiagramImageFormat(body);
      const key = buildDiagramR2Key(
        options.examKey,
        options.sourcePaperId,
        sha256,
        detected.ext,
      );
      const previewUrl = buildR2PublicUrl(key, options.publicBaseUrl);
      const entry: PlannedCrop = {
        key,
        body,
        sha256,
        sizeBytes: body.length,
        ext: detected.ext,
        previewUrl,
      };
      bySha.set(sha256, entry);
      planned.push(entry);
      return previewUrl;
    },
    getPlanned: () => [...planned],
    hasLocalCrops: () => localCropSeen,
  };
}

function applyDiagramUrlRewrites(
  payload: CuratedPaperImportPayload,
  rewrites: ReadonlyMap<string, string>,
): CuratedPaperImportPayload {
  const rewriteField = (
    url: string | null | undefined,
  ): string | null | undefined =>
    typeof url === 'string' && rewrites.has(url) ? rewrites.get(url) : url;

  const questions: CuratedPaperQuestion[] = payload.paper.questions.map(
    (q) => ({
      ...q,
      ...(q.diagramUrl !== undefined
        ? { diagramUrl: rewriteField(q.diagramUrl) }
        : {}),
      options: q.options.map((opt) => ({
        ...opt,
        ...(opt.diagramUrl !== undefined
          ? { diagramUrl: rewriteField(opt.diagramUrl) }
          : {}),
      })),
    }),
  );

  return validateCuratedPaperImportPayload({
    ...payload,
    paper: {
      ...payload.paper,
      questions,
    },
  });
}

function buildCleanOption(
  rawOption: unknown,
  context: string,
  planner: CropPlanner,
): CuratedPaperOption {
  if (!isRecord(rawOption)) {
    throw new Error(`${context} must be an object.`);
  }
  const id = readRequiredString(rawOption, 'id', context);
  const cropPath = readOptionalCropPath(rawOption, context);
  const plannedUrl = cropPath ? planner.planCrop(cropPath) : undefined;
  const diagramFields = buildCleanDiagramFields(rawOption, plannedUrl);

  let text: string;
  if (typeof rawOption.text === 'string') {
    text = rawOption.text;
  } else if (
    rawOption.text === undefined &&
    (diagramFields.diagramUrl !== undefined ||
      diagramFields.diagramSvg !== undefined)
  ) {
    text = '';
  } else {
    throw new Error(`${context}.text must be a string.`);
  }

  return {
    id,
    text,
    ...diagramFields,
  };
}

function buildCleanQuestion(
  rawQuestion: unknown,
  index: number,
  defaultSourcePaperId: string,
  planner: CropPlanner,
): CuratedPaperQuestion {
  const context = `questions[${index}]`;
  if (!isRecord(rawQuestion)) {
    throw new Error(`${context} must be an object.`);
  }

  const id = readRequiredString(rawQuestion, 'id', context);
  const sourcePaperId =
    rawQuestion.sourcePaperId === undefined
      ? defaultSourcePaperId
      : readRequiredString(rawQuestion, 'sourcePaperId', context);
  const sourceQuestionNumber = readRequiredInteger(
    rawQuestion,
    'sourceQuestionNumber',
    context,
  );
  const sectionId = readRequiredString(rawQuestion, 'sectionId', context);
  const topicId =
    rawQuestion.topicId === undefined || rawQuestion.topicId === null
      ? 'unknown'
      : readRequiredString(rawQuestion, 'topicId', context);
  const language = readRequiredString(rawQuestion, 'language', context);
  const prompt = readRequiredString(rawQuestion, 'prompt', context);
  const answerSource = readRequiredString(rawQuestion, 'answerSource', context);
  const explanation =
    rawQuestion.explanation === undefined || rawQuestion.explanation === null
      ? ''
      : typeof rawQuestion.explanation === 'string'
        ? rawQuestion.explanation
        : (() => {
            throw new Error(`${context}.explanation must be a string.`);
          })();

  const cropPath = readOptionalCropPath(rawQuestion, context);
  const plannedUrl = cropPath ? planner.planCrop(cropPath) : undefined;
  const diagramFields = buildCleanDiagramFields(rawQuestion, plannedUrl);

  if (!Array.isArray(rawQuestion.options)) {
    throw new Error(`${context}.options must be an array.`);
  }

  let questionType: MockQuestionType | undefined;
  if (
    rawQuestion.questionType !== undefined &&
    rawQuestion.questionType !== null
  ) {
    if (
      rawQuestion.questionType === 'single-choice' ||
      rawQuestion.questionType === 'multi-select' ||
      rawQuestion.questionType === 'nat'
    ) {
      questionType = rawQuestion.questionType;
    } else {
      throw new Error(
        `${context}.questionType must be "single-choice", "multi-select", or "nat".`,
      );
    }
  }

  let answerMatchMode: AnswerMatchMode = 'exact';
  if (
    rawQuestion.answerMatchMode !== undefined &&
    rawQuestion.answerMatchMode !== null
  ) {
    if (
      rawQuestion.answerMatchMode === 'exact' ||
      rawQuestion.answerMatchMode === 'any'
    ) {
      answerMatchMode = rawQuestion.answerMatchMode;
    } else {
      throw new Error(`${context}.answerMatchMode must be "exact" or "any".`);
    }
  }

  const hasCorrectOptionIds =
    rawQuestion.correctOptionIds !== undefined &&
    rawQuestion.correctOptionIds !== null;
  const hasCorrectOptionId =
    rawQuestion.correctOptionId !== undefined &&
    rawQuestion.correctOptionId !== null;
  const hasNatMin =
    rawQuestion.natMin !== undefined && rawQuestion.natMin !== null;
  const hasNatMax =
    rawQuestion.natMax !== undefined && rawQuestion.natMax !== null;

  if (questionType === 'nat') {
    if (rawQuestion.options.length !== 0) {
      throw new Error(`${context}.options must be empty for NAT questions.`);
    }
    if (hasCorrectOptionId) {
      throw new Error(`${context} NAT questions cannot set correctOptionId.`);
    }
    if (
      hasCorrectOptionIds &&
      (!Array.isArray(rawQuestion.correctOptionIds) ||
        rawQuestion.correctOptionIds.length > 0)
    ) {
      throw new Error(
        `${context} NAT questions cannot set non-empty correctOptionIds.`,
      );
    }
    if (answerMatchMode !== 'exact') {
      throw new Error(
        `${context}.answerMatchMode must be "exact" for NAT questions.`,
      );
    }
    if (
      !hasNatMin ||
      !hasNatMax ||
      typeof rawQuestion.natMin !== 'number' ||
      typeof rawQuestion.natMax !== 'number' ||
      !Number.isFinite(rawQuestion.natMin) ||
      !Number.isFinite(rawQuestion.natMax)
    ) {
      throw new Error(
        `${context}.natMin and natMax must be finite numbers for NAT questions.`,
      );
    }
    if (rawQuestion.natMin > rawQuestion.natMax) {
      throw new Error(
        `${context}.natMin (${rawQuestion.natMin}) must be <= natMax (${rawQuestion.natMax}).`,
      );
    }
    return {
      id,
      sourcePaperId,
      sourceQuestionNumber,
      sectionId,
      topicId,
      language,
      questionType: 'nat',
      prompt,
      ...diagramFields,
      options: [],
      natMin: rawQuestion.natMin,
      natMax: rawQuestion.natMax,
      answerSource,
      explanation,
    };
  }

  if (hasNatMin || hasNatMax) {
    throw new Error(
      `${context}.natMin and natMax are only allowed on NAT questions.`,
    );
  }

  const options: CuratedPaperOption[] = [];
  for (let optIdx = 0; optIdx < rawQuestion.options.length; optIdx += 1) {
    options.push(
      buildCleanOption(
        rawQuestion.options[optIdx],
        `${context}.options[${optIdx}]`,
        planner,
      ),
    );
  }

  let correctOptionId: string | undefined;
  let correctOptionIds: string[] | undefined;
  if (answerMatchMode === 'any') {
    if (questionType !== undefined && questionType !== 'single-choice') {
      throw new Error(
        `${context}.answerMatchMode="any" requires questionType="single-choice".`,
      );
    }
    if (hasCorrectOptionId) {
      throw new Error(
        `${context}.answerMatchMode="any" cannot specify correctOptionId.`,
      );
    }
    if (!Array.isArray(rawQuestion.correctOptionIds)) {
      throw new Error(
        `${context}.correctOptionIds must be an array when answerMatchMode="any".`,
      );
    }
    const validOptionIds = new Set(options.map((opt) => opt.id));
    const parsedIds: string[] = [];
    for (const item of rawQuestion.correctOptionIds) {
      if (typeof item !== 'string' || !item.trim()) {
        throw new Error(
          `${context}.correctOptionIds must contain non-empty strings.`,
        );
      }
      if (!validOptionIds.has(item)) {
        throw new Error(
          `${context}.correctOptionIds contains unknown option id "${item}".`,
        );
      }
      parsedIds.push(item);
    }
    if (new Set(parsedIds).size < 2) {
      throw new Error(
        `${context}.answerMatchMode="any" requires at least 2 unique correctOptionIds.`,
      );
    }
    correctOptionIds = parsedIds;
  } else if (hasCorrectOptionIds) {
    if (hasCorrectOptionId) {
      throw new Error(
        `${context} cannot specify both correctOptionId and correctOptionIds.`,
      );
    }
    if (!Array.isArray(rawQuestion.correctOptionIds)) {
      throw new Error(`${context}.correctOptionIds must be an array.`);
    }
    const parsedIds: string[] = [];
    for (const item of rawQuestion.correctOptionIds) {
      if (typeof item !== 'string' || !item.trim()) {
        throw new Error(
          `${context}.correctOptionIds must contain non-empty strings.`,
        );
      }
      parsedIds.push(item);
    }
    correctOptionIds = parsedIds;
  } else {
    correctOptionId = readRequiredString(
      rawQuestion,
      'correctOptionId',
      context,
    );
  }

  return {
    id,
    sourcePaperId,
    sourceQuestionNumber,
    sectionId,
    topicId,
    language,
    prompt,
    ...diagramFields,
    options,
    ...(correctOptionIds !== undefined
      ? { correctOptionIds }
      : { correctOptionId }),
    ...(answerMatchMode === 'any' ? { answerMatchMode: 'any' } : {}),
    answerSource,
    explanation,
  };
}

function assertPostTargetAndToken(options: {
  importUrl: string;
  confirmProduction: boolean;
  env: NodeJS.ProcessEnv;
}): string {
  if (!isLoopbackImportUrl(options.importUrl) && !options.confirmProduction) {
    throw new Error(
      `Refusing to --post to non-loopback URL (${options.importUrl}) without --confirm-production.`,
    );
  }
  const token = options.env.INGEST_TOKEN?.trim();
  if (!token) {
    throw new Error('INGEST_TOKEN is required when using --post.');
  }
  return token;
}

export async function processCroppedPaper(
  options: ProcessCroppedPaperOptions,
): Promise<ProcessCroppedPaperResult> {
  const env = options.env ?? process.env;
  const uploadR2 = options.uploadR2 ?? false;
  const post = options.post ?? false;
  const dryRun = options.dryRun ?? !(uploadR2 || post);
  const importUrl = (options.importUrl ?? DEFAULT_IMPORT_URL).replace(
    /\/+$/,
    '',
  );
  const explicitPublicBaseUrl =
    options.publicBaseUrl !== undefined
      ? options.publicBaseUrl.trim().replace(/\/+$/, '')
      : undefined;
  if (explicitPublicBaseUrl === '') {
    throw new Error('publicBaseUrl must be a non-empty URL string.');
  }
  const configPublicBaseUrl = options.r2Config?.publicBaseUrl
    ?.trim()
    .replace(/\/+$/, '');
  if (
    uploadR2 &&
    !dryRun &&
    explicitPublicBaseUrl !== undefined &&
    configPublicBaseUrl &&
    explicitPublicBaseUrl !== configPublicBaseUrl
  ) {
    throw new Error(
      `Conflicting publicBaseUrl (${explicitPublicBaseUrl}) and r2Config.publicBaseUrl (${configPublicBaseUrl}).`,
    );
  }
  const publicBaseUrl = (
    explicitPublicBaseUrl ??
    configPublicBaseUrl ??
    env.R2_PUBLIC_BASE_URL?.trim() ??
    DEFAULT_PUBLIC_BASE_URL
  ).replace(/\/+$/, '');
  const confirmProduction = options.confirmProduction ?? false;
  const forceUpload = options.forceUpload ?? false;
  const allowFlagged = options.allowFlagged ?? false;
  const mode: ImportMode = options.mode ?? 'count-only';
  const ruleVersionId = normalizeRuleVersionId(options.ruleVersionId);
  assertModeRuleVersionConsistency(mode, ruleVersionId);

  const resolvedInputPath = path.resolve(options.inputPath);
  const inputDir = path.dirname(resolvedInputPath);
  const rawText = fs.readFileSync(resolvedInputPath, 'utf8');
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `Invalid JSON in ${options.inputPath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (!isRecord(rawJson)) {
    throw new Error('Input JSON must be an object.');
  }

  const exam = parseExam(rawJson.exam);
  const sourcePaper = parseSourcePaper(rawJson.sourcePaper);

  if (!Array.isArray(rawJson.questions)) {
    throw new Error('Input JSON must include a "questions" array.');
  }

  let excludedCount = 0;
  if (rawJson.excludedQuestions !== undefined) {
    if (!Array.isArray(rawJson.excludedQuestions)) {
      throw new Error('Input JSON "excludedQuestions" must be an array.');
    }
    excludedCount = rawJson.excludedQuestions.length;
  }

  const flaggedQuestions = collectFlaggedQuestions(rawJson.questions);
  if (!dryRun && (uploadR2 || post) && !allowFlagged) {
    const blocking = flaggedQuestions
      .map((entry) => ({
        id: entry.id,
        flags: entry.flags.filter((flag) => BLOCKING_REVIEW_FLAGS.has(flag)),
      }))
      .filter((entry) => entry.flags.length > 0);
    if (blocking.length > 0) {
      const detail = blocking
        .map((entry) => `${entry.id} [${entry.flags.join(', ')}]`)
        .join('; ');
      throw new Error(
        `Refusing to proceed with blocking needsReview flags (${detail}). Pass --allow-flagged to override.`,
      );
    }
  }

  // Fail fast before any R2 uploads if --post guardrails cannot pass.
  const postToken =
    post && !dryRun
      ? assertPostTargetAndToken({ importUrl, confirmProduction, env })
      : null;

  const previewBaseUrl =
    uploadR2 && !dryRun && configPublicBaseUrl
      ? configPublicBaseUrl
      : publicBaseUrl;

  // Phase 1: resolve, validate, hash, and deduplicate local crops with zero R2 calls,
  // then validate the complete candidate payload before uploading anything.
  const planner = createCropPlanner({
    inputDir,
    examKey: exam.examKey,
    sourcePaperId: sourcePaper.sourcePaperId,
    publicBaseUrl: previewBaseUrl,
  });

  const cleanQuestions: CuratedPaperQuestion[] = [];
  for (let i = 0; i < rawJson.questions.length; i += 1) {
    cleanQuestions.push(
      buildCleanQuestion(
        rawJson.questions[i],
        i,
        sourcePaper.sourcePaperId,
        planner,
      ),
    );
  }

  const hasLocalCrops = planner.hasLocalCrops();
  if (post && !dryRun && hasLocalCrops && !uploadR2) {
    throw new Error(
      'Refusing to --post payload with local diagramCropPath preview URLs without --upload-r2.',
    );
  }

  const paper: CuratedPaperFixture = {
    exam,
    sourcePaper,
    questionIds: cleanQuestions.map((q) => q.id),
    questions: cleanQuestions,
  };

  const payloadCandidate: CuratedPaperImportPayload = {
    paper,
    mode,
    ...(ruleVersionId ? { ruleVersionId } : {}),
  };

  let payload = validateCuratedPaperImportPayload(payloadCandidate);

  // Phase 2: upload deduplicated crops only after full payload validation succeeds.
  const plannedCrops = planner.getPlanned();
  const uploads: UploadRecord[] = [];
  if (uploadR2 && !dryRun && plannedCrops.length > 0) {
    const r2Config =
      options.r2Config ??
      resolveR2Config(
        env,
        explicitPublicBaseUrl !== undefined
          ? { publicBaseUrl: explicitPublicBaseUrl }
          : {},
      );
    const urlRewrites = new Map<string, string>();
    for (const crop of plannedCrops) {
      const result = await uploadDiagramImageToR2({
        config: r2Config,
        key: crop.key,
        body: crop.body,
        sha256: crop.sha256,
        force: forceUpload,
        maxBytes: MAX_DIAGRAM_IMAGE_BYTES,
        fetchImpl: options.fetchImpl,
      });
      uploads.push({
        key: result.key,
        publicUrl: result.publicUrl,
        sha256: result.sha256,
        sizeBytes: result.sizeBytes,
        ext: result.ext,
        skipped: result.skipped,
        dryRun: false,
      });
      if (result.publicUrl !== crop.previewUrl) {
        urlRewrites.set(crop.previewUrl, result.publicUrl);
      }
    }
    if (urlRewrites.size > 0) {
      payload = applyDiagramUrlRewrites(payload, urlRewrites);
    }
  } else {
    for (const crop of plannedCrops) {
      uploads.push({
        key: crop.key,
        publicUrl: crop.previewUrl,
        sha256: crop.sha256,
        sizeBytes: crop.sizeBytes,
        ext: crop.ext,
        skipped: false,
        dryRun: true,
      });
    }
  }

  const serializedPayload = JSON.stringify(payload);
  const payloadBytes = Buffer.byteLength(serializedPayload, 'utf8');

  if (options.outPath) {
    const resolvedOutPath = path.resolve(options.outPath);
    fs.mkdirSync(path.dirname(resolvedOutPath), { recursive: true });
    fs.writeFileSync(
      resolvedOutPath,
      `${JSON.stringify(payload, null, 2)}\n`,
      'utf8',
    );
  }

  let posted = false;
  let importResult: unknown = null;

  if (post && !dryRun && postToken !== null) {
    const fetchForPost = options.importFetchImpl ?? fetch;
    const endpoint = `${importUrl}/api/admin/import-mock-tests`;
    const response = await fetchForPost(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${postToken}`,
        'content-type': 'application/json',
      },
      body: serializedPayload,
      redirect: 'error',
    });
    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} posting to ${endpoint}: ${responseText.slice(0, 300)}`,
      );
    }
    if (responseText) {
      try {
        importResult = JSON.parse(responseText) as unknown;
      } catch (error) {
        const snippet = responseText.slice(0, 200).replace(/\s+/g, ' ').trim();
        throw new Error(
          `Expected JSON response from ${endpoint} (status ${response.status}), got invalid JSON: ${snippet}`,
          { cause: error },
        );
      }
    }
    posted = true;
  }

  return {
    payload,
    summary: {
      dryRun,
      uploadR2: uploadR2 && !dryRun,
      posted,
      sourcePaperId: sourcePaper.sourcePaperId,
      questionCount: cleanQuestions.length,
      excludedCount,
      flaggedQuestions,
      uploads,
      payloadBytes,
      importResult,
    },
  };
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2), process.env);
  const { summary } = await processCroppedPaper({
    ...options,
    publicBaseUrl: options.publicBaseUrlExplicit
      ? options.publicBaseUrl
      : undefined,
  });
  console.log(JSON.stringify(summary, null, 2));
}

const entryUrl = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : '';

if (import.meta.url === entryUrl) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  });
}
