// Copies one company and its jobs to the read database the public pages use.
import type { PrismaClient } from '../../../generated/prisma/index.js';

// ponytail: rewrites all of the company's jobs each time. If companies hold
// thousands of rows, copy only those checked since the last sync.
export async function syncCorporateCompany(
  companyId: string,
  master: PrismaClient,
  slave: PrismaClient,
): Promise<void> {
  await slave.$transaction(
    async (tx) => {
      // Locked before the read: otherwise an older read could be written last
      // and undo a newer one.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId}))`;
      const company = await master.corporateCompany.findUnique({
        where: { id: companyId },
        include: { jobs: { include: { role: true } } },
      });
      if (!company) {
        await tx.corporateJob.deleteMany({ where: { companyId } });
        await tx.corporateCompany.deleteMany({ where: { id: companyId } });
        return;
      }
      const { jobs, ...data } = company;
      // Rows that gained an employer ID go first: that frees their page
      // address for a newer row without one.
      jobs.sort((a, b) => Number(!a.employerJobId) - Number(!b.employerJobId));

      await tx.corporateCompany.upsert({
        where: { id: data.id },
        create: data,
        update: data,
      });
      // Roles never change once made, so copying the missing ones is enough.
      await tx.corporateRole.createMany({
        data: jobs.map((job) => job.role),
        skipDuplicates: true,
      });
      await tx.corporateJob.deleteMany({
        where: { companyId, id: { notIn: jobs.map((job) => job.id) } },
      });
      for (const { role: _copied, ...job } of jobs) {
        await tx.corporateJob.upsert({
          where: { id: job.id },
          create: job,
          update: job,
        });
      }
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}
