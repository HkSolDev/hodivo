// Saves one course file: node scripts/import-government-prep.mjs course.json
import { readFile } from 'node:fs/promises';

const token = process.env.INGEST_TOKEN?.trim();
if (!token) throw new Error('INGEST_TOKEN is required.');
if (!process.argv[2]) throw new Error('Pass the course JSON file.');

const body = await readFile(process.argv[2], 'utf8');
const url = new URL(
  `/api/admin/government-courses/${JSON.parse(body).course.id}`,
  process.env.BASE_URL ?? 'http://127.0.0.1:8080',
);
const response = await fetch(url, {
  method: 'PUT',
  redirect: 'error',
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  },
  body,
});
console.log(await response.text());
if (!response.ok) process.exitCode = 1;
