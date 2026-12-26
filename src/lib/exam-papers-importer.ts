import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import {
  AnswerKeyStatus,
  Prisma,
  type PrismaClient,
} from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import { slugifySegment } from './job-slug.js';
import {
  ImportItemError,
  ImportRequestError,
  isBlockedAggregatorUrl,
  isRecord,
  MAX_IMPORT_ITEMS_PER_REQUEST,
  sanitizeOfficialUrl,
} from './researched-jobs-validation.js';
import {
  publishPendingOutbox,
  recordExamPaperSyncOutbox,
} from './sync-outbox.js';
import {
  recordAnswerKeyNotificationOutbox,
  recordPaperNotificationOutbox,
} from './notification-outbox.js';
import type { SyncEvent } from './sync-queue.js';

const DEFAULT_LEASE_MS = 30_000;
const DEFAULT_LEASE_WAIT_MS = 25_000;
const LEASE_POLL_INTERVAL_MS = 50;
const MAX_SLUG_SEGMENT_LENGTH = 128;
const MAX_URL_LENGTH = 2048;
const MAX_PREVIEW_QUESTIONS = 20;
const MAX_PREVIEW_QUESTION_LENGTH = 2000;

export interface ImportPaperItemResult {
  itemIndex: number;
  status: 'SUCCEEDED' | 'FAILED';
  action?: 'created' | 'updated' | 'skipped';
  paperId?: string;
  examKey?: string;
  slug?: string;
  errorCode?: string;
  error?: string;
}

export interface BatchPaperImportResult {
  batchId: string;
  idempotencyKey: string;
  replayed: boolean;
  totalItems: number;
  succeeded: number;
  failed: number;
  items: ImportPaperItemResult[];
}

export interface ValidatedImportPaper {
  examKey: string;
  jobId?: string | null;
  slug: string;
  examName: string | null;
  title: string | null;
  seoTitle?: string | null;
  year: number | null;
  stageOrPaper: string | null;
  language: string | null;
  questionCount: number | null;
  durationMinutes: number | null;
  maxMarks: number | null;
  questionPaperReaderUrl: string | null;
  answerKeyReaderUrl: string | null;
  questionPaperR2Url: string | null;
  questionPaperOfficialUrl: string | null;
  questionPaperHash: string | null;
  questionPaperSizeBytes: number | null;
  answerKeyR2Url: string | null;
  answerKeyOfficialUrl: string | null;
  answerKeyHash: string | null;
  answerKeySizeBytes: number | null;
  answerKeyStatus: AnswerKeyStatus | null;
  hasPreviewQuestions: boolean;
  previewQuestions: Prisma.InputJsonValue | null;
  autoCheckEnabled: boolean | null;
  isPublished: boolean | null;
}

function canonicalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeForHash);
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const entry = value[key];
      if (entry !== undefined) {
        out[key] = canonicalizeForHash(entry);
      }
    }
    return out;
  }
  return value;
}

export function computePaperPayloadHash(papers: unknown[]): string {
  const canonical = JSON.stringify(
    canonicalizeForHash({ endpoint: 'import-papers', papers }),
  );
  return createHash('sha256').update(canonical).digest('hex');
}

function isUniqueConstraintError(error: unknown): boolean {
  return isRecord(error) && 'code' in error && error.code === 'P2002';
}

export function extractImportPapers(body: unknown): unknown[] {
  let rawPapers: unknown[] | null = null;
  if (Array.isArray(body)) {
    rawPapers = body;
  } else if (isRecord(body)) {
    if (Array.isArray(body.papers)) {
      rawPapers = body.papers as unknown[];
    } else if (Array.isArray(body.items)) {
      rawPapers = body.items as unknown[];
    }
  }

  if (!rawPapers) {
    throw new ImportRequestError(
      400,
      'Request body must be an array of papers or an object containing papers/items.',
    );
  }
  if (rawPapers.length === 0) {
    throw new ImportRequestError(
      400,
      'Import payload must include at least one paper item.',
    );
  }
  if (rawPapers.length > MAX_IMPORT_ITEMS_PER_REQUEST) {
    throw new ImportRequestError(
      400,
      `Import batch exceeds maximum of ${MAX_IMPORT_ITEMS_PER_REQUEST} items per request.`,
    );
  }
  return rawPapers;
}

function validateRequiredSegment(
  raw: unknown,
  field: 'examKey' | 'slug',
  errorCode: string,
): string {
  if (
    typeof raw !== 'string' ||
    raw.length > 256 ||
    /[\u0000-\u001f\u007f]/u.test(raw)
  ) {
    throw new ImportItemError(
      errorCode,
      `${field} is required and must be valid single-line text.`,
    );
  }
  const normalized = slugifySegment(raw.trim());
  if (!normalized || normalized.length > MAX_SLUG_SEGMENT_LENGTH) {
    throw new ImportItemError(
      errorCode,
      `${field} must normalize to 1-${MAX_SLUG_SEGMENT_LENGTH} slug characters.`,
    );
  }
  return normalized;
}

function validateOptionalLine(
  raw: unknown,
  errorCode: string,
  field: string,
  maxLength: number,
): string | null {
  if (raw === undefined || raw === null) return null;
  if (
    typeof raw !== 'string' ||
    raw.length > maxLength ||
    /[\u0000-\u001f\u007f]/u.test(raw)
  ) {
    throw new ImportItemError(
      errorCode,
      `${field} must be single-line text of at most ${maxLength} characters.`,
    );
  }
  const trimmed = raw.trim();
  return trimmed || null;
}

function validateOptionalInt(
  raw: unknown,
  errorCode: string,
  field: string,
  min: number,
  max: number,
): number | null {
  if (raw === undefined || raw === null) return null;
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < min ||
    raw > max
  ) {
    throw new ImportItemError(
      errorCode,
      `${field} must be an integer between ${min} and ${max}.`,
    );
  }
  return raw;
}

function validateOptionalHash(
  raw: unknown,
  errorCode: string,
  field: string,
): string | null {
  const value = validateOptionalLine(raw, errorCode, field, 128);
  if (!value) return null;
  return /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : value;
}

function sanitizePaperHttpUrl(trimmed: string): string | null {
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function validateOptionalReaderUrl(
  raw: unknown,
  field: 'questionPaperReaderUrl' | 'answerKeyReaderUrl',
): string | null {
  const code = 'invalid_reader_url';
  const value = validateOptionalLine(raw, code, field, MAX_URL_LENGTH);
  if (value === null) return null;

  const parsed = URL.parse(value);
  const host = parsed?.hostname.replace(/\.$/, '') ?? '';
  if (
    !parsed ||
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    !host.includes('.') ||
    isIP(host) ||
    /\.(?:localhost|local|internal|home\.arpa)$/.test(host)
  ) {
    throw new ImportItemError(
      code,
      `${field} must be an HTTPS URL with a public hostname and no credentials.`,
    );
  }

  return parsed.href;
}

function validateOptionalOfficialUrl(
  raw: unknown,
  field: string,
  allowThirdPartyHosts = false,
): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new ImportItemError(
      'invalid_official_url',
      `${field} must be a valid HTTP(S) URL.`,
    );
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.length > MAX_URL_LENGTH ||
    /[\u0000-\u001f\u007f]/u.test(trimmed)
  ) {
    throw new ImportItemError(
      'invalid_official_url',
      `${field} must be a single-line URL of at most ${MAX_URL_LENGTH} characters.`,
    );
  }
  if (!allowThirdPartyHosts && isBlockedAggregatorUrl(trimmed)) {
    throw new ImportItemError(
      'blocked_aggregator_url',
      `${field} points to a blocked third-party aggregator.`,
    );
  }
  const sanitized = allowThirdPartyHosts
    ? sanitizePaperHttpUrl(trimmed)
    : sanitizeOfficialUrl(trimmed);
  if (!sanitized) {
    throw new ImportItemError(
      'invalid_official_url',
      `${field} must be a valid HTTP(S) URL without credentials.`,
    );
  }
  return sanitized;
}

function validateOptionalPreviewQuestions(raw: unknown): {
  hasPreviewQuestions: boolean;
  previewQuestions: Prisma.InputJsonValue | null;
} {
  if (raw === undefined || raw === null) {
    return { hasPreviewQuestions: false, previewQuestions: null };
  }
  if (!Array.isArray(raw) || raw.length > MAX_PREVIEW_QUESTIONS) {
    throw new ImportItemError(
      'invalid_preview_questions',
      `previewQuestions must be an array of at most ${MAX_PREVIEW_QUESTIONS} items.`,
    );
  }
  if (raw.length === 0) {
    return { hasPreviewQuestions: false, previewQuestions: null };
  }

  const normalized: Array<string | Record<string, unknown>> = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      if (
        item.length > MAX_PREVIEW_QUESTION_LENGTH ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(item)
      ) {
        throw new ImportItemError(
          'invalid_preview_questions',
          'previewQuestions entries must be valid text.',
        );
      }
      const trimmed = item.trim();
      if (!trimmed) {
        throw new ImportItemError(
          'invalid_preview_questions',
          'previewQuestions entries cannot be empty.',
        );
      }
      normalized.push(trimmed);
    } else if (isRecord(item) && Object.keys(item).length > 0) {
      normalized.push(item);
    } else {
      throw new ImportItemError(
        'invalid_preview_questions',
        'previewQuestions entries must be non-empty strings or objects.',
      );
    }
  }

  return {
    hasPreviewQuestions: true,
    previewQuestions: normalized as Prisma.InputJsonValue,
  };
}

function validateOptionalBoolean(
  raw: unknown,
  errorCode: string,
  field: string,
): boolean | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'boolean') {
    throw new ImportItemError(errorCode, `${field} must be a boolean or null.`);
  }
  return raw;
}

export function validateImportPaper(raw: unknown): ValidatedImportPaper {
  if (!isRecord(raw)) {
    throw new ImportItemError('invalid_paper', 'Paper item must be an object.');
  }

  const jobId =
    raw.jobId === undefined
      ? undefined
      : validateOptionalLine(raw.jobId, 'invalid_job_id', 'jobId', 128);
  if (raw.jobId != null && jobId === null) {
    throw new ImportItemError('invalid_job_id', 'jobId cannot be blank.');
  }

  const examKey = validateRequiredSegment(
    raw.examKey,
    'examKey',
    'invalid_exam_key',
  );
  const slug = validateRequiredSegment(raw.slug, 'slug', 'invalid_slug');

  const examName = validateOptionalLine(
    raw.examName,
    'invalid_exam_name',
    'examName',
    256,
  );
  const title = validateOptionalLine(raw.title, 'invalid_title', 'title', 500);
  const seoTitle = validateOptionalLine(
    raw.seoTitle,
    'invalid_seo_title',
    'seoTitle',
    200,
  );
  if (seoTitle === null && raw.seoTitle != null) {
    throw new ImportItemError(
      'invalid_seo_title',
      'seoTitle must not be blank.',
    );
  }
  const year = validateOptionalInt(
    raw.year,
    'invalid_year',
    'year',
    1950,
    2100,
  );
  const stageOrPaper = validateOptionalLine(
    raw.stageOrPaper,
    'invalid_stage_or_paper',
    'stageOrPaper',
    200,
  );
  const language = validateOptionalLine(
    raw.language,
    'invalid_language',
    'language',
    100,
  );
  const questionCount = validateOptionalInt(
    raw.questionCount,
    'invalid_question_count',
    'questionCount',
    1,
    10_000,
  );
  const durationMinutes = validateOptionalInt(
    raw.durationMinutes,
    'invalid_duration_minutes',
    'durationMinutes',
    1,
    1_440,
  );
  const maxMarks = validateOptionalInt(
    raw.maxMarks,
    'invalid_max_marks',
    'maxMarks',
    1,
    10_000,
  );
  const questionPaperR2Url = validateOptionalOfficialUrl(
    raw.questionPaperR2Url,
    'questionPaperR2Url',
  );
  const questionPaperOfficialUrl = validateOptionalOfficialUrl(
    raw.questionPaperOfficialUrl,
    'questionPaperOfficialUrl',
    true,
  );
  const questionPaperHash = validateOptionalHash(
    raw.questionPaperHash,
    'invalid_question_paper_hash',
    'questionPaperHash',
  );
  const questionPaperSizeBytes = validateOptionalInt(
    raw.questionPaperSizeBytes,
    'invalid_question_paper_size_bytes',
    'questionPaperSizeBytes',
    0,
    2_147_483_647,
  );
  const answerKeyR2Url = validateOptionalOfficialUrl(
    raw.answerKeyR2Url,
    'answerKeyR2Url',
  );
  const answerKeyOfficialUrl = validateOptionalOfficialUrl(
    raw.answerKeyOfficialUrl,
    'answerKeyOfficialUrl',
    true,
  );
  const answerKeyHash = validateOptionalHash(
    raw.answerKeyHash,
    'invalid_answer_key_hash',
    'answerKeyHash',
  );
  const answerKeySizeBytes = validateOptionalInt(
    raw.answerKeySizeBytes,
    'invalid_answer_key_size_bytes',
    'answerKeySizeBytes',
    0,
    2_147_483_647,
  );

  let answerKeyStatus: AnswerKeyStatus | null = null;
  if (raw.answerKeyStatus !== undefined && raw.answerKeyStatus !== null) {
    const matched = Object.values(AnswerKeyStatus).find(
      (s) => s === raw.answerKeyStatus,
    );
    if (!matched) {
      throw new ImportItemError(
        'invalid_answer_key_status',
        'answerKeyStatus must be NONE, PROVISIONAL, or FINAL.',
      );
    }
    answerKeyStatus = matched;
  }

  const { hasPreviewQuestions, previewQuestions } =
    validateOptionalPreviewQuestions(raw.previewQuestions);
  const autoCheckEnabled = validateOptionalBoolean(
    raw.autoCheckEnabled,
    'invalid_auto_check_enabled',
    'autoCheckEnabled',
  );
  const isPublished = validateOptionalBoolean(
    raw.isPublished,
    'invalid_is_published',
    'isPublished',
  );

  return {
    examKey,
    slug,
    jobId,
    examName,
    title,
    ...(raw.seoTitle === undefined ? {} : { seoTitle }),
    year,
    stageOrPaper,
    language,
    questionCount,
    durationMinutes,
    maxMarks,
    questionPaperReaderUrl: validateOptionalReaderUrl(
      raw.questionPaperReaderUrl,
      'questionPaperReaderUrl',
    ),
    answerKeyReaderUrl: validateOptionalReaderUrl(
      raw.answerKeyReaderUrl,
      'answerKeyReaderUrl',
    ),
    questionPaperR2Url,
    questionPaperOfficialUrl,
    questionPaperHash,
    questionPaperSizeBytes,
    answerKeyR2Url,
    answerKeyOfficialUrl,
    answerKeyHash,
    answerKeySizeBytes,
    answerKeyStatus,
    hasPreviewQuestions,
    previewQuestions,
    autoCheckEnabled,
    isPublished,
  };
}

async function upsertExamPaperInTx(
  tx: Prisma.TransactionClient,
  item: ValidatedImportPaper,
): Promise<{
  paperId: string;
  examKey: string;
  slug: string;
  action: 'created' | 'updated' | 'skipped';
}> {
  const existing = await tx.examPaper.findUnique({
    where: { examKey_slug: { examKey: item.examKey, slug: item.slug } },
  });

  if (
    item.jobId &&
    !(await tx.post.findUnique({
      where: { id: item.jobId },
      select: { id: true },
    }))
  ) {
    throw new ImportItemError(
      'unknown_job_id',
      'jobId does not reference a job.',
    );
  }

  if (!existing) {
    if (!item.examName) {
      throw new ImportItemError(
        'missing_exam_name',
        'examName is required when creating a new ExamPaper.',
      );
    }
    if (!item.title) {
      throw new ImportItemError(
        'missing_title',
        'title is required when creating a new ExamPaper.',
      );
    }
    if (item.year === null) {
      throw new ImportItemError(
        'missing_year',
        'year is required when creating a new ExamPaper.',
      );
    }

    const answerKeyStatus = item.answerKeyStatus ?? AnswerKeyStatus.NONE;
    const isComplete =
      item.questionPaperR2Url !== null &&
      answerKeyStatus === AnswerKeyStatus.FINAL;
    const autoCheckEnabled = isComplete
      ? false
      : (item.autoCheckEnabled ?? true);

    const isPublished = item.isPublished ?? true;
    const created = await tx.examPaper.create({
      data: {
        examKey: item.examKey,
        slug: item.slug,
        jobId: item.jobId ?? null,
        examName: item.examName,
        title: item.title,
        seoTitle: item.seoTitle ?? null,
        year: item.year,
        stageOrPaper: item.stageOrPaper,
        language: item.language,
        questionCount: item.questionCount,
        durationMinutes: item.durationMinutes,
        maxMarks: item.maxMarks,
        questionPaperReaderUrl: item.questionPaperReaderUrl,
        answerKeyReaderUrl: item.answerKeyReaderUrl,
        questionPaperR2Url: item.questionPaperR2Url,
        questionPaperOfficialUrl: item.questionPaperOfficialUrl,
        questionPaperHash: item.questionPaperHash,
        questionPaperSizeBytes: item.questionPaperSizeBytes,
        answerKeyR2Url: item.answerKeyR2Url,
        answerKeyOfficialUrl: item.answerKeyOfficialUrl,
        answerKeyHash: item.answerKeyHash,
        answerKeySizeBytes: item.answerKeySizeBytes,
        answerKeyStatus,
        previewQuestions:
          item.hasPreviewQuestions && item.previewQuestions !== null
            ? item.previewQuestions
            : Prisma.DbNull,
        autoCheckEnabled,
        isPublished,
      },
      select: { id: true, examKey: true, slug: true },
    });

    await recordExamPaperSyncOutbox(tx, created.id);
    if (isPublished) {
      await recordPaperNotificationOutbox(tx, created.id);
      if (
        answerKeyStatus !== AnswerKeyStatus.NONE &&
        (item.answerKeyR2Url !== null || item.answerKeyOfficialUrl !== null)
      ) {
        await recordAnswerKeyNotificationOutbox(
          tx,
          created.id,
          answerKeyStatus,
        );
      }
    }
    return {
      paperId: created.id,
      examKey: created.examKey,
      slug: created.slug,
      action: 'created',
    };
  }

  const nextExamName = item.examName ?? existing.examName;
  const nextTitle = item.title ?? existing.title;
  const nextYear = item.year ?? existing.year;
  const nextStageOrPaper = item.stageOrPaper ?? existing.stageOrPaper;
  const nextLanguage = item.language ?? existing.language;
  const nextQuestionCount = item.questionCount ?? existing.questionCount;
  const nextDurationMinutes = item.durationMinutes ?? existing.durationMinutes;
  const nextMaxMarks = item.maxMarks ?? existing.maxMarks;
  const nextQpR2 = item.questionPaperR2Url ?? existing.questionPaperR2Url;
  const nextQpOfficial =
    item.questionPaperOfficialUrl ?? existing.questionPaperOfficialUrl;
  const nextQpHash = item.questionPaperHash ?? existing.questionPaperHash;
  const nextQpSize =
    item.questionPaperSizeBytes ?? existing.questionPaperSizeBytes;
  const nextAkR2 = item.answerKeyR2Url ?? existing.answerKeyR2Url;
  const nextAkOfficial =
    item.answerKeyOfficialUrl ?? existing.answerKeyOfficialUrl;
  const nextAkHash = item.answerKeyHash ?? existing.answerKeyHash;
  const nextAkSize = item.answerKeySizeBytes ?? existing.answerKeySizeBytes;
  const nextAkStatus = item.answerKeyStatus ?? existing.answerKeyStatus;
  const nextIsPublished = item.isPublished ?? existing.isPublished;
  const isComplete =
    nextQpR2 !== null && nextAkStatus === AnswerKeyStatus.FINAL;
  const nextAutoCheck = isComplete
    ? false
    : (item.autoCheckEnabled ?? existing.autoCheckEnabled);

  const patch: Prisma.ExamPaperUncheckedUpdateInput = {};
  if (item.jobId !== undefined && item.jobId !== existing.jobId) {
    patch.jobId = item.jobId;
  }
  for (const field of [
    'questionPaperReaderUrl',
    'answerKeyReaderUrl',
  ] as const) {
    if (item[field] !== null && item[field] !== existing[field]) {
      patch[field] = item[field];
    }
  }
  if (nextExamName !== existing.examName) patch.examName = nextExamName;
  if (nextTitle !== existing.title) patch.title = nextTitle;
  if (item.seoTitle !== undefined && item.seoTitle !== existing.seoTitle) {
    patch.seoTitle = item.seoTitle;
  }
  if (nextYear !== existing.year) patch.year = nextYear;
  if (nextStageOrPaper !== existing.stageOrPaper) {
    patch.stageOrPaper = nextStageOrPaper;
  }
  if (nextLanguage !== existing.language) patch.language = nextLanguage;
  if (nextQuestionCount !== existing.questionCount) {
    patch.questionCount = nextQuestionCount;
  }
  if (nextDurationMinutes !== existing.durationMinutes) {
    patch.durationMinutes = nextDurationMinutes;
  }
  if (nextMaxMarks !== existing.maxMarks) patch.maxMarks = nextMaxMarks;
  if (nextQpR2 !== existing.questionPaperR2Url) {
    patch.questionPaperR2Url = nextQpR2;
  }
  if (nextQpOfficial !== existing.questionPaperOfficialUrl) {
    patch.questionPaperOfficialUrl = nextQpOfficial;
  }
  if (nextQpHash !== existing.questionPaperHash) {
    patch.questionPaperHash = nextQpHash;
  }
  if (nextQpSize !== existing.questionPaperSizeBytes) {
    patch.questionPaperSizeBytes = nextQpSize;
  }
  if (nextAkR2 !== existing.answerKeyR2Url) patch.answerKeyR2Url = nextAkR2;
  if (nextAkOfficial !== existing.answerKeyOfficialUrl) {
    patch.answerKeyOfficialUrl = nextAkOfficial;
  }
  if (nextAkHash !== existing.answerKeyHash) patch.answerKeyHash = nextAkHash;
  if (nextAkSize !== existing.answerKeySizeBytes) {
    patch.answerKeySizeBytes = nextAkSize;
  }
  if (nextAkStatus !== existing.answerKeyStatus) {
    patch.answerKeyStatus = nextAkStatus;
  }
  if (nextIsPublished !== existing.isPublished) {
    patch.isPublished = nextIsPublished;
  }
  if (nextAutoCheck !== existing.autoCheckEnabled) {
    patch.autoCheckEnabled = nextAutoCheck;
  }
  if (item.hasPreviewQuestions && item.previewQuestions !== null) {
    const incomingCanonical = JSON.stringify(
      canonicalizeForHash(item.previewQuestions),
    );
    const existingCanonical = JSON.stringify(
      canonicalizeForHash(existing.previewQuestions),
    );
    if (incomingCanonical !== existingCanonical) {
      patch.previewQuestions = item.previewQuestions;
    }
  }

  if (Object.keys(patch).length === 0) {
    return {
      paperId: existing.id,
      examKey: existing.examKey,
      slug: existing.slug,
      action: 'skipped',
    };
  }

  const updated = await tx.examPaper.update({
    where: { id: existing.id },
    data: patch,
    select: { id: true, examKey: true, slug: true },
  });
  await recordExamPaperSyncOutbox(tx, updated.id);
  if (nextIsPublished) {
    if (!existing.isPublished) {
      await recordPaperNotificationOutbox(tx, updated.id);
    }
    const hadPublicKey =
      existing.isPublished &&
      existing.answerKeyStatus !== AnswerKeyStatus.NONE &&
      (existing.answerKeyR2Url !== null ||
        existing.answerKeyOfficialUrl !== null);
    const hasPublicKeyNow =
      nextAkStatus !== AnswerKeyStatus.NONE &&
      (nextAkR2 !== null || nextAkOfficial !== null);
    if (
      hasPublicKeyNow &&
      (!hadPublicKey || nextAkStatus !== existing.answerKeyStatus)
    ) {
      await recordAnswerKeyNotificationOutbox(tx, updated.id, nextAkStatus);
    }
  }
  return {
    paperId: updated.id,
    examKey: updated.examKey,
    slug: updated.slug,
    action: 'updated',
  };
}

function toPaperItemResult(row: {
  itemIndex: number;
  status: 'SUCCEEDED' | 'FAILED';
  action: string | null;
  sourceId: string | null;
  postId: string | null;
  postName: string | null;
  errorCode: string | null;
  error: string | null;
}): ImportPaperItemResult {
  if (row.status === 'SUCCEEDED') {
    const action =
      row.action === 'updated'
        ? 'updated'
        : row.action === 'skipped'
          ? 'skipped'
          : 'created';
    return {
      itemIndex: row.itemIndex,
      status: 'SUCCEEDED',
      action,
      ...(row.postId ? { paperId: row.postId } : {}),
      ...(row.sourceId ? { examKey: row.sourceId } : {}),
      ...(row.postName ? { slug: row.postName } : {}),
    };
  }
  return {
    itemIndex: row.itemIndex,
    status: 'FAILED',
    ...(row.sourceId ? { examKey: row.sourceId } : {}),
    ...(row.postName ? { slug: row.postName } : {}),
    errorCode: row.errorCode ?? 'import_item_failed',
    error: row.error ?? 'Paper item failed to import.',
  };
}

function formatPaperBatchResponse(
  batchId: string,
  idempotencyKey: string,
  replayed: boolean,
  rows: Array<Parameters<typeof toPaperItemResult>[0]>,
): BatchPaperImportResult {
  const sorted = [...rows].sort((a, b) => a.itemIndex - b.itemIndex);
  const items = sorted.map(toPaperItemResult);
  const succeeded = items.filter((item) => item.status === 'SUCCEEDED').length;
  return {
    batchId,
    idempotencyKey,
    replayed,
    totalItems: items.length,
    succeeded,
    failed: items.length - succeeded,
    items,
  };
}

async function processSinglePaperItem(
  database: PrismaClient,
  batchId: string,
  itemIndex: number,
  rawPaper: unknown,
): Promise<void> {
  const rawExamKey =
    isRecord(rawPaper) && typeof rawPaper.examKey === 'string'
      ? rawPaper.examKey.trim().slice(0, 128) || null
      : null;
  const rawSlug =
    isRecord(rawPaper) && typeof rawPaper.slug === 'string'
      ? rawPaper.slug.trim().slice(0, 128) || null
      : null;

  let validated: ValidatedImportPaper;
  try {
    validated = validateImportPaper(rawPaper);
  } catch (err) {
    const errorCode =
      err instanceof ImportItemError ? err.errorCode : 'validation_error';
    const message =
      err instanceof Error ? err.message : 'Invalid paper import item.';
    try {
      await database.importJobItem.create({
        data: {
          batchId,
          itemIndex,
          bundleIndex: itemIndex,
          postIndex: null,
          status: 'FAILED',
          sourceId: rawExamKey,
          postName: rawSlug,
          errorCode,
          error: message,
        },
      });
    } catch (createErr) {
      if (!isUniqueConstraintError(createErr)) throw createErr;
    }
    return;
  }

  try {
    await database.$transaction(async (tx) => {
      const { paperId, examKey, slug, action } = await upsertExamPaperInTx(
        tx,
        validated,
      );
      await tx.importJobItem.create({
        data: {
          batchId,
          itemIndex,
          bundleIndex: itemIndex,
          postIndex: null,
          status: 'SUCCEEDED',
          action,
          sourceId: examKey,
          postId: paperId,
          postName: slug,
        },
      });
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return;
    }
    const errorCode =
      err instanceof ImportItemError ? err.errorCode : 'persistence_error';
    const message =
      err instanceof ImportItemError
        ? err.message
        : 'Failed to save paper item.';
    try {
      await database.importJobItem.create({
        data: {
          batchId,
          itemIndex,
          bundleIndex: itemIndex,
          postIndex: null,
          status: 'FAILED',
          sourceId: validated.examKey,
          postName: validated.slug,
          errorCode,
          error: message,
        },
      });
    } catch (createErr) {
      if (!isUniqueConstraintError(createErr)) throw createErr;
    }
  }
}

export interface RunPaperImportOptions {
  idempotencyKey: string;
  body: unknown;
  database?: PrismaClient;
  env?: NodeJS.ProcessEnv;
  leaseMs?: number;
  leaseWaitMs?: number;
  publishEvents?: (
    events: readonly SyncEvent[],
    env: NodeJS.ProcessEnv,
  ) => Promise<Set<string>>;
  afterItemCommit?: (itemIndex: number) => Promise<void>;
}

export async function runIdempotentPaperBatchImport(
  options: RunPaperImportOptions,
): Promise<BatchPaperImportResult> {
  const database = options.database ?? prisma;
  const env = options.env ?? process.env;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const leaseWaitMs = options.leaseWaitMs ?? DEFAULT_LEASE_WAIT_MS;

  const papers = extractImportPapers(options.body);
  const payloadHash = computePaperPayloadHash(papers);

  let batch = await database.importJobBatch.findUnique({
    where: { idempotencyKey: options.idempotencyKey },
  });
  if (!batch) {
    try {
      batch = await database.importJobBatch.create({
        data: {
          idempotencyKey: options.idempotencyKey,
          payloadHash,
          totalItems: papers.length,
          status: 'IN_PROGRESS',
        },
      });
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      batch = await database.importJobBatch.findUniqueOrThrow({
        where: { idempotencyKey: options.idempotencyKey },
      });
    }
  }

  if (batch.payloadHash !== payloadHash) {
    throw new ImportRequestError(
      409,
      'Idempotency-Key was already used with a different payload.',
    );
  }

  if (batch.status === 'COMPLETED') {
    const saved = await database.importJobItem.findMany({
      where: { batchId: batch.id },
      orderBy: { itemIndex: 'asc' },
    });
    return formatPaperBatchResponse(
      batch.id,
      batch.idempotencyKey,
      true,
      saved,
    );
  }

  const leaseOwner = randomUUID();
  const waitDeadline = Date.now() + leaseWaitMs;

  while (true) {
    const now = new Date();
    const acquired = await database.importJobBatch.updateMany({
      where: {
        id: batch.id,
        status: 'IN_PROGRESS',
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }],
      },
      data: {
        leaseOwner,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
      },
    });

    if (acquired.count === 1) {
      break;
    }

    const latest = await database.importJobBatch.findUniqueOrThrow({
      where: { id: batch.id },
    });
    if (latest.status === 'COMPLETED') {
      const saved = await database.importJobItem.findMany({
        where: { batchId: batch.id },
        orderBy: { itemIndex: 'asc' },
      });
      return formatPaperBatchResponse(
        batch.id,
        batch.idempotencyKey,
        true,
        saved,
      );
    }

    if (Date.now() >= waitDeadline) {
      throw new ImportRequestError(
        409,
        'An import with this Idempotency-Key is currently in progress.',
      );
    }
    await delay(LEASE_POLL_INTERVAL_MS);
  }

  let completedSuccessfully = false;
  let replayedFromExisting = false;
  try {
    const existingItems = await database.importJobItem.findMany({
      where: { batchId: batch.id },
      orderBy: { itemIndex: 'asc' },
    });
    const completedIndexes = new Set(existingItems.map((row) => row.itemIndex));
    if (existingItems.length > 0) {
      replayedFromExisting = true;
    }

    for (let itemIndex = 0; itemIndex < papers.length; itemIndex += 1) {
      if (completedIndexes.has(itemIndex)) {
        continue;
      }
      await processSinglePaperItem(
        database,
        batch.id,
        itemIndex,
        papers[itemIndex],
      );
      if (options.afterItemCommit) {
        await options.afterItemCommit(itemIndex);
      }
      if ((itemIndex + 1) % 25 === 0) {
        await database.importJobBatch.updateMany({
          where: { id: batch.id, leaseOwner },
          data: { leaseExpiresAt: new Date(Date.now() + leaseMs) },
        });
      }
    }

    const finalItems = await database.importJobItem.findMany({
      where: { batchId: batch.id },
      orderBy: { itemIndex: 'asc' },
    });

    if (finalItems.length >= papers.length) {
      await database.importJobBatch.updateMany({
        where: { id: batch.id, leaseOwner },
        data: {
          status: 'COMPLETED',
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
      completedSuccessfully = true;
    }

    // Best-effort publish of pending EXAM_PAPER outbox rows; Redis outage never fails the import.
    await publishPendingOutbox({
      database,
      env,
      entityTypes: ['EXAM_PAPER'],
      limit: Math.min(500, Math.max(100, papers.length)),
      publishEvents: options.publishEvents,
    }).catch(() => undefined);

    return formatPaperBatchResponse(
      batch.id,
      batch.idempotencyKey,
      replayedFromExisting,
      finalItems,
    );
  } finally {
    if (!completedSuccessfully) {
      await database.importJobBatch
        .updateMany({
          where: { id: batch.id, leaseOwner, status: 'IN_PROGRESS' },
          data: { leaseOwner: null, leaseExpiresAt: null },
        })
        .catch(() => undefined);
    }
  }
}
