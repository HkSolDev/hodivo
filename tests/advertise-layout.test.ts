import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('public advertising gallery stacks on tablet while retaining the job-detail rail', async () => {
  const css = await readFile(
    new URL('../app/advertise/advertise.module.css', import.meta.url),
    'utf8',
  );
  assert.match(
    css,
    /@media \(width < 760px\)[\s\S]*?\.publicPage \.createButton\s*\{[^}]*width: 100%/,
  );
  assert.match(
    css,
    /@media \(760px <= width < 1050px\)[\s\S]*?\.publicPage \.placements\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/,
  );
  assert.match(
    css,
    /@media \(min-width: 760px\)[\s\S]*?\.publicPage \.jobPreview\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) min\(19rem, 48%\)/,
  );
});
