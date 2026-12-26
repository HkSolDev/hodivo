// Runs the site's own importer validation, one update at a time.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const validator = await import(
  pathToFileURL(
    path.resolve(process.cwd(), 'src/lib/exam-update-validation.ts'),
  )
);
const { updates } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const update of updates) {
  try {
    validator.validateExamUpdateBatch({ updates: [update] });
    console.log(`${update.slug}: OK`);
  } catch (error) {
    console.log(`${update.slug}: ${error.message}`);
  }
}
