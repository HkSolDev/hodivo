// Admin job edit: read the job, compare, write it and queue the sync.
// Files: src/routes/admin-jobs.ts (HTTP), src/lib/job-edit-fields.ts (rules), this file.
// Spec: docs/ADMIN_JOB_EDIT_API.md
import { isDeepStrictEqual } from 'node:util';
import {
  Prisma,
  type Post,
  type PrismaClient,
  type Source,
} from '../../generated/prisma/index.js';
import {
  detailCopyKey,
  LINK_FIELD_NAMES,
  mergeDetails,
  POST_FIELD_NAMES,
  reject,
  type JobEditRequest,
} from './job-edit-fields.js';
// Same canonical hash the importer uses, so key order never changes a version.
import { computeImportPayloadHash } from './researched-jobs-importer.js';
import { ImportRequestError, isRecord } from './researched-jobs-validation.js';
import { recordSourceSyncOutbox } from './sync-outbox.js';

export type FieldChanges = Record<string, { from: unknown; to: unknown }>;

const asJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value ?? null));

// Covers everything an edit can touch: a change by anyone else alters it.
function jobVersion(post: Post, source: Source): string {
  const columns = post as unknown as Record<string, unknown>;
  const state = asJson([
    POST_FIELD_NAMES.map((field) => columns[field]),
    LINK_FIELD_NAMES.map((field) => source[field]),
    post.reviewedDetails,
  ]);
  return computeImportPayloadHash(state as unknown[], false);
}

// Dates are shown the way they are sent: YYYY-MM-DD.
const shown = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : (value ?? null);

// Brings the copies that already exist in line with their new column values.
function withCopies(
  reviewedDetails: unknown,
  changes: Record<string, unknown>,
): Record<string, unknown> {
  const details = isRecord(reviewedDetails) ? { ...reviewedDetails } : {};
  for (const [field, value] of Object.entries(changes)) {
    const key = detailCopyKey(field);
    if (Object.hasOwn(details, key)) details[key] = shown(value);
  }
  return details;
}

function diff(
  current: Record<string, unknown>,
  next: Record<string, unknown>,
): { changed: FieldChanges; data: Record<string, unknown> } {
  const changed: FieldChanges = {};
  const data: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(next)) {
    const from = shown(current[field]);
    const to = shown(value);
    if (isDeepStrictEqual(from, to)) continue;
    changed[field] = { from, to };
    data[field] = value;
  }
  return { changed, data };
}

export async function editJob(
  database: PrismaClient,
  slug: string,
  request: JobEditRequest,
) {
  return database.$transaction(
    async (tx) => {
      const found = await tx.post.findUnique({
        where: { slug },
        include: { source: true },
      });
      if (!found) throw new ImportRequestError(404, 'Job not found.');
      const { source, ...post } = found;
      const version = jobVersion(post, source);
      if (!request.dryRun && request.version !== version)
        throw new ImportRequestError(
          409,
          'The job changed. Run a dry run again.',
        );

      const columns = diff(post, request.post);
      const links = diff(source, request.links);
      const merged = { ...post, ...columns.data };
      if (
        ('minAge' in columns.data || 'maxAge' in columns.data) &&
        merged.minAge !== null &&
        merged.maxAge !== null &&
        merged.minAge > merged.maxAge
      )
        reject('minAge cannot be above maxAge.');

      const current = isRecord(post.reviewedDetails)
        ? post.reviewedDetails
        : {};
      // Every requested value goes to its copy, also when the column is already
      // right: a stale copy is what the page shows.
      const details = withCopies(mergeDetails(current, request.details), {
        ...request.post,
        ...request.links,
      });
      const changed: FieldChanges = { ...columns.changed, ...links.changed };
      const keys = Object.keys({ ...current, ...details }).filter(
        (key) => !isDeepStrictEqual(current[key], details[key]),
      );
      if (keys.length > 0) {
        const pick = (from: Record<string, unknown>) =>
          Object.fromEntries(keys.map((key) => [key, from[key] ?? null]));
        changed.reviewedDetails = { from: pick(current), to: pick(details) };
      }

      // Links live on the source, so every job of that source changes with them.
      const linksChanged = Object.keys(links.data).length > 0;
      const siblings = linksChanged
        ? await tx.post.findMany({
            where: { sourceId: source.id, id: { not: post.id } },
          })
        : [];
      const result = {
        slug,
        dryRun: request.dryRun,
        version,
        changed,
        affectedSlugs: [
          slug,
          ...siblings.flatMap((sibling) => sibling.slug ?? []),
        ],
        sourceId: source.id,
      };
      if (request.dryRun || Object.keys(changed).length === 0) return result;

      const data: Record<string, unknown> = {
        ...columns.data,
        reviewedAt: new Date(),
        reviewNote: request.reason,
      };
      for (const field of ['categoryRelaxationRules', 'eligibilityRules'])
        if (data[field] === null) data[field] = Prisma.DbNull;
      if (keys.length > 0) data.reviewedDetails = details;
      for (const sibling of siblings) {
        // A sibling's own link stays; only copies of the old shared one follow.
        const own = isRecord(sibling.reviewedDetails)
          ? sibling.reviewedDetails
          : {};
        const shared = Object.fromEntries(
          Object.entries(links.data).filter(
            ([field]) =>
              own[detailCopyKey(field)] === links.changed[field].from,
          ),
        );
        if (Object.keys(shared).length > 0)
          await tx.post.update({
            where: { id: sibling.id },
            data: {
              reviewedDetails: withCopies(
                own,
                shared,
              ) as Prisma.InputJsonObject,
            },
          });
      }
      const updated = await tx.post.update({ where: { id: post.id }, data });
      const updatedSource = await tx.source.update({
        where: { id: source.id },
        data: links.data,
      });
      await recordSourceSyncOutbox(tx, source.id);
      return { ...result, version: jobVersion(updated, updatedSource) };
    },
    // Two edits of one job cannot both pass the version check.
    // A shared link edit writes each sibling job, which can pass the 5 s default.
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15_000,
      timeout: 30_000,
    },
  );
}
