// What a page may show about a job in a list. Internal check fields stay out.
import type { Prisma } from '../../../generated/prisma/index.js';

export const cardSelect = {
  id: true,
  slug: true,
  title: true,
  field: true,
  countryCode: true,
  city: true,
  workMode: true,
  remoteScope: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  salaryPeriod: true,
  postedDate: true,
  publishedAt: true,
  company: { select: { name: true, slug: true, logoPath: true } },
} satisfies Prisma.CorporateJobSelect;

export type CardRow = Prisma.CorporateJobGetPayload<{
  select: typeof cardSelect;
}>;

// Money leaves the database as a decimal type; pages get plain numbers.
export function toCard<T extends Pick<CardRow, 'salaryMin' | 'salaryMax'>>({
  salaryMin,
  salaryMax,
  ...job
}: T) {
  return {
    ...job,
    salaryMin: salaryMin === null ? null : Number(salaryMin),
    salaryMax: salaryMax === null ? null : Number(salaryMax),
  };
}
