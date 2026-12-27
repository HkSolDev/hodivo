// Takes a video off the site, or puts it back, without deleting it. Done here
// and not by editing the table, so the read copy hears about it.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';

export async function setVideoHidden(
  db: PrismaClient,
  youtubeId: string,
  hidden: boolean,
  now = new Date(),
): Promise<number> {
  return db.$transaction(async (tx) => {
    // One video can be listed under several roles and stages.
    const rows = await tx.corporatePrepVideo.findMany({
      where: { youtubeId },
      select: { roleId: true },
    });
    await tx.corporatePrepVideo.updateMany({
      where: { youtubeId },
      data: { hiddenAt: hidden ? now : null },
    });
    for (const roleId of new Set(rows.map((row) => row.roleId))) {
      await recordSyncOutbox(tx, 'CORPORATE_ROLE', roleId);
    }
    return rows.length;
  });
}
