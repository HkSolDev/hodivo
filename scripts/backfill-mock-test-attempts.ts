import 'dotenv/config';
import { prisma, prismaRead } from '../src/db.js';
import { syncMockTestAttempt } from '../src/worker/sync-worker.js';

async function backfill() {
  if (prisma === prismaRead) {
    throw new Error('A separate SLAVE_DATABASE_URL is required.');
  }

  let lastId: string | undefined;
  let synced = 0;
  while (true) {
    const attempts = await prisma.mockTestAttempt.findMany({
      where: lastId ? { id: { gt: lastId } } : undefined,
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 100,
    });
    if (!attempts.length) break;
    for (const { id } of attempts) {
      await syncMockTestAttempt(id);
      synced++;
      lastId = id;
    }
  }
  console.log(`Mock-test attempts processed: ${synced}`);
}

backfill()
  .catch(() => {
    console.error('Mock-test attempt backfill failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([prisma.$disconnect(), prismaRead.$disconnect()]);
  });
