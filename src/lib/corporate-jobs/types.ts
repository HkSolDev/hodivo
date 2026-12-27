// Shapes the corporate job rules work on. Kept free of Prisma so the rules test
// without a database.

export type CheckResult = 'SEEN' | 'GONE' | 'FAILED';

export type CorporateJobState = {
  status: 'LIVE' | 'EXPIRED' | 'REMOVED';
  publishedAt: Date;
  lastSeenAt: Date;
  lastCheckedAt: Date;
  failedChecks: number;
  removedAt: Date | null;
};

export type CorporateJobIdentity = {
  companyId: string;
  employerJobId: string | null;
  sourceUrl: string;
  locationKey: string;
  lastSeenAt?: Date;
};
