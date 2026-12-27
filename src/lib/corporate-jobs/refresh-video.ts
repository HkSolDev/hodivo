// Takes YouTube's current title and thumbnail for a video we already hold.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import type { ParsedCorporateVideo } from './parse-video.js';
import { lockPrep } from './prep-lock.js';
import { queueVideoRoles } from './queue-video-roles.js';
import type { SaveResult } from './save-job.js';

export async function refreshVideo(
  db: PrismaClient,
  { youtubeId, ...about }: ParsedCorporateVideo,
  now = new Date(),
): Promise<SaveResult> {
  return db.$transaction(async (tx): Promise<SaveResult> => {
    await lockPrep(tx);
    // New videos arrive only inside a roadmap, so each one has a place.
    const known = await tx.corporateVideo.findUnique({ where: { youtubeId } });
    if (!known) return { outcome: 'rejected', errors: ['youtubeId'] };
    await tx.corporateVideo.update({
      where: { id: known.id },
      data: { ...about, refreshedAt: now },
    });
    await queueVideoRoles(tx, known.id);
    return { outcome: 'updated' };
  });
}
