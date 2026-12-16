import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { prisma } from '../src/db.js';
import {
  importMockTestPapers,
  importMockTestsV0,
} from '../src/lib/mock-test-importer.js';

function parseCliArgs(argv: readonly string[]): {
  v0Only: boolean;
  paperIds: string[];
} {
  let v0Only = false;
  const paperIds: string[] = [];

  for (const arg of argv) {
    if (arg === '--v0-only') {
      v0Only = true;
    } else if (arg.startsWith('--paper=')) {
      const value = arg.slice('--paper='.length).trim();
      for (const id of value.split(',')) {
        const trimmed = id.trim();
        if (trimmed) paperIds.push(trimmed);
      }
    }
  }

  return { v0Only, paperIds };
}

function createSlavePrismaIfConfigured(): PrismaClient | null {
  const masterUrl = process.env.DATABASE_URL?.trim();
  const slaveUrl = process.env.SLAVE_DATABASE_URL?.trim();
  if (!slaveUrl || slaveUrl === masterUrl) return null;

  const schema = new URL(slaveUrl).searchParams.get('schema');
  const adapter = new PrismaPg(
    { connectionString: slaveUrl },
    schema ? { schema } : undefined,
  );
  return new PrismaClient({ adapter });
}

async function importIntoTarget(
  targetName: 'primary' | 'slave',
  database: PrismaClient,
  options: { v0Only: boolean; paperIds: string[] },
) {
  const v0Summary = await importMockTestsV0(database);
  if (options.v0Only) {
    return {
      target: targetName,
      ruleId: v0Summary.ruleId,
      v0SetId: v0Summary.setId,
      v0QuestionCount: v0Summary.questionIds.length,
      importedSets: 0,
      importedQuestions: 0,
    };
  }

  const bankSummary = await importMockTestPapers(database, {
    paperIds: options.paperIds.length > 0 ? options.paperIds : undefined,
  });

  return {
    target: targetName,
    ruleId: bankSummary.ruleId,
    v0SetId: v0Summary.setId,
    v0QuestionCount: v0Summary.questionIds.length,
    importedSets: bankSummary.importedSets,
    importedQuestions: bankSummary.importedQuestions,
    papers: bankSummary.paperSummaries,
  };
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2));
  const slave = createSlavePrismaIfConfigured();

  try {
    const results = [await importIntoTarget('primary', prisma, options)];
    if (slave) {
      results.push(await importIntoTarget('slave', slave, options));
    }
    console.log(JSON.stringify({ status: 'ok', results }));
  } finally {
    await prisma.$disconnect();
    if (slave) await slave.$disconnect();
  }
}

main().catch((error) => {
  console.error('Mock tests import failed:', error);
  process.exitCode = 1;
});
