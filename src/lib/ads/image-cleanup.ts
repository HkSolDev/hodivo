import { Prisma } from '../../../generated/prisma/index.js';
import { prisma, prismaRead } from '../../db.js';
import {
  campaignArtworkFile,
  getAdDraftCutoff,
  hasArtworkStorage,
  listCampaignArtwork,
  removeAdArtwork,
  removeAdArtworkRevision,
} from '../ad-artwork.js';
import { publishAdvertiserChanges } from '../ad-replica.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const STOPPED_AD_DAYS = 10;
// Covers open pages, replica lag and an edit whose file is copied but not saved.
const REPLACED_FILE_DAYS = 1;
// Files of a removed ad are looked for again this long, in case a deletion failed.
const RETRY_DAYS = 30;
const BATCH_SIZE = 100;
const FIRST_ID = '00000000-0000-0000-0000-000000000000';

type Run = {
  now: Date;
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
  } catch (err) {
    run.totals.failed += 1;
    log('failed', {
      ...details,
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

async function eachBatch<T>(
  run: Run,
  find: (after: string) => Promise<T[]>,
  idOf: (row: T) => string,
  work: (rows: T[]) => Promise<void>,
) {
  let after = FIRST_ID;
  while (true) {
    const rows = await find(after);
    if (rows.length) await attempt(run, { after }, () => work(rows));
    if (rows.length < BATCH_SIZE) return;
    after = idOf(rows[rows.length - 1]);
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

async function removeFiles(run: Run, campaign: Campaign, files: string[]) {
  for (const file of files) {
    const details = { campaignId: campaign.id, file };
    await attempt(run, details, async () => {
      if (run.remove)
        await removeAdArtworkRevision(
          'campaign',
          campaign.authUserId,
          campaign.id,
          file,
        );
      run.totals.files += 1;
      log(run.remove ? 'deleted' : 'would_delete', details);
    });
  }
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
    (after) =>
      prisma.adDraft.findMany({
        where: { draftId: { gt: after }, OR: [abandoned, applied] },
        orderBy: { draftId: 'asc' },
        take: BATCH_SIZE,
        select,
      }),
    (row) => row.draftId,
    async (rows) => {
      const keysOf = (drafts: typeof rows) =>
        drafts.map(({ authUserId, draftId }) => ({ authUserId, draftId }));
      // Marking first makes every later save or use of an abandoned draft fail.
      const drafts = run.remove
        ? [
            ...(await prisma.adDraft.updateManyAndReturn({
              where: { ...abandoned, OR: keysOf(rows) },
              data: { artworkRemovedAt: run.now, updatedAt: new Date(0) },
              select,
            })),
            ...rows.filter((row) => row.submittedAt),
          ]
        : rows;
      const done: typeof rows = [];
      for (const draft of drafts) {
        const { authUserId, draftId } = draft;
        await attempt(run, { draftId }, async () => {
          if (run.remove) await removeAdArtwork('draft', authUserId, draftId);
          run.totals.drafts += 1;
          log(run.remove ? 'deleted' : 'would_delete', { draftId });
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
    AND: [
      {
        OR: [
          { deletedAt: before },
          { deletedAt: null, deliveryState: 'paused', pausedAt: before },
          { deletedAt: null, deliveryState: 'rejected', rejectedAt: before },
        ],
      },
      {
        OR: [
          { artworkRemovedAt: null },
          { artworkRemovedAt: { gt: daysBefore(run.now, RETRY_DAYS) } },
        ],
      },
    ],
  };
  // An edit of a paused ad starts its 10 days again.
  const withoutRecentEdit = async (
    db: Prisma.TransactionClient,
    rows: Campaign[],
  ) => {
    const edits = await lastEdits(db, rows);
    return rows.filter((row) => {
      const editedAt = edits.get(row.id);
      return !editedAt || editedAt <= cutoff;
    });
  };
  // Marks the ads as removed before any file goes, so a resume that comes later is
  // refused. The state is read again under the lock.
  const claim = (ids: string[]) =>
    prisma.$transaction(async (tx) => {
      const locked = await lockIdleCampaigns(tx, ids);
      const rows = await withoutRecentEdit(
        tx,
        await tx.adCampaign.findMany({
          where: { ...stopped, id: { in: locked } },
          select: campaignFields,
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
      return rows;
    });
  await eachBatch(
    run,
    (after) =>
      prisma.adCampaign.findMany({
        where: { ...stopped, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        select: campaignFields,
      }),
    (row) => row.id,
    async (rows) => {
      const campaigns = run.remove
        ? await claim(rows.map((row) => row.id))
        : await withoutRecentEdit(prisma, rows);
      if (run.remove) await publishAdvertiserChanges();
      for (const campaign of campaigns) {
        const { id, authUserId, creative } = campaign;
        await attempt(run, { campaignId: id }, async () => {
          const files = await listCampaignArtwork(authUserId, id);
          // A new file that is not the ad's own belongs to an edit being saved now.
          const removable = files.filter(
            ({ file, modifiedAt }) =>
              file === campaignArtworkFile(creative) || modifiedAt <= oldFile,
          );
          await removeFiles(
            run,
            campaign,
            removable.map(({ file }) => file),
          );
        });
      }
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
    const open = await db.adDelivery.findMany({
      where: {
        campaignId: { in: ids },
        artworkFile: { not: null },
        expiresAt: { gt: run.now },
      },
      distinct: ['campaignId', 'artworkFile'],
      select: { campaignId: true, artworkFile: true },
    });
    return campaigns
      .filter(({ id }) => {
        const editedAt = edits.get(id);
        return !editedAt || editedAt <= cutoff;
      })
      .map((campaign) => ({
        campaign,
        inUse: new Set<string | null>([
          campaignArtworkFile(campaign.creative),
          ...open
            .filter((row) => row.campaignId === campaign.id)
            .map((row) => row.artworkFile),
        ]),
      }));
  };
  await eachBatch(
    run,
    (after) =>
      prisma.adCampaign.findMany({
        where: {
          id: { gt: after },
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
    (row) => row.id,
    async (rows) => {
      // Ads are chosen from the replica, so a replica far behind still needs its file.
      const replicaFiles = new Map(
        (
          await prismaRead.adCampaign.findMany({
            where: { id: { in: rows.map((row) => row.id) } },
            select: campaignFields,
          })
        ).map((row) => [row.id, campaignArtworkFile(row.creative)]),
      );
      const oldFiles = new Map<string, string[]>();
      for (const { id, authUserId } of rows)
        await attempt(run, { campaignId: id }, async () => {
          const files = (await listCampaignArtwork(authUserId, id))
            .filter(({ modifiedAt }) => modifiedAt <= cutoff)
            .map(({ file }) => file)
            .filter((file) => file !== replicaFiles.get(id));
          if (files.length) oldFiles.set(id, files);
        });
      if (!oldFiles.size) return;
      const ids = [...oldFiles.keys()];
      const checked = run.remove
        ? await prisma.$transaction(async (tx) =>
            filesInUse(tx, await lockIdleCampaigns(tx, ids)),
          )
        : await filesInUse(prisma, ids);
      // Safe after the lock: an edit never goes back to an earlier file.
      for (const { campaign, inUse } of checked)
        await removeFiles(
          run,
          campaign,
          (oldFiles.get(campaign.id) ?? []).filter((file) => !inUse.has(file)),
        );
    },
  );
}

// Daily job. HODIVO_AD_IMAGE_CLEANUP=delete removes files, =report only logs what
// would go, and anything else does nothing.
export async function cleanupAdImages({ now = new Date() } = {}) {
  const mode = process.env.HODIVO_AD_IMAGE_CLEANUP;
  const totals = { drafts: 0, stoppedAds: 0, files: 0, failed: 0 };
  if (mode !== 'delete' && mode !== 'report') return { mode: 'off', ...totals };
  // Without the storage settings every folder looks empty, and ads would be marked
  // as removed while their files stay.
  if (!hasArtworkStorage()) throw new Error('Ad image storage is not set up.');
  const run: Run = { now, remove: mode === 'delete', totals };
  for (const clean of [cleanDrafts, cleanStoppedAds, cleanReplacedFiles])
    await attempt(run, { step: clean.name }, () => clean(run));
  return { mode, ...totals };
}
