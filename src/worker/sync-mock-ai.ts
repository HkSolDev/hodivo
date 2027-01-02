import { Prisma, type PrismaClient } from '../../generated/prisma/index.js';

// Copies one explanation (with its votes) or one chat message to the replica.

const lock = (tx: Prisma.TransactionClient, id: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`;

export async function syncMockExplanation(
  id: string,
  master: PrismaClient,
  slave: PrismaClient,
): Promise<void> {
  await slave.$transaction(async (tx) => {
    // Lock before reading, so an older snapshot cannot overwrite a newer one.
    await lock(tx, id);
    const row = await master.mockExplanation.findUnique({
      where: { id },
      include: { votes: true },
    });
    if (!row) {
      await tx.mockExplanation.deleteMany({ where: { id } });
      return;
    }
    const { votes, content, ...rest } = row;
    const data = { ...rest, content: content ?? Prisma.DbNull };
    await tx.mockExplanation.upsert({
      where: { id },
      create: data,
      update: data,
    });
    await tx.mockExplanationVote.deleteMany({ where: { explanationId: id } });
    if (votes.length) await tx.mockExplanationVote.createMany({ data: votes });
  });
}

export async function syncMockChatMessage(
  id: string,
  master: PrismaClient,
  slave: PrismaClient,
): Promise<void> {
  const row = await master.mockChatMessage.findUnique({ where: { id } });
  if (!row) {
    await slave.mockChatMessage.deleteMany({ where: { id } });
    return;
  }
  await slave.mockChatMessage.upsert({
    where: { id },
    create: row,
    update: row,
  });
}

export async function backfillMockAi(
  master: PrismaClient,
  slave: PrismaClient,
) {
  const explanations = await master.mockExplanation.findMany({
    select: { id: true },
  });
  for (const { id } of explanations) {
    await syncMockExplanation(id, master, slave);
  }
  const messages = await master.mockChatMessage.findMany({
    select: { id: true },
  });
  for (const { id } of messages) await syncMockChatMessage(id, master, slave);
}
