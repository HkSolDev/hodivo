/**
 * Sends one translated paper to POST /api/admin/mock-translations.
 * Usage: node --import tsx scripts/import-mock-translations.ts <folder> [base url]
 * The folder holds en.json (what was translated) and hi.json.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { englishHash } from '../src/lib/mock-translations.js';

const [folder, baseUrl = 'http://127.0.0.1:8081'] = process.argv.slice(2);
const token = process.env.INGEST_TOKEN;
if (!folder || !token) {
  throw new Error('Give the folder, and set INGEST_TOKEN.');
}
const read = (name: string) =>
  JSON.parse(readFileSync(join(folder, name), 'utf8'));

const english = new Map<
  string,
  { prompt: string; options: Record<string, string> }
>(read('en.json').map((q: { id: string }) => [q.id, q]));
const questions = read('hi.json')
  .filter((q: { status: string }) => q.status === 'translated')
  .map((q: { id: string; prompt: string; options: object }) => ({
    id: q.id,
    prompt: q.prompt,
    options: q.options,
    sourceHash: englishHash(english.get(q.id)!),
  }));

const response = await fetch(`${baseUrl}/api/admin/mock-translations`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  },
  body: JSON.stringify({ language: 'hi', questions }),
});
console.log(response.status, await response.text());
if (!response.ok) process.exitCode = 1;
