// The one database form of "may the public see this job". Matches isVisible().
import type { Prisma } from '../../../generated/prisma/index.js';
import { DAY_MS, startOfUtcDay, VISIBLE_DAYS } from './visibility.js';

export function visibleWhere(now: Date) {
  return {
    status: 'LIVE',
    publishedAt: {
      gt: new Date(now.getTime() - VISIBLE_DAYS * DAY_MS),
      lte: now,
    },
    company: { removalRequestedAt: null },
    OR: [
      { closingDate: null },
      { closingDate: { gte: new Date(startOfUtcDay(now)) } },
    ],
  } satisfies Prisma.CorporateJobWhereInput;
}
