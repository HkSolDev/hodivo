// Runs the site's own importer validation, one update at a time, and drops what it refuses:
// the site rejects a whole upload for one bad update.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const validator = await import(
  pathToFileURL(
    path.resolve(process.cwd(), 'src/lib/exam-update-validation.ts'),
  )
);
const { updates } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const valid = [];
const refused = [];
for (const update of updates) {
  try {
    validator.validateExamUpdateBatch({ updates: [update] });
    valid.push(update);
    console.log(`${update.slug}: OK`);
  } catch (error) {
    refused.push({ ...update, refusal: error.message });
    console.log(`${update.slug}: ${error.message}`);
  }
}
// Refused ones are kept beside it for a person to read, and the file is replaced whole or not at all.
const file = process.argv[2];
const save = (path, rows) => {
  fs.writeFileSync(`${path}.tmp`, JSON.stringify({ updates: rows }, null, 2));
  fs.renameSync(`${path}.tmp`, path);
};
if (refused.length) {
  save(file.replace(/\.json$/, '.refused.json'), refused);
  save(file, valid);
}
