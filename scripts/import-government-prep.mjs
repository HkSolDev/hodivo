import { readFile } from 'node:fs/promises';

const token = process.env.INGEST_TOKEN?.trim();
if (!token) throw new Error('INGEST_TOKEN is required.');

const url = new URL(
  '/api/admin/import-government-prep',
  process.env.BASE_URL ?? 'http://127.0.0.1:8080',
);
const response = await fetch(url, {
  method: 'POST',
  redirect: 'error',
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  },
  body: await readFile(
    new URL('../content/prep/government.json', import.meta.url),
    'utf8',
  ),
});
console.log(await response.text());
if (!response.ok) process.exitCode = 1;
