// Uploads checked exam updates, then links the ones that belong to a job on the site.
// Usage: node --env-file=.env publish/updates_import.mjs <updates.json> <base-url> [--dry-run]
import crypto from 'node:crypto';
import fs from 'node:fs';

const [file, baseUrl, flag] = process.argv.slice(2);
const token = process.env.INGEST_TOKEN;
const { updates } = JSON.parse(fs.readFileSync(file, 'utf8'));
const related = JSON.parse(
  fs.readFileSync(file.replace(/\.json$/, '.relations.json'), 'utf8'),
);

async function post(route, body, extra = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...extra,
    },
    body,
  });
  return { ok: response.ok, result: await response.json() };
}

if (flag === '--dry-run') {
  console.log(`would upload ${updates.length}, link ${related.length}`);
} else if (updates.length) {
  if (!token) throw new Error('INGEST_TOKEN is missing');
  const body = JSON.stringify({ updates });
  // The same file always gets the same key, so a retry cannot duplicate anything.
  const key = `updates-${crypto.createHash('sha256').update(body).digest('hex').slice(0, 24)}`;
  const { ok, result } = await post('/api/admin/import-exam-updates', body, {
    'idempotency-key': key,
  });
  console.log(JSON.stringify(result));
  if (!ok) process.exit(1);
  for (const row of related) {
    const update = updates.find((item) => item.slug === row.slug);
    if (!update?.recruitmentIdentityConfirmed) continue;
    for (const job of row.jobs) {
      const linked = await post(
        '/api/admin/exam-updates/link-post',
        JSON.stringify({
          postId: job.postId,
          identityKey: update.recruitment.identityKey,
        }),
      );
      console.log(
        `${linked.ok ? 'linked' : 'NOT linked'} ${row.slug} -> ${job.postName}`,
      );
    }
  }
}
