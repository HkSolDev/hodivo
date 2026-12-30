import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';
import { prisma, prismaRead } from '../db.js';
import { publishPendingOutbox } from './sync-outbox.js';

// Publishes one advertiser's changes, or without an ID a batch of any that wait.
export async function publishAdvertiserChanges(authUserId?: string) {
  // The committed outbox remains available to the existing admin retry route.
  if (process.env.SYNC_REDIS_URL || process.env.JOBS_REDIS_URL)
    await publishPendingOutbox({
      entityTypes: ['ADVERTISER'],
      entityId: authUserId,
    }).catch(() => {});
}

// Replicates an advertiser's drafts, campaigns, and payment orders from primary to
// the read replica. Syncing paymentOrder lets "My ads" derive checkoutStarted
// accurately from the replica without querying primary.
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
            include: {
              adDrafts: true,
              adCampaigns: { include: { paymentOrder: true } },
            },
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
      const campaignsWithOrders: string[] = [];
      for (const { paymentOrder, ...campaign } of adCampaigns) {
        const row = {
          ...campaign,
          creative: campaign.creative ?? Prisma.JsonNull,
        };
        await tx.adCampaign.upsert({
          where: { id: campaign.id },
          create: row,
          update: row,
        });
        if (paymentOrder) {
          campaignsWithOrders.push(campaign.id);
          await tx.adCampaignPaymentOrder.upsert({
            where: { campaignId: campaign.id },
            create: paymentOrder,
            update: paymentOrder,
          });
        }
      }
      await tx.adCampaignPaymentOrder.deleteMany({
        where: {
          campaign: { authUserId },
          campaignId: { notIn: campaignsWithOrders },
        },
      });
    },
    { timeout: 30_000 },
  );
}
