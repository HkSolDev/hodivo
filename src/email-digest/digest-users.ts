import type { PrismaClient } from '../../generated/prisma/index.js';

export type DigestUser = {
  userId: string;
  email: string;
  name: string;
  /** Saved and applied jobs, listed first in that person's email. */
  trackedPostIds: string[];
};

const PAGE_SIZE = 100;

/** Signed-up job seekers with a verified address. Advertiser-only accounts are left out. */
export async function listDigestUsers(
  database: PrismaClient,
  cursor: string | null,
): Promise<{ users: DigestUser[]; nextCursor: string | null }> {
  const rows = await database.authUser.findMany({
    where: {
      emailVerified: true,
      OR: [
        { accountTags: { has: 'STUDENT' } },
        { NOT: { accountTags: { has: 'ADVERTISER' } } },
      ],
      ...(cursor ? { id: { gt: cursor } } : {}),
    },
    orderBy: { id: 'asc' },
    take: PAGE_SIZE + 1,
    select: {
      id: true,
      email: true,
      name: true,
      savedJobs: { select: { postId: true } },
      appliedJobs: { select: { postId: true } },
    },
  });
  const page = rows.slice(0, PAGE_SIZE);
  return {
    users: page.map((row) => ({
      userId: row.id,
      email: row.email,
      name: row.name,
      trackedPostIds: [
        ...new Set(
          [...row.savedJobs, ...row.appliedJobs].map((job) => job.postId),
        ),
      ],
    })),
    nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
  };
}
