import { pathToFileURL } from 'node:url';

export const DEFAULT_BASE_URL = 'https://hodivo.app';
export const USER_AGENT = 'hodivo-link-check';
export const MAX_CONCURRENCY = 4;
export const DEFAULT_MAX_REQUESTS = 2500;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const EXAMPLES_PER_SEGMENT = 5;

const SKIPPED_EXTENSIONS = new Set([
  '.css',
  '.ico',
  '.jpeg',
  '.jpg',
  '.js',
  '.json',
  '.pdf',
  '.png',
  '.svg',
  '.txt',
  '.webp',
  '.woff',
  '.woff2',
  '.xml',
  '.zip',
]);

const LOC_RE = /<loc[^>]*>([\s\S]*?)<\/loc>/gi;
const ANCHOR_HREF_RE =
  /<a\b[^>]*?[\s/]href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

function decodeHtmlEntities(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'");
}

function normalizeUrl(rawHref, baseUrl) {
  let url;
  try {
    url = new URL(rawHref.trim(), baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }
  url.hash = '';
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (key === 'page' || key === 'tab') {
      kept.append(key, value);
    }
  }
  kept.sort();
  url.search = kept.toString();
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return url;
}

function isSkippableAsset(pathname) {
  const dotIndex = pathname.lastIndexOf('.');
  if (dotIndex === -1) return false;
  return SKIPPED_EXTENSIONS.has(pathname.slice(dotIndex).toLowerCase());
}

export function extractSitemapUrls(xml, baseOrigin) {
  const urls = new Map();
  LOC_RE.lastIndex = 0;
  let match;
  while ((match = LOC_RE.exec(xml)) !== null) {
    const raw = decodeHtmlEntities(match[1].trim());
    const url = normalizeUrl(raw, baseOrigin);
    if (url && !urls.has(url.href)) {
      urls.set(url.href, raw);
    }
  }
  return urls;
}

export function extractSameOriginLinks(html, pageUrl, baseOrigin) {
  // Strip comments, scripts, and styles so embedded payloads aren't treated as links.
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  const links = [];
  ANCHOR_HREF_RE.lastIndex = 0;
  let match;
  while ((match = ANCHOR_HREF_RE.exec(cleaned)) !== null) {
    const raw = decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
    if (!raw || raw.startsWith('#')) continue;
    const url = normalizeUrl(raw, pageUrl);
    if (!url || url.origin !== baseOrigin) continue;
    if (isSkippableAsset(url.pathname)) continue;
    links.push(url.href);
  }
  return links;
}

function firstPathSegment(urlString) {
  const { pathname } = new URL(urlString);
  const segment = pathname.split('/').filter(Boolean)[0];
  return segment ? `/${segment}` : '/';
}

async function fetchText(url, { fetchImpl, timeoutMs }) {
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    url: response.url || url,
    contentType: response.headers.get('content-type') ?? '',
    text,
  };
}

export async function crawlSite({
  baseUrl = DEFAULT_BASE_URL,
  maxRequests = DEFAULT_MAX_REQUESTS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  concurrency = MAX_CONCURRENCY,
  fetchImpl = fetch,
} = {}) {
  const home = normalizeUrl('/', baseUrl);
  if (!home) {
    throw new Error(`Invalid base URL: ${baseUrl}`);
  }
  const baseOrigin = home.origin;
  const sitemapUrl = `${baseOrigin}/sitemap.xml`;
  const effectiveConcurrency = Math.max(
    1,
    Math.min(concurrency, MAX_CONCURRENCY),
  );

  let requestsMade = 0;
  let capHit = false;
  let sitemapError = null;
  let sitemapUrls = new Map();

  if (requestsMade >= maxRequests) {
    capHit = true;
  } else {
    requestsMade += 1;
    try {
      const sitemapRes = await fetchText(sitemapUrl, { fetchImpl, timeoutMs });
      if (!sitemapRes.ok) {
        sitemapError = `HTTP ${sitemapRes.status} fetching ${sitemapUrl}`;
      } else {
        sitemapUrls = extractSitemapUrls(sitemapRes.text, baseOrigin);
      }
    } catch (error) {
      sitemapError = error instanceof Error ? error.message : String(error);
    }
  }

  const discovered = new Map([[home.href, 0]]);
  let frontier = [home.href];
  let pagesFetched = 0;
  let failedRequests = 0;
  let deepestDepth = 0;

  while (frontier.length > 0 && !capHit) {
    const nextFrontier = [];
    let cursor = 0;
    const workerCount = Math.min(effectiveConcurrency, frontier.length);

    const runWorker = async () => {
      while (!capHit) {
        const index = cursor;
        cursor += 1;
        if (index >= frontier.length) return;

        if (requestsMade >= maxRequests) {
          capHit = true;
          return;
        }
        requestsMade += 1;

        const currentUrl = frontier[index];
        const currentDepth = discovered.get(currentUrl) ?? 0;
        let res;
        try {
          res = await fetchText(currentUrl, { fetchImpl, timeoutMs });
        } catch {
          failedRequests += 1;
          continue;
        }

        pagesFetched += 1;
        if (currentDepth > deepestDepth) {
          deepestDepth = currentDepth;
        }
        if (!res.ok) continue;

        let finalOrigin = baseOrigin;
        try {
          finalOrigin = new URL(res.url).origin;
        } catch {
          continue;
        }
        if (finalOrigin !== baseOrigin) continue;

        const contentType = res.contentType.toLowerCase();
        if (
          contentType &&
          !contentType.includes('text/html') &&
          !contentType.includes('application/xhtml+xml')
        ) {
          continue;
        }

        const links = extractSameOriginLinks(res.text, res.url, baseOrigin);
        for (const link of links) {
          if (discovered.has(link)) continue;
          const nextDepth = currentDepth + 1;
          discovered.set(link, nextDepth);
          nextFrontier.push(link);
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, runWorker));
    frontier = nextFrontier;
  }

  const unlinkedBySegment = new Map();
  let unlinkedCount = 0;
  for (const [key, originalUrl] of sitemapUrls) {
    if (discovered.has(key)) continue;
    unlinkedCount += 1;
    const segment = firstPathSegment(originalUrl);
    let group = unlinkedBySegment.get(segment);
    if (!group) {
      group = { count: 0, examples: [] };
      unlinkedBySegment.set(segment, group);
    }
    group.count += 1;
    if (group.examples.length < EXAMPLES_PER_SEGMENT) {
      group.examples.push(originalUrl);
    }
  }

  return {
    baseUrl: baseOrigin,
    sitemapUrlCount: sitemapUrls.size,
    sitemapError,
    pagesFetched,
    requestsMade,
    maxRequests,
    failedRequests,
    capHit,
    deepestDepth,
    unlinkedCount,
    unlinkedBySegment: [...unlinkedBySegment.entries()].sort(
      (a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]),
    ),
  };
}

export function formatReport(result) {
  const lines = [
    `Base URL: ${result.baseUrl}`,
    `Sitemap URLs: ${result.sitemapUrlCount}`,
    `Pages fetched: ${result.pagesFetched} (requests made: ${result.requestsMade}/${result.maxRequests})`,
    `Deepest click depth: ${result.deepestDepth}`,
  ];

  if (result.sitemapError) {
    lines.push(`Sitemap error: ${result.sitemapError}`);
  }
  if (result.failedRequests > 0) {
    lines.push(`Failed page requests: ${result.failedRequests}`);
  }
  if (result.capHit) {
    lines.push(
      `WARNING: Request cap hit (${result.requestsMade}/${result.maxRequests}). Results are incomplete.`,
    );
  }

  lines.push(`Sitemap URLs with no link found: ${result.unlinkedCount}`);
  for (const [segment, group] of result.unlinkedBySegment) {
    lines.push(`  ${segment}: ${group.count}`);
    for (const example of group.examples) {
      lines.push(`    - ${example}`);
    }
  }
  return lines.join('\n');
}

async function main() {
  const baseUrl = process.argv[2] || DEFAULT_BASE_URL;
  try {
    const result = await crawlSite({ baseUrl });
    console.log(formatReport(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`Crawl check error: ${message}`);
  }
  process.exitCode = 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
