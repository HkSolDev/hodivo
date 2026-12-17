/**
 * Controlled IndexNow historical backfill CLI.
 *
 * Usage:
 *   pnpm exec tsx scripts/submit-indexnow-backfill.ts            # dry-run (default)
 *   pnpm exec tsx scripts/submit-indexnow-backfill.ts --execute  # live submission
 */

import {
  DEFAULT_INDEXNOW_ORIGIN,
  normalizeIndexNowUrls,
  submitIndexNowUrls,
} from '../src/lib/indexnow.js';

const LOC_RE = /<loc>([^<]+)<\/loc>/g;

async function main() {
  const execute = process.argv.includes('--execute');
  const sitemapUrl = new URL('/sitemap.xml', DEFAULT_INDEXNOW_ORIGIN).href;

  const res = await fetch(sitemapUrl, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${sitemapUrl}: HTTP ${res.status}`);
  }
  const xml = await res.text();
  const discovered: string[] = [];
  for (const match of xml.matchAll(LOC_RE)) {
    const loc = match[1]?.trim();
    if (loc) discovered.push(loc);
  }

  const { accepted, rejected } = normalizeIndexNowUrls(discovered);
  const byPrefix = new Map<string, number>();
  for (const url of accepted) {
    const pathname = new URL(url).pathname;
    const prefix = pathname === '/' ? '/' : `/${pathname.split('/')[1]}`;
    byPrefix.set(prefix, (byPrefix.get(prefix) ?? 0) + 1);
  }

  console.log(
    JSON.stringify(
      {
        mode: execute ? 'execute' : 'dry-run',
        sitemapUrl,
        discoveredCount: discovered.length,
        eligibleCount: accepted.length,
        rejectedCount: rejected.length,
        byPrefix: Object.fromEntries([...byPrefix.entries()].sort()),
      },
      null,
      2,
    ),
  );

  if (!execute) {
    console.log(
      'Dry-run complete. Re-run with --execute to submit to IndexNow.',
    );
    return;
  }

  const result = await submitIndexNowUrls(accepted);
  console.log('IndexNow submission result:', JSON.stringify(result, null, 2));
  if (result.status !== 'accepted') {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
