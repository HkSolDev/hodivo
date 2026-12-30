import { Prisma, type PrismaClient } from '../../../generated/prisma/index.js';
import {
  examFieldErrors,
  paperFieldErrors,
  pickExamFields,
  pickPaperFields,
  readBlockSubjects,
  type ExamFields,
  type PaperFields,
} from '../mock-exam-fields.js';
import { recordMockTestSetSyncOutbox } from '../sync-outbox.js';
import { examMetadata, paperMetadata } from './metadata.js';

// The database is the master copy; metadata.ts answers only for missing rows.
type ExamRow = ExamFields & { examKey: string };

/** True when metadata.ts has its own entry, not the generic default. */
export const isFileExam = (examKey: string) =>
  examMetadata(examKey).groupId !== 'general';

export function examRecord(examKey: string, row: object | null | undefined) {
  const file = examMetadata(examKey);
  return row ? { ...file, ...pickExamFields(row as ExamRow) } : file;
}

export async function readExam(database: PrismaClient, examKey: string) {
  return examRecord(
    examKey,
    await database.mockTestExam.findUnique({ where: { examKey } }),
  );
}

/** One query for a whole list of exams. */
export async function readExams(
  database: PrismaClient,
  examKeys: readonly string[],
) {
  const rows = await database.mockTestExam.findMany({
    where: { examKey: { in: [...examKeys] } },
  });
  const byKey = new Map(rows.map((row) => [row.examKey, row]));
  return (examKey: string) => examRecord(examKey, byKey.get(examKey));
}

export function paperRecord(set: {
  examKey: string;
  setSlug: string;
  paper?: unknown;
}): PaperFields {
  const saved = set.paper as Record<string, unknown> | null | undefined;
  return saved && paperFieldErrors(saved).length === 0
    ? pickPaperFields(saved as unknown as PaperFields)
    : paperMetadata(set.examKey, set.setSlug);
}

/**
 * Creates the exam row on its first import and never changes an existing one.
 * A file exam starts from the file, so a verified exam does not turn pending.
 */
export async function ensureExamRow(
  tx: Prisma.TransactionClient,
  examKey: string,
  imported: Omit<ExamFields, 'verificationStatus'>,
) {
  const fields: ExamFields = isFileExam(examKey)
    ? examMetadata(examKey)
    : { ...imported, verificationStatus: 'pending' };
  // ON CONFLICT DO NOTHING, so two imports of a new exam make one row.
  await tx.mockTestExam.createMany({
    data: [{ examKey, ...pickExamFields(fields) }],
    skipDuplicates: true,
  });
}

function toAdminExam(
  row: ExamRow & { blockSubjects: unknown; updatedAt: Date },
) {
  return {
    examKey: row.examKey,
    ...pickExamFields(row),
    blockSubjects: readBlockSubjects(row.blockSubjects),
    version: row.updatedAt.toISOString(),
  };
}

export async function readAdminExam(database: PrismaClient, examKey: string) {
  const row = await database.mockTestExam.findUnique({ where: { examKey } });
  return row ? toAdminExam(row as never) : null;
}

export function adminExamErrors(body: Record<string, unknown>): string[] {
  const errors = examFieldErrors(body);
  if (body.blockSubjects != null && !readBlockSubjects(body.blockSubjects))
    errors.push('blockSubjects must be { block, subjects[] } slugs or null');
  if (
    body.version !== undefined &&
    (typeof body.version !== 'string' || Number.isNaN(Date.parse(body.version)))
  )
    errors.push('version must be the value from GET');
  return errors;
}

/**
 * Creates the row without a version, or replaces the row that version names.
 * Returns null when someone else saved first.
 */
export async function saveAdminExam(
  database: PrismaClient,
  examKey: string,
  body: ExamFields & { blockSubjects?: unknown; version?: string },
) {
  const data = {
    ...pickExamFields(body),
    blockSubjects:
      (readBlockSubjects(body.blockSubjects) as Prisma.InputJsonValue | null) ??
      Prisma.DbNull,
  };
  return database.$transaction(async (tx) => {
    const { count } = body.version
      ? await tx.mockTestExam.updateMany({
          where: { examKey, updatedAt: new Date(body.version) },
          data,
        })
      : await tx.mockTestExam.createMany({
          data: [{ examKey, ...data }],
          skipDuplicates: true,
        });
    if (!count) return null;
    // The worker copies the exam row with a set, so one set carries the change.
    // An exam without sets is not listed yet; its first import syncs it.
    const set = await tx.mockTestSet.findFirst({
      where: { examKey },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    if (set) await recordMockTestSetSyncOutbox(tx, set.id);
    return toAdminExam(
      (await tx.mockTestExam.findUniqueOrThrow({
        where: { examKey },
      })) as never,
    );
  });
}
