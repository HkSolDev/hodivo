import { prisma, prismaRead } from '../src/db.js';
import { syncAdvertiser } from '../src/lib/ad-replica.js';

async function backfill() {
  if (prisma === prismaRead)
    throw new Error('A separate SLAVE_DATABASE_URL is required.');

  let after = '';
  let processed = 0;
  for (;;) {
    const owners = await prisma.authUser.findMany({
      where: {
        id: { gt: after },
        OR: [
          { adDrafts: { some: {} } },
          { adCampaigns: { some: {} } },
          { accountTags: { has: 'ADVERTISER' } },
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 100,
    });
    if (owners.length === 0) break;
    for (const { id } of owners) {
      await syncAdvertiser(id);
      after = id;
      processed++;
    }
  }
  console.log(`Advertiser owners copied: ${processed}`);
}

backfill()
  .catch(() => {
    console.error('Advertiser replica backfill failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([prisma.$disconnect(), prismaRead.$disconnect()]);
  });
