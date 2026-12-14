import 'dotenv/config';
import { cleanupExpiredNotificationOutbox } from '../src/lib/notification-cleanup.js';
import { requireNotificationLocalPrisma } from '../src/lib/notification-db.js';

async function main() {
  const slave = requireNotificationLocalPrisma(process.env);
  try {
    const result = await cleanupExpiredNotificationOutbox({ database: slave });
    console.log('notification-cleanup complete:', JSON.stringify(result));
  } finally {
    await slave.$disconnect();
  }
}

main().catch((error) => {
  console.error('notification-cleanup failed:', error);
  process.exitCode = 1;
});
