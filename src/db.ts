import { PrismaClient } from '../generated/prisma/index.js';
import { PrismaPg } from '@prisma/adapter-pg';

function createAdapter(connectionString: string | undefined) {
  const schema = connectionString
    ? new URL(connectionString).searchParams.get('schema')
    : null;
  return new PrismaPg({ connectionString }, schema ? { schema } : undefined);
}

const adapter = createAdapter(process.env.DATABASE_URL);
export const prisma = new PrismaClient({ adapter });

// Read-only slave-db client for public reads; falls back to the master when unset.
const slaveUrl = process.env.SLAVE_DATABASE_URL?.trim();
export const prismaRead: PrismaClient =
  slaveUrl && slaveUrl !== process.env.DATABASE_URL?.trim()
    ? new PrismaClient({
        adapter: createAdapter(slaveUrl),
      })
    : prisma;
