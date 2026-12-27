// The one database form of "may the public see this job". Matches isVisible().
import type { Prisma } from '../../../generated/prisma/index.js';
import { VISIBLE_DAYS } from './visibility.js';

export function visibleWhere(now: Date) {
  return {
    status: 'LIVE',
    publishedAt: {
      gt: new Date(now.getTime() - VISIBLE_DAYS * 86_400_000),
      lte: now,
    },
    company: { removalRequestedAt: null },
  } satisfies Prisma.CorporateJobWhereInput;
}
