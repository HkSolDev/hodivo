// Writes one checked job to the primary database.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import { buildSlug } from './build-slug.js';
import { decideSave } from './decide-save.js';
import type { ParsedCorporateJob } from './parse-job.js';
import { recordCheck } from './record-check.js';
import { roleKey } from './role-key.js';

export type SaveResult =
  | { outcome: 'created' | 'updated' }
  | { outcome: 'rejected'; errors: string[] };

export async function saveCorporateJob(
  db: PrismaClient,
  { company: sent, role, ...job }: ParsedCorporateJob,
  now = new Date(),
): Promise<SaveResult> {
  return db.$transaction(
    async (tx): Promise<SaveResult> => {
      // Two runs sending the same company wait for each other here, so the
      // second sees what the first wrote.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${sent.careersUrl}))`;
      const known = await tx.corporateCompany.findUnique({
        where: { careersUrl: sent.careersUrl },
      });
      if (known?.removalRequestedAt) {
        return { outcome: 'rejected', errors: ['removalRequested'] };
      }

      const stored = known
        ? await tx.corporateJob.findMany({
            where: { companyId: known.id, locationKey: job.locationKey },
          })
        : [];
      const decision = decideSave(
        stored,
        { ...job, companyId: known?.id ?? '' },
        now,
      );
      if (decision.action === 'reject') {
        return { outcome: 'rejected', errors: [decision.reason] };
      }
      // Created only now, so a company whose jobs are all refused is not kept.
      const company =
        known ??
        (await tx.corporateCompany.create({
          data: { ...sent, slug: buildSlug(sent.name) },
        }));

      if (decision.action === 'create') {
        // skipDuplicates: two companies can meet a new role at the same moment.
        const id = { field: job.field, key: roleKey(role) };
        await tx.corporateRole.createMany({
          data: [{ ...id, name: role }],
          skipDuplicates: true,
        });
        const { id: roleId } = await tx.corporateRole.findUniqueOrThrow({
          where: { field_key: id },
        });
        await tx.corporateJob.create({
          data: {
            ...job,
            roleId,
            companyId: company.id,
            slug: buildSlug(job.title, sent.name, job.city),
            firstSeenAt: now,
            publishedAt: now,
            lastSeenAt: now,
            lastCheckedAt: now,
            contentChangedAt: now,
          },
        });
      } else {
        // Content stays as first read; only the check state moves. An ID that
        // appears later is kept.
        const old = decision.job;
        const { status, lastSeenAt, lastCheckedAt, failedChecks, removedAt } =
          recordCheck(old, 'SEEN', now);
        await tx.corporateJob.update({
          where: { id: old.id },
          data: {
            employerJobId: old.employerJobId ?? job.employerJobId,
            status,
            lastSeenAt,
            lastCheckedAt,
            failedChecks,
            removedAt,
          },
        });
      }
      await recordSyncOutbox(tx, 'CORPORATE_COMPANY', company.id);
      return {
        outcome: decision.action === 'create' ? 'created' : 'updated',
      };
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}
