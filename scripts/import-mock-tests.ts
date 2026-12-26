import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { prisma } from '../src/db.js';
import {
  importMockTestPapers,
  importMockTestsV0,
  loadCuratedPaperFixtures,
  loadVerifiedRulesFromDisk,
  type RawExamRuleJson,
} from '../src/lib/mock-test-importer.js';
import { notifyMockTestsRevalidated } from '../src/lib/notify-jobs-revalidation.js';

function parseCliArgs(argv: readonly string[]): {
  v0Only: boolean;
  paperIds: string[];
  httpBaseUrl: string | null;
} {
  let v0Only = false;
  const paperIds: string[] = [];
  let httpBaseUrl: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--v0-only') {
      v0Only = true;
    } else if (arg.startsWith('--paper=')) {
      const value = arg.slice('--paper='.length).trim();
      for (const id of value.split(',')) {
        const trimmed = id.trim();
        if (trimmed) paperIds.push(trimmed);
      }
    } else if (arg === '--http') {
      httpBaseUrl = argv[i + 1]?.trim().replace(/\/+$/, '') ?? null;
      i += 1;
    } else if (arg.startsWith('--http=')) {
      httpBaseUrl = arg.slice('--http='.length).trim().replace(/\/+$/, '');
    }
  }

  return { v0Only, paperIds, httpBaseUrl };
}

async function importViaHttp(
  baseUrl: string,
  paperIds: readonly string[],
): Promise<void> {
  const token = process.env.INGEST_TOKEN?.trim();
  if (!token) {
    throw new Error('INGEST_TOKEN is required when using --http.');
  }

  const rules = loadVerifiedRulesFromDisk();
  const rulesByExamKey = new Map<string, RawExamRuleJson>();
  for (const rule of rules) {
    if (!rulesByExamKey.has(rule.examKey)) {
      rulesByExamKey.set(rule.examKey, rule);
    }
  }
  const allFixtures = loadCuratedPaperFixtures();
  let selected = allFixtures;
  if (paperIds.length > 0) {
    const byId = new Map(
      allFixtures.map((f) => [f.sourcePaper.sourcePaperId, f]),
    );
    selected = paperIds.map((id) => {
      const match = byId.get(id);
      if (!match) throw new Error(`Curated paper fixture "${id}" not found.`);
      return match;
    });
  }

  const endpoint = `${baseUrl}/api/admin/import-mock-tests`;
  const results = [];
  const sentRules = new Set<string>();
  for (const paper of selected) {
    const matchingRule = rulesByExamKey.get(paper.exam.examKey);
    const allOfficialFinal =
      paper.questions.length > 0 &&
      paper.questions.every((q) => q.answerSource === 'official_final');
    const ruleBound = Boolean(matchingRule && allOfficialFinal);
    const includeRule =
      ruleBound && matchingRule && !sentRules.has(matchingRule.id);
    if (includeRule && matchingRule) sentRules.add(matchingRule.id);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        ...(includeRule ? { rule: matchingRule } : {}),
        paper,
        mode: ruleBound ? 'rule-bound' : 'count-only',
        ruleVersionId: ruleBound && matchingRule ? matchingRule.id : null,
      }),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} importing ${paper.sourcePaper.sourcePaperId}: ${text}`,
      );
    }
    results.push(JSON.parse(text));
  }
  console.log(JSON.stringify({ status: 'ok', mode: 'http', results }));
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
  if (options.httpBaseUrl) {
    await importViaHttp(options.httpBaseUrl, options.paperIds);
    return;
  }

  const slave = createSlavePrismaIfConfigured();

  try {
    const results = [await importIntoTarget('primary', prisma, options)];
    if (slave) {
      results.push(await importIntoTarget('slave', slave, options));
    }
    const examKeys = options.v0Only
      ? ['ssc-cgl']
      : Array.from(
          new Set(
            loadCuratedPaperFixtures()
              .filter(
                (f) =>
                  options.paperIds.length === 0 ||
                  options.paperIds.includes(f.sourcePaper.sourcePaperId),
              )
              .map((f) => f.exam.examKey),
          ),
        );
    for (const examKey of examKeys) {
      await notifyMockTestsRevalidated(process.env, { examKey });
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
