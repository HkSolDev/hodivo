import { pathToFileURL } from 'node:url';
import type { PrismaClient } from '../generated/prisma/index.js';
import type { LookupAdapters } from '../src/lib/official-source-lookup.js';
import {
  createGeminiProposalAdapter,
  createGeminiSearchAdapter,
  createLiveFetchPageAdapter,
} from '../src/lib/official-source-live-adapters.js';
import {
  runDueSelfFillRetries,
  type SelfFillPostCommitHooks,
  type SelfFillRunResult,
} from '../src/lib/official-source-self-fill-service.js';

const DEFAULT_RETRY_BATCH_LIMIT = 5;

export async function runDeadlineSelfFillRetryEntryPoint(options: {
  prisma: PrismaClient;
  adapters?: LookupAdapters;
  limit?: number;
  now?: Date;
  hooks?: SelfFillPostCommitHooks;
}): Promise<SelfFillRunResult[]> {
  const adapters: LookupAdapters = options.adapters ?? {
    search: createGeminiSearchAdapter(),
    fetchPage: createLiveFetchPageAdapter(),
    proposeFromOfficialSection: createGeminiProposalAdapter(),
  };

  return runDueSelfFillRetries({
    prisma: options.prisma,
    adapters,
    limit: options.limit ?? DEFAULT_RETRY_BATCH_LIMIT,
    now: options.now,
    hooks: options.hooks,
  });
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const [{ default: dotenv }, { prisma }] = await Promise.all([
    import('dotenv'),
    import('../src/db.js'),
  ]);
  dotenv.config();
  try {
    const limit = Number(
      process.env.SELF_FILL_RETRY_LIMIT ?? DEFAULT_RETRY_BATCH_LIMIT,
    );
    const results = await runDeadlineSelfFillRetryEntryPoint({
      prisma,
      limit:
        Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_RETRY_BATCH_LIMIT,
    });
    console.log(
      JSON.stringify({ processed: results.length, results }, null, 2),
    );
  } finally {
    await prisma.$disconnect();
  }
}
