import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { AnswerKeyStatus, Prisma } from '../generated/prisma/index.js';
import { authDatabase } from './helpers/auth-database.js';

const connection = process.env.TEST_DATABASE_URL;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

test('prisma schema and chronological dual-DB migration define ExamPaper, AnswerKeyStatus, Post.examKey, and ExamPaperCacheRevision', async () => {
  const schema = await readFile(
    new URL('../prisma/schema.prisma', import.meta.url),
    'utf8',
  );

  assert.match(
    schema,
    /enum AnswerKeyStatus\s*\{[\s\S]*NONE[\s\S]*PROVISIONAL[\s\S]*FINAL[\s\S]*\}/,
  );
  assert.match(
    schema,
    /model Post\s*\{[\s\S]*examKey\s+String\?[\s\S]*@@index\(\[examKey\]\)/,
  );
  assert.match(
    schema,
    /model ExamPaper\s*\{[\s\S]*@@unique\(\[examKey,\s*slug\]\)[\s\S]*@@index\(\[examKey\]\)/,
  );
  assert.match(
    schema,
    /model ExamPaperCacheRevision\s*\{[\s\S]*singleton\s+Boolean\s+@id/,
  );

  const migrationsDir = new URL('../prisma/migrations/', import.meta.url);
  const dirs = (await readdir(migrationsDir)).sort();
  const paperMigrations = dirs.filter((entry) =>
    /^\d{14}_add_previous_year_papers$/.test(entry),
  );
  assert.equal(paperMigrations.length, 1);
  assert.ok(
    paperMigrations[0] > '20261202163000_add_import_job_batches',
    `Expected ${paperMigrations[0]} to sort after 20261202163000_add_import_job_batches`,
  );

  const sql = await readFile(
    new URL(`${paperMigrations[0]}/migration.sql`, migrationsDir),
    'utf8',
  );
  assert.match(
    sql,
    /CREATE TYPE "AnswerKeyStatus" AS ENUM \('NONE', 'PROVISIONAL', 'FINAL'\)/,
  );
  assert.match(sql, /ALTER TABLE "Post" ADD COLUMN "examKey" TEXT/);
  assert.match(sql, /CREATE TABLE "ExamPaper"/);
  assert.match(sql, /CREATE TABLE "ExamPaperCacheRevision"/);
  assert.match(sql, /ON CONFLICT \("singleton"\) DO NOTHING/);
  assert.match(sql, /LANGUAGE plpgsql SET search_path FROM CURRENT/);
});

test(
  'isolated-schema replay seeds ExamPaperCacheRevision, enforces singleton CHECK, and creates expected indexes',
  { skip: !connection && 'Requires TEST_DATABASE_URL' },
  async (t) => {
    assert.ok(connection);
    const { client } = await authDatabase(t, connection);

    const revRows = await client.query<{
      singleton: boolean;
      revision: string;
    }>(
      'SELECT "singleton", "revision"::text AS revision FROM "ExamPaperCacheRevision"',
    );
    assert.equal(revRows.rowCount, 1);
    assert.equal(revRows.rows[0].singleton, true);
    assert.match(revRows.rows[0].revision, UUID_REGEX);

    await client.query(
      'INSERT INTO "ExamPaperCacheRevision" ("singleton") VALUES (true) ON CONFLICT ("singleton") DO NOTHING',
    );
    const revRowsAfterSeed = await client.query(
      'SELECT "singleton" FROM "ExamPaperCacheRevision"',
    );
    assert.equal(revRowsAfterSeed.rowCount, 1);

    await client.query('BEGIN');
    try {
      await assert.rejects(
        client.query(
          'INSERT INTO "ExamPaperCacheRevision" ("singleton") VALUES (false)',
        ),
        (error: unknown) =>
          error instanceof Error && 'code' in error && error.code === '23514',
      );
    } finally {
      await client.query('ROLLBACK');
    }

    const indexRows = await client.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()`,
    );
    const indexNames = new Set(indexRows.rows.map((row) => row.indexname));
    assert.ok(indexNames.has('Post_examKey_idx'));
    assert.ok(indexNames.has('ExamPaper_examKey_idx'));
    assert.ok(indexNames.has('ExamPaper_examKey_slug_key'));
  },
);

test(
  'ExamPaper enforces defaults, (examKey, slug) composite uniqueness, revision bumps, and rollback isolation',
  { skip: !connection && 'Requires TEST_DATABASE_URL' },
  async (t) => {
    assert.ok(connection);
    const { database, client } = await authDatabase(t, connection);

    const readRevision = async () => {
      const res = await client.query<{ revision: string }>(
        'SELECT "revision"::text AS revision FROM "ExamPaperCacheRevision" WHERE "singleton"',
      );
      assert.equal(res.rowCount, 1);
      return res.rows[0].revision;
    };

    const rev0 = await readRevision();

    const paper1 = await database.examPaper.create({
      data: {
        examKey: 'upsc-nda',
        slug: '2026-nda-1-mathematics',
        examName: 'UPSC NDA & NA',
        title: 'NDA & NA (I) 2026 Mathematics',
        year: 2026,
      },
    });
    assert.equal(paper1.answerKeyStatus, AnswerKeyStatus.NONE);
    assert.equal(paper1.autoCheckEnabled, true);
    assert.equal(paper1.isPublished, true);
    assert.equal(paper1.questionPaperR2Url, null);
    assert.equal(paper1.answerKeyR2Url, null);

    const rev1 = await readRevision();
    assert.notEqual(rev1, rev0);

    await assert.rejects(
      database.examPaper.create({
        data: {
          examKey: 'upsc-nda',
          slug: '2026-nda-1-mathematics',
          examName: 'UPSC NDA & NA',
          title: 'Duplicate Slug Under Same Exam',
          year: 2026,
        },
      }),
      (error: unknown) =>
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002',
    );

    const paperOtherExam = await database.examPaper.create({
      data: {
        examKey: 'upsc-cds',
        slug: '2026-nda-1-mathematics',
        examName: 'UPSC CDS',
        title: 'Same Slug Under Different ExamKey',
        year: 2026,
      },
    });
    assert.equal(paperOtherExam.examKey, 'upsc-cds');
    const rev2 = await readRevision();
    assert.notEqual(rev2, rev1);

    const updated = await database.examPaper.update({
      where: { id: paper1.id },
      data: {
        answerKeyStatus: AnswerKeyStatus.FINAL,
        autoCheckEnabled: false,
      },
    });
    assert.equal(updated.answerKeyStatus, AnswerKeyStatus.FINAL);
    assert.equal(updated.autoCheckEnabled, false);
    const rev3 = await readRevision();
    assert.notEqual(rev3, rev2);

    await database.examPaper.delete({ where: { id: paperOtherExam.id } });
    const rev4 = await readRevision();
    assert.notEqual(rev4, rev3);

    const countBeforeRollback = await database.examPaper.count();
    await assert.rejects(
      database.$transaction(async (tx) => {
        await tx.examPaper.create({
          data: {
            examKey: 'ssc-chsl',
            slug: '2026-ssc-chsl-tier-1',
            examName: 'SSC CHSL',
            title: 'SSC CHSL 2026 Tier-1',
            year: 2026,
          },
        });
        throw new Error('simulated rollback');
      }),
      /simulated rollback/,
    );
    assert.equal(await database.examPaper.count(), countBeforeRollback);
    assert.equal(await readRevision(), rev4);
  },
);

test(
  'Post mutations advance the paper cache revision only for an exam key or linked paper',
  { skip: !connection && 'Requires TEST_DATABASE_URL' },
  async (t) => {
    assert.ok(connection);
    const { database, client } = await authDatabase(t, connection);

    const readRevision = async () => {
      const res = await client.query<{ revision: string }>(
        'SELECT "revision"::text AS revision FROM "ExamPaperCacheRevision" WHERE "singleton"',
      );
      assert.equal(res.rowCount, 1);
      return res.rows[0].revision;
    };

    const source = await database.source.create({
      data: {
        name: 'UPSC Official',
        url: `https://upsc.gov.in/notice-${randomUUID()}`,
      },
    });

    const linkedPost = await database.post.create({
      data: {
        sourceId: source.id,
        postName: 'Linked Notice',
      },
    });
    const linkedPaper = await database.examPaper.create({
      data: {
        examKey: 'ssc-chsl',
        slug: '2026-chsl-linked-paper',
        examName: 'SSC CHSL',
        title: 'SSC CHSL 2026 Linked Paper',
        year: 2026,
        jobId: linkedPost.id,
      },
    });
    const linkedRevision = await readRevision();
    await database.post.delete({ where: { id: linkedPost.id } });
    const unlinkedPaper = await database.examPaper.findUniqueOrThrow({
      where: { id: linkedPaper.id },
    });
    assert.equal(unlinkedPaper.jobId, null);
    assert.notEqual(await readRevision(), linkedRevision);

    const rev0 = await readRevision();

    const nullPost = await database.post.create({
      data: {
        sourceId: source.id,
        postName: 'General Administrative Post',
      },
    });
    assert.equal(nullPost.examKey, null);
    assert.equal(await readRevision(), rev0);

    await database.post.update({
      where: { id: nullPost.id },
      data: { postName: 'General Administrative Post Revised' },
    });
    assert.equal(await readRevision(), rev0);

    await database.post.update({
      where: { id: nullPost.id },
      data: { examKey: 'upsc-nda' },
    });
    const rev1 = await readRevision();
    assert.notEqual(rev1, rev0);

    await database.post.update({
      where: { id: nullPost.id },
      data: { postName: 'UPSC NDA & NA (I) 2026' },
    });
    const rev2 = await readRevision();
    assert.notEqual(rev2, rev1);

    await database.post.delete({ where: { id: nullPost.id } });
    const rev3 = await readRevision();
    assert.notEqual(rev3, rev2);

    const taggedPost = await database.post.create({
      data: {
        sourceId: source.id,
        postName: 'SSC CHSL 2026',
        examKey: 'ssc-chsl',
      },
    });
    assert.equal(taggedPost.examKey, 'ssc-chsl');
    const rev4 = await readRevision();
    assert.notEqual(rev4, rev3);

    const nullPostTwo = await database.post.create({
      data: {
        sourceId: source.id,
        postName: 'Unlinked Notice',
        examKey: null,
      },
    });
    assert.equal(await readRevision(), rev4);
    await database.post.delete({ where: { id: nullPostTwo.id } });
    assert.equal(await readRevision(), rev4);
  },
);
