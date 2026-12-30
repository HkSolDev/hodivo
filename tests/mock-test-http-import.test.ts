import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import Fastify from 'fastify';
import { PrismaClient } from '../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import { importPapersOverHttp } from '../src/lib/mock-test-http-import';
import { loadCuratedPaperFixtures } from '../src/lib/mock-test-importer';
import { registerImportMockTestsRoutes } from '../src/routes/import-mock-tests';

const TOKEN = 'test-token-for-the-http-import-test';
const skip = !process.env.DATABASE_URL && 'DATABASE_URL is required.';

async function withImportApi(
  run: (db: PrismaClient, url: string) => Promise<void>,
) {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  });
  const app = Fastify({ bodyLimit: 5_000_000 });
  registerImportMockTestsRoutes(
    app,
    { INGEST_TOKEN: TOKEN },
    { database: db, slaveDatabase: null },
  );
  try {
    await run(db, await app.listen({ host: '127.0.0.1', port: 0 }));
  } finally {
    await app.close();
    await db.$disconnect();
  }
}

const fixtures = (examKey: string, years: readonly number[]) =>
  loadCuratedPaperFixtures().filter(
    (f) =>
      f.exam.examKey === examKey && years.includes(f.sourcePaper.examCycleYear),
  );

test('GATE EE practice shows marks after an HTTP import', { skip }, () =>
  withImportApi(async (db, url) => {
    const where = { examKey: 'gate-ee' };
    await db.mockTestAttempt.deleteMany({ where: { set: where } });
    await db.mockTestSet.deleteMany({ where });
    await db.examRuleVersion.deleteMany({ where });

    await importPapersOverHttp(
      url,
      TOKEN,
      fixtures('gate-ee', [2023, 2024, 2025]),
    );

    const store = createMockTestDbAttemptStore(db);
    for (const [setSlug, total] of [
      ['2023', 98],
      ['2024', 97],
      ['2025', 98],
    ] as const) {
      const mine = { ...where, setSlug, ownerToken: 'http-import-owner' };
      const started = await store.startAttempt(mine);
      assert.ok(started);
      const result = await store.submitAttempt({
        ...mine,
        attemptId: started.attemptId,
        answers: {},
      });
      assert.equal(result?.marksBasis, 'practice');
      assert.equal(result.maxMarksScaled, total * 3);
    }
    await db.mockTestAttempt.deleteMany({
      where: { ownerToken: 'http-import-owner' },
    });
  }),
);

test('HTTP import keeps older SSC CGL papers rule-bound', { skip }, () =>
  withImportApi(async (db, url) => {
    const papers = fixtures('ssc-cgl', [2022, 2023, 2025]);
    assert.equal(papers.length, 6);
    await importPapersOverHttp(url, TOKEN, papers);
    for (const { sourcePaper } of papers) {
      const set = await db.mockTestSet.findUniqueOrThrow({
        where: { id: `ssc-cgl:${sourcePaper.setSlug}` },
      });
      assert.equal(set.ruleVersionId, 'ssc-cgl-tier-2-paper-1-2024-v1');
      assert.equal(set.isCountOnly, false);
    }
  }),
);
