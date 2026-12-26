import 'dotenv/config';
import { requireNotificationLocalPrisma } from '../lib/notification-db.js';
import { sendPilotDeliveryOnce } from '../lib/notification-delivery-pilot.js';

async function main() {
  const deliveryId = process.argv[2]?.trim() ?? '';
  if (!deliveryId) {
    throw new Error('Usage: pnpm send:notification-pilot <deliveryId>');
  }

  const slave = requireNotificationLocalPrisma(process.env);
  try {
    const result = await sendPilotDeliveryOnce({
      deliveryId,
      slave,
      env: process.env,
    });
    console.log(JSON.stringify(result));
    if (result.status !== 'sent') {
      process.exitCode = 1;
    }
  } finally {
    await slave.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Notification pilot send failed',
  );
  process.exitCode = 1;
});
