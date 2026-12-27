// Takes a video off the site, or puts it back, without deleting it. Done here
// and not by editing the table, so the read copy hears about it.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { lockPrep } from './prep-lock.js';
import { queueVideoRoles } from './queue-video-roles.js';

export async function setVideoHidden(
  db: PrismaClient,
  youtubeId: string,
  hidden: boolean,
  now = new Date(),
): Promise<number> {
  return db.$transaction(async (tx) => {
    await lockPrep(tx);
    const video = await tx.corporateVideo.findUnique({ where: { youtubeId } });
    if (!video) return 0;
    await tx.corporateVideo.update({
      where: { id: video.id },
      data: { hiddenAt: hidden ? now : null },
    });
    await queueVideoRoles(tx, video.id);
    return 1;
  });
}
