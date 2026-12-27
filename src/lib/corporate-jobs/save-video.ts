// Writes one checked video. Videos are added or refreshed, never removed.
import type { PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import type { ParsedCorporateVideo } from './parse-video.js';
import { roleKey } from './role-key.js';
import type { SaveResult } from './save-job.js';

export async function saveCorporateVideo(
  db: PrismaClient,
  { field, role, stage, youtubeId, ...details }: ParsedCorporateVideo,
  now = new Date(),
): Promise<SaveResult> {
  return db.$transaction(async (tx): Promise<SaveResult> => {
    // Only roles that jobs have brought in, so a video is never left unlinked.
    const found = await tx.corporateRole.findUnique({
      where: { field_key: { field, key: roleKey(role) } },
    });
    if (!found) return { outcome: 'rejected', errors: ['role'] };

    const where = {
      roleId_stage_youtubeId: { roleId: found.id, stage, youtubeId },
    };
    const known = await tx.corporatePrepVideo.findUnique({ where });
    // ponytail: two sends of one video within moments, the later write wins.
    // Order by YouTube's read time if several workers ever refresh at once.
    // hiddenAt is not in the update, so a video hidden by hand stays hidden.
    await tx.corporatePrepVideo.upsert({
      where,
      create: {
        ...details,
        roleId: found.id,
        stage,
        youtubeId,
        refreshedAt: now,
      },
      update: { ...details, refreshedAt: now },
    });
    await recordSyncOutbox(tx, 'CORPORATE_ROLE', found.id);
    return { outcome: known ? 'updated' : 'created' };
  });
}
