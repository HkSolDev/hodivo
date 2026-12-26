import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const file = process.argv[2];
if (!file) throw new Error('Usage: node --import tsx validate_jobs.mjs <file>');
const validator = await import(
  pathToFileURL(
    path.resolve(process.cwd(), 'src/lib/researched-jobs-validation.ts'),
  )
);
const data = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
const { bundles } = validator.extractImportBundles(data);
const items = validator.flattenImportItems(bundles);
for (const [index, item] of items.entries()) {
  try {
    const result = validator.validateImportItem(item, false);
    const errors = result?.errors ?? result?.error;
    console.log(
      errors?.length
        ? `post ${index + 1}: ${errors.join('; ')}`
        : `post ${index + 1}: OK`,
    );
  } catch (error) {
    console.log(
      `post ${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
