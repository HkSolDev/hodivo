import 'dotenv/config';
import { prisma, prismaRead } from '../src/db.js';
import { cleanupAdImages } from '../src/lib/ads/image-cleanup.js';

async function main() {
  try {
    const result = await cleanupAdImages();
    console.log('ad-image-cleanup complete:', JSON.stringify(result));
    // Failed items are retried next run; the exit code makes them visible.
    if (result.failed) process.exitCode = 1;
  } finally {
    await Promise.all([prisma.$disconnect(), prismaRead.$disconnect()]);
  }
}

main().catch((error) => {
  console.error('ad-image-cleanup failed:', error);
  process.exitCode = 1;
});
