import type { Prisma } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';

// A shared video changed: every role showing it must be copied again.
export async function queueVideoRoles(
  tx: Prisma.TransactionClient,
  videoId: string,
): Promise<void> {
  const places = await tx.corporateStageVideo.findMany({
    where: { videoId },
    select: { stage: { select: { roleId: true } } },
  });
  for (const roleId of new Set(places.map((place) => place.stage.roleId))) {
    await recordSyncOutbox(tx, 'CORPORATE_ROLE', roleId);
  }
}
