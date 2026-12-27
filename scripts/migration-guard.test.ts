import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// These indexes are written by hand, so Prisma does not know them and adds a
// DROP to the next generated migration.
const HAND_WRITTEN = [
  'StudyResourceMatch_resource_scope_key',
  'CorporateJob_page_without_employer_id_key',
];

await test('no migration drops a hand-written index', () => {
  for (const name of readdirSync('prisma/migrations')) {
    const file = `prisma/migrations/${name}/migration.sql`;
    if (!existsSync(file)) continue;
    const sql = readFileSync(file, 'utf8');
    for (const index of HAND_WRITTEN) {
      assert.ok(!sql.includes(`DROP INDEX "${index}"`), `${name}: ${index}`);
    }
  }
});
