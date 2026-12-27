import type { Prisma } from '../../../generated/prisma/index.js';

// Videos are shared between roles, so everything that writes them takes turns.
// ponytail: one lock for all preparation data. Writes are a few per day; split
// it by role if that stops being true.
export async function lockPrep(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('corporate-prep'))`;
}
