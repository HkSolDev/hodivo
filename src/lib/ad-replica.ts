import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';
import { prisma, prismaRead } from '../db.js';
import { publishPendingOutbox } from './sync-outbox.js';

export async function publishAdvertiserChanges(authUserId: string) {
  // The committed outbox remains available to the existing admin retry route.
  if (process.env.SYNC_REDIS_URL || process.env.JOBS_REDIS_URL)
    await publishPendingOutbox({
      entityTypes: ['ADVERTISER'],
      entityId: authUserId,
    }).catch(() => {});
}

export async function syncAdvertiser(
  authUserId: string,
  primary: PrismaClient = prisma,
  replica: PrismaClient = prismaRead,
) {
  if (primary === replica)
    throw new Error('Advertiser sync requires a separate replica.');

  await replica.$transaction(
    async (tx) => {
      // Serialize the snapshot read with replica writes so replay cannot restore stale data.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'advertiser:' + authUserId}, 0))`;
      const owner = await primary.$transaction(
        (source) =>
          source.authUser.findUnique({
            where: { id: authUserId },
            include: { adDrafts: true, adCampaigns: true },
          }),
        { isolationLevel: 'RepeatableRead' },
      );
      if (!owner) {
        await tx.adDraft.deleteMany({ where: { authUserId } });
        await tx.adCampaign.deleteMany({ where: { authUserId } });
        return;
      }

      const { adDrafts, adCampaigns, ...user } = owner;
      await tx.authUser.upsert({
        where: { id: authUserId },
        create: user,
        update: { accountTags: user.accountTags },
      });
      await tx.adDraft.deleteMany({
        where: {
          authUserId,
          draftId: { notIn: adDrafts.map((draft) => draft.draftId) },
        },
      });
      await tx.adCampaign.deleteMany({
        where: {
          authUserId,
          id: { notIn: adCampaigns.map((campaign) => campaign.id) },
        },
      });
      for (const draft of adDrafts) {
        const row = { ...draft, creative: draft.creative ?? Prisma.JsonNull };
        await tx.adDraft.upsert({
          where: { authUserId_draftId: { authUserId, draftId: draft.draftId } },
          create: row,
          update: row,
        });
      }
      for (const campaign of adCampaigns) {
        const row = {
          ...campaign,
          creative: campaign.creative ?? Prisma.JsonNull,
        };
        await tx.adCampaign.upsert({
          where: { id: campaign.id },
          create: row,
          update: row,
        });
      }
    },
    { timeout: 30_000 },
  );
}
