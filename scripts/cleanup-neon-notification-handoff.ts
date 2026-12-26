import 'dotenv/config';
import { prisma } from '../src/db.js';
import { cleanupNeonNotificationHandoff } from '../src/lib/notification-cleanup.js';

async function main() {
  try {
    const result = await cleanupNeonNotificationHandoff({ database: prisma });
    console.log(
      'neon-notification-handoff-cleanup complete:',
      JSON.stringify(result),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('neon-notification-handoff-cleanup failed:', error);
  process.exitCode = 1;
});
