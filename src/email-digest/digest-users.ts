import type { PrismaClient } from '../../generated/prisma/index.js';
import { governmentWhere } from '../lib/interests.js';

export type DigestUser = {
  userId: string;
  email: string;
  name: string;
  /** Saved and applied jobs, listed first in that person's email. */
  trackedPostIds: string[];
};

const PAGE_SIZE = 100;

/** Signed-up government job seekers with a verified address. See governmentWhere for who that is. */
export async function listDigestUsers(
  database: PrismaClient,
  cursor: string | null,
): Promise<{ users: DigestUser[]; nextCursor: string | null }> {
  const rows = await database.authUser.findMany({
    where: {
      emailVerified: true,
      ...governmentWhere,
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
