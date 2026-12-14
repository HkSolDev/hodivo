import 'dotenv/config';
import { prisma, prismaRead } from '../src/db.js';
import { runNotificationBootstrap } from '../src/worker/sync-worker.js';

async function main() {
  const counts = await runNotificationBootstrap(
    prisma,
    prismaRead,
    process.env,
  );
  console.log('notification-slave bootstrap complete:', JSON.stringify(counts));
}

main()
  .catch((error) => {
    console.error('notification-slave bootstrap failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([prisma.$disconnect(), prismaRead.$disconnect()]);
  });
