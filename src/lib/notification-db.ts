import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/index.js';

export const USER_JOB_TRACKING_CHECKPOINT_KEY = 'USER_JOB_TRACKING';

export function createPrismaClientFromUrl(
  connectionString: string,
): PrismaClient {
  const schema = new URL(connectionString).searchParams.get('schema');
  const adapter = new PrismaPg(
    { connectionString },
    schema ? { schema } : undefined,
  );
  return new PrismaClient({ adapter });
}

/**
 * Creates a PrismaClient strictly for the local notification database
 * (SLAVE_DATABASE_URL). Never falls back to DATABASE_URL (Neon).
 */
export function requireNotificationLocalPrisma(
  env: NodeJS.ProcessEnv = process.env,
): PrismaClient {
  const slaveUrl = env.SLAVE_DATABASE_URL?.trim();
  if (!slaveUrl) {
    throw new Error(
      'SLAVE_DATABASE_URL is required for the notification runtime.',
    );
  }
  const masterUrl = env.DATABASE_URL?.trim();
  if (masterUrl && slaveUrl === masterUrl) {
    throw new Error(
      'SLAVE_DATABASE_URL must differ from DATABASE_URL for the notification runtime.',
    );
  }
  return createPrismaClientFromUrl(slaveUrl);
}
