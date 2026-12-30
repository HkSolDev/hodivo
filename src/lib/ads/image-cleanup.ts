import { Prisma, type PrismaClient } from '../../../generated/prisma/index.js';
import { prisma, prismaRead } from '../../db.js';
import {
  currentArtworkFile,
  getAdDraftCutoff,
  hasArtworkStorage,
  hasRecentUpload,
  listAdArtwork,
  removeAdArtworkRevision,
} from '../ad-artwork.js';
import { publishAdvertiserChanges } from '../ad-replica.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STOPPED_AD_DAYS = 10;
// Covers open pages, replica lag and an edit whose file is copied but not saved.
const REPLACED_FILE_DAYS = 1;
const BATCH_SIZE = 100;

type Run = {
  now: Date;
  replica: PrismaClient;
  remove: boolean;
  totals: { drafts: number; stoppedAds: number; files: number; failed: number };
};
type Campaign = { id: string; authUserId: string; creative: unknown };

const campaignFields = { id: true, authUserId: true, creative: true } as const;

function daysBefore(now: Date, days: number) {
  return new Date(now.getTime() - days * DAY_MS);
}

function log(event: string, details: object) {
  console.log(
    JSON.stringify({ event: `ad_image_cleanup_${event}`, ...details }),
  );
}

// Runs one step; a failure is logged and counted, and the next run tries again.
async function attempt(run: Run, details: object, step: () => Promise<void>) {
  try {
    await step();
    return true;
  } catch (err) {
    run.totals.failed += 1;
    log('failed', {
      ...details,
      err: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function eachBatch<T>(
  run: Run,
  find: (after?: T) => Promise<T[]>,
  work: (rows: T[]) => Promise<void>,
) {
  let after: T | undefined;
  while (true) {
    const rows = await find(after);
    if (rows.length) await attempt(run, { batch: true }, () => work(rows));
    if (rows.length < BATCH_SIZE) return;
    after = rows[rows.length - 1];
  }
}

async function recordOwners(
  tx: Prisma.TransactionClient,
  rows: { authUserId: string }[],
) {
  await tx.syncOutbox.createMany({
    data: [...new Set(rows.map((row) => row.authUserId))].map((entityId) => ({
      entityType: 'ADVERTISER',
      entityId,
      status: 'PENDING',
    })),
  });
}

// Locks the campaigns nobody else is changing; a busy one waits for the next run.
async function lockIdleCampaigns(tx: Prisma.TransactionClient, ids: string[]) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "AdCampaign" WHERE "id" = ANY(${ids}::uuid[])
    ORDER BY "id" FOR UPDATE SKIP LOCKED
  `;
  return rows.map((row) => row.id);
}

// When each campaign was last edited. The applied draft keeps that time.
async function lastEdits(db: Prisma.TransactionClient, campaigns: Campaign[]) {
  const rows = await db.$queryRaw<{ id: string; at: Date }[]>`
    SELECT "creative"->>'appliedToCampaign' AS "id", MAX("submittedAt") AS "at"
    FROM "AdDraft"
    WHERE "authUserId" = ANY(${campaigns.map((row) => row.authUserId)})
      AND "creative"->>'appliedToCampaign' = ANY(${campaigns.map((row) => row.id)})
    GROUP BY 1
  `;
  return new Map(rows.map((row) => [row.id, row.at]));
}

// Deliveries that a page may still show. Any new one needs the campaign's lock.
function openDeliveries(db: Prisma.TransactionClient, run: Run, ids: string[]) {
  return db.adDelivery.findMany({
    where: { campaignId: { in: ids }, expiresAt: { gt: run.now } },
    distinct: ['campaignId', 'artworkFile'],
    select: { campaignId: true, artworkFile: true },
  });
}

// Ads are chosen and images served from the replica, so a copy that is behind can
// still need a file. An ad it does not have is left out, and callers keep its files.
async function replicaCampaigns(run: Run, rows: Campaign[]) {
  const copies = await run.replica.adCampaign.findMany({
    where: { id: { in: rows.map((row) => row.id) } },
    select: { ...campaignFields, deliveryState: true, deletedAt: true },
  });
  return new Map(copies.map((copy) => [copy.id, copy]));
}

// Returns whether every file is gone.
async function removeFiles(
  run: Run,
  kind: 'draft' | 'campaign',
  { authUserId, id }: { authUserId: string; id: string },
  files: string[],
) {
  let complete = true;
  for (const file of files) {
    const details = { kind, id, file };
    const removed = await attempt(run, details, async () => {
      if (run.remove) await removeAdArtworkRevision(kind, authUserId, id, file);
      run.totals.files += 1;
      log(run.remove ? 'deleted' : 'would_delete', details);
    });
    complete &&= removed;
  }
  return complete;
}

async function cleanDrafts(run: Run) {
  const untouched = { updatedAt: { lte: getAdDraftCutoff(run.now) } };
  const abandoned = { ...untouched, submittedAt: null };
  // An applied draft is the record of an edit, so only its image goes.
  const applied = {
    ...untouched,
    submittedAt: { not: null },
    artworkRemovedAt: null,
    creative: { path: ['appliedToCampaign'], not: Prisma.DbNull },
  };
  const select = { authUserId: true, draftId: true, submittedAt: true };
  await eachBatch(
    run,
    // Draft IDs are unique per owner only, so the page border needs both columns.
    (after?: {
      authUserId: string;
      draftId: string;
      submittedAt: Date | null;
    }) =>
      prisma.adDraft.findMany({
        where: {
          AND: [
            { OR: [abandoned, applied] },
            after
              ? {
                  OR: [
                    { authUserId: { gt: after.authUserId } },
                    {
                      authUserId: after.authUserId,
                      draftId: { gt: after.draftId },
                    },
                  ],
                }
              : {},
          ],
        },
        orderBy: [{ authUserId: 'asc' }, { draftId: 'asc' }],
        take: BATCH_SIZE,
        select,
      }),
    async (rows) => {
      const keysOf = (drafts: { authUserId: string; draftId: string }[]) =>
        drafts.map(({ authUserId, draftId }) => ({ authUserId, draftId }));
      // Listed before the claim, so these are never the files of a draft that its
      // owner saves again after another cleaner removed this one.
      const listed: ((typeof rows)[number] & { files: string[] })[] = [];
      for (const row of rows)
        await attempt(run, { draftId: row.draftId }, async () => {
          const files = await listAdArtwork(
            'draft',
            row.authUserId,
            row.draftId,
          );
          if (hasRecentUpload(files, run.now)) return;
          listed.push({ ...row, files: files.map(({ file }) => file) });
        });
      // Marking first makes every later save or use of an abandoned draft fail.
      const claimed = run.remove
        ? await prisma.adDraft.updateManyAndReturn({
            where: { ...abandoned, OR: keysOf(listed) },
            data: { artworkRemovedAt: run.now, updatedAt: new Date(0) },
            select,
          })
        : listed;
      const keys = new Set(
        claimed.map((row) => `${row.authUserId}/${row.draftId}`),
      );
      const done: typeof listed = [];
      for (const draft of listed) {
        const { authUserId, draftId, submittedAt, files } = draft;
        if (!submittedAt && !keys.has(`${authUserId}/${draftId}`)) continue;
        const target = { authUserId, id: draftId };
        if (!(await removeFiles(run, 'draft', target, files))) continue;
        await attempt(run, { draftId }, async () => {
          // Only the record leads a later run to a file uploaded since the listing.
          const left = run.remove
            ? await listAdArtwork('draft', authUserId, draftId)
            : [];
          if (left.length) return;
          run.totals.drafts += 1;
          done.push(draft);
        });
      }
      if (!run.remove || !done.length) return;
      await prisma.$transaction(async (tx) => {
        await tx.adDraft.deleteMany({
          where: {
            submittedAt: null,
            artworkRemovedAt: { not: null },
            OR: keysOf(done),
          },
        });
        await tx.adDraft.updateMany({
          where: { ...applied, OR: keysOf(done) },
          data: { artworkRemovedAt: run.now },
        });
        await recordOwners(tx, done);
      });
      await publishAdvertiserChanges();
    },
  );
}

// Removes every image of ads that were paused, rejected or deleted long enough ago.
async function cleanStoppedAds(run: Run) {
  const cutoff = daysBefore(run.now, STOPPED_AD_DAYS);
  const oldFile = daysBefore(run.now, REPLACED_FILE_DAYS);
  const before = { lte: cutoff };
  const stopped: Prisma.AdCampaignWhereInput = {
    artworkFilesGoneAt: null,
    OR: [
      { deletedAt: before },
      { deletedAt: null, deliveryState: 'paused', pausedAt: before },
      { deletedAt: null, deliveryState: 'rejected', rejectedAt: before },
    ],
  };
  const select = { ...campaignFields, artworkRemovedAt: true } as const;
  // Leaves out ads that an open page still shows. An edit of a paused ad starts
  // its 10 days again.
  const unused = async <T extends Campaign>(
    db: Prisma.TransactionClient,
    rows: T[],
  ) => {
    const edits = await lastEdits(db, rows);
    const open = new Set(
      (
        await openDeliveries(
          db,
          run,
          rows.map((row) => row.id),
        )
      ).map((delivery) => delivery.campaignId),
    );
    return rows.filter((row) => {
      const editedAt = edits.get(row.id);
      return !open.has(row.id) && (!editedAt || editedAt <= cutoff);
    });
  };
  // Marks the ads as removed before any file goes, so a resume that comes later is
  // refused. The state is read again under the lock.
  const claim = (ids: string[]) =>
    prisma.$transaction(async (tx) => {
      const locked = await lockIdleCampaigns(tx, ids);
      const rows = await unused(
        tx,
        await tx.adCampaign.findMany({
          where: { ...stopped, id: { in: locked } },
          select,
        }),
      );
      const marked = await tx.adCampaign.updateManyAndReturn({
        where: {
          id: { in: rows.map((row) => row.id) },
          artworkRemovedAt: null,
        },
        data: { artworkRemovedAt: run.now },
        select: { authUserId: true },
      });
      await recordOwners(tx, marked);
      run.totals.stoppedAds += marked.length;
      return rows.map((row) => ({
        ...row,
        artworkRemovedAt: row.artworkRemovedAt ?? run.now,
      }));
    });
  await eachBatch(
    run,
    (after?: Campaign & { artworkRemovedAt: Date | null }) =>
      prisma.adCampaign.findMany({
        where: { ...stopped, id: { gt: after?.id } },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        select,
      }),
    async (rows) => {
      const copies = await replicaCampaigns(run, rows);
      const hidden = rows.filter(({ id }) => {
        const copy = copies.get(id);
        return copy && (copy.deletedAt || copy.deliveryState !== 'active');
      });
      const campaigns = run.remove
        ? await claim(hidden.map((row) => row.id))
        : await unused(prisma, hidden);
      if (run.remove) await publishAdvertiserChanges();
      const emptied: { id: string; artworkRemovedAt: Date | null }[] = [];
      for (const campaign of campaigns) {
        const { id, authUserId, creative, artworkRemovedAt } = campaign;
        await attempt(run, { campaignId: id }, async () => {
          const files = await listAdArtwork('campaign', authUserId, id);
          // A new file that is not the ad's own belongs to an edit being saved now.
          const removable = files.filter(
            ({ file, modifiedAt }) =>
              file === currentArtworkFile(creative) || modifiedAt <= oldFile,
          );
          const complete = await removeFiles(
            run,
            'campaign',
            campaign,
            removable.map(({ file }) => file),
          );
          if (complete && removable.length === files.length)
            emptied.push({ id, artworkRemovedAt });
        });
      }
      if (!run.remove || !emptied.length) return;
      // Matching the mark skips an ad that got a new image in the meantime.
      await prisma.adCampaign.updateMany({
        where: { OR: emptied },
        data: { artworkFilesGoneAt: run.now },
      });
    },
  );
}

// Removes the images an edit replaced, for ads that may still be shown.
async function cleanReplacedFiles(run: Run) {
  const cutoff = daysBefore(run.now, REPLACED_FILE_DAYS);
  const after10Days = { gt: daysBefore(run.now, STOPPED_AD_DAYS) };
  // What each ad shows now, on the primary and on open pages.
  const filesInUse = async (db: Prisma.TransactionClient, ids: string[]) => {
    const campaigns = await db.adCampaign.findMany({
      where: { id: { in: ids } },
      select: campaignFields,
    });
    const edits = await lastEdits(db, campaigns);
    const open = await openDeliveries(db, run, ids);
    return campaigns
      .filter(({ id }) => {
        const editedAt = edits.get(id);
        return !editedAt || editedAt <= cutoff;
      })
      .map((campaign) => ({
        campaign,
        inUse: new Set<string | null>([
          currentArtworkFile(campaign.creative),
          ...open
            .filter((row) => row.campaignId === campaign.id)
            .map((row) => row.artworkFile),
        ]),
      }));
  };
  await eachBatch(
    run,
    (after?: Campaign) =>
      prisma.adCampaign.findMany({
        where: {
          id: { gt: after?.id },
          deletedAt: null,
          AND: [
            {
              OR: [
                { deliveryState: 'active' },
                { pausedAt: after10Days },
                { rejectedAt: after10Days },
              ],
            },
            {
              // Only an edit names a file; an image ad may also become a text ad.
              OR: [
                { creative: { path: ['artworkFile'], not: Prisma.DbNull } },
                { creative: { path: ['hasArtwork'], equals: false } },
              ],
            },
          ],
        },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        select: campaignFields,
      }),
    async (rows) => {
      const copies = await replicaCampaigns(run, rows);
      const oldFiles = new Map<string, string[]>();
      for (const { id, authUserId } of rows) {
        const copy = copies.get(id);
        if (!copy) continue;
        await attempt(run, { campaignId: id }, async () => {
          const files = (await listAdArtwork('campaign', authUserId, id))
            .filter(({ modifiedAt }) => modifiedAt <= cutoff)
            .map(({ file }) => file)
            .filter((file) => file !== currentArtworkFile(copy.creative));
          if (files.length) oldFiles.set(id, files);
        });
      }
      if (!oldFiles.size) return;
      const ids = [...oldFiles.keys()];
      const checked = run.remove
        ? await prisma.$transaction(async (tx) =>
            filesInUse(tx, await lockIdleCampaigns(tx, ids)),
          )
        : await filesInUse(prisma, ids);
      // Safe after the lock: an edit never goes back to an earlier file, and only
      // the current one gets new deliveries.
      for (const { campaign, inUse } of checked)
        await removeFiles(
          run,
          'campaign',
          campaign,
          (oldFiles.get(campaign.id) ?? []).filter((file) => !inUse.has(file)),
        );
    },
  );
}

// Daily job. HODIVO_AD_IMAGE_CLEANUP=delete removes files, =report only logs what
// would go, and anything else does nothing.
export async function cleanupAdImages({
  now = new Date(),
  replica = prismaRead,
} = {}) {
  const mode = process.env.HODIVO_AD_IMAGE_CLEANUP;
  const totals = { drafts: 0, stoppedAds: 0, files: 0, failed: 0 };
  if (mode !== 'delete' && mode !== 'report') return { mode: 'off', ...totals };
  // Without the storage settings every folder looks empty, and ads would be marked
  // as removed while their files stay.
  if (!hasArtworkStorage()) throw new Error('Ad image storage is not set up.');
  const run: Run = { now, replica, remove: mode === 'delete', totals };
  for (const clean of [cleanDrafts, cleanStoppedAds, cleanReplacedFiles])
    await attempt(run, { step: clean.name }, () => clean(run));
  return { mode, ...totals };
}
