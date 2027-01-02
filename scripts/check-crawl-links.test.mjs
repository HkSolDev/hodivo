import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  USER_AGENT,
  crawlSite,
  extractSameOriginLinks,
  extractSitemapUrls,
  formatReport,
} from './check-crawl-links.mjs';

function startServer(routes) {
  let active = 0;
  let maxActive = 0;
  const seenUserAgents = new Set();

  const server = createServer((req, res) => {
    active += 1;
    if (active > maxActive) maxActive = active;
    if (req.headers['user-agent']) {
      seenUserAgents.add(req.headers['user-agent']);
    }

    const handler = routes[req.url ?? '/'];
    if (!handler) {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<h1>Not found</h1>');
      active -= 1;
      return;
    }

    const finish = (status, contentType, body) => {
      res.writeHead(status, { 'content-type': contentType });
      res.end(body);
      active -= 1;
    };

    if (typeof handler === 'function') {
      handler(req, res, finish);
      return;
    }
    finish(handler.status ?? 200, handler.type ?? 'text/html', handler.body);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        getMaxActive: () => maxActive,
        getUserAgents: () => seenUserAgents,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('extractSameOriginLinks keeps ?page= and ?tab=, strips other params, ignores scripts and data-href', () => {
  const html = `
    <!-- <a href="/comment-link">comment</a> -->
    <script>const s = '<a href="/script-link">script</a>';</script>
    <a data-href="/ignored-attr" href="/exam-updates?tab=results&amp;page=2&amp;utm=1">Updates</a>
    <a href="/jobs?q=ssc&amp;sort=latest">Filtered</a>
    <a href="https://external.example/page">External</a>
    <a href="mailto:test@example.com">Mail</a>
    <a href="/files/notice.pdf">PDF</a>
    <a href="#top">Top</a>
  `;
  const links = extractSameOriginLinks(
    html,
    'https://hodivo.app/',
    'https://hodivo.app',
  );
  assert.deepEqual(links, [
    'https://hodivo.app/exam-updates?page=2&tab=results',
    'https://hodivo.app/jobs',
  ]);
});

test('extractSitemapUrls decodes XML entities and deduplicates', () => {
  const xml = `
    <urlset>
      <url><loc>https://hodivo.app/</loc></url>
      <url><loc>https://hodivo.app/exam-updates?tab=results&amp;page=2</loc></url>
      <url><loc>https://hodivo.app/exam-updates?page=2&amp;tab=results</loc></url>
    </urlset>
  `;
  const urls = extractSitemapUrls(xml, 'https://hodivo.app');
  assert.equal(urls.size, 2);
});

test('crawlSite reports depth, unlinked segments (max 5 examples), user-agent, and concurrency <= 4', async () => {
  const unlinkedPaths = Array.from(
    { length: 7 },
    (_, i) => `/exam-updates/orphan-${i + 1}`,
  );
  let baseUrl = '';
  const routes = {
    '/sitemap.xml': () => {},
    '/': {
      body: `
        <a href="/jobs">Jobs</a>
        <a href="/exam-updates?tab=admit">Admit</a>
      `,
    },
    '/jobs': { body: '<a href="/jobs?page=2">Page 2</a>' },
    '/jobs?page=2': { body: '<a href="/jobs/deep-job">Deep</a>' },
    '/jobs/deep-job': { body: '<h1>Deep Job</h1>' },
    '/exam-updates?tab=admit': { body: '<h1>Admit</h1>' },
  };

  routes['/sitemap.xml'] = (_req, _res, finish) => {
    const locs = [
      '/',
      '/jobs',
      '/jobs/deep-job',
      '/exam-updates?tab=admit',
      '/papers/lonely-paper',
      ...unlinkedPaths,
    ]
      .map((p) => `<url><loc>${baseUrl}${p}</loc></url>`)
      .join('');
    finish(200, 'application/xml', `<urlset>${locs}</urlset>`);
  };

  const server = await startServer(routes);
  baseUrl = server.baseUrl;
  try {
    const result = await crawlSite({ baseUrl, concurrency: 8 });
    assert.equal(result.sitemapUrlCount, 12);
    assert.equal(result.deepestDepth, 3);
    assert.equal(result.unlinkedCount, 8);
    assert.equal(result.capHit, false);
    assert.ok(server.getMaxActive() <= 4);
    assert.deepEqual([...server.getUserAgents()], [USER_AGENT]);

    const examGroup = result.unlinkedBySegment.find(
      ([seg]) => seg === '/exam-updates',
    );
    assert.ok(examGroup);
    assert.equal(examGroup[1].count, 7);
    assert.equal(examGroup[1].examples.length, 5);

    const paperGroup = result.unlinkedBySegment.find(
      ([seg]) => seg === '/papers',
    );
    assert.ok(paperGroup);
    assert.equal(paperGroup[1].count, 1);

    const report = formatReport(result);
    assert.match(report, /Sitemap URLs: 12/);
    assert.match(report, /Deepest click depth: 3/);
    assert.match(report, /Sitemap URLs with no link found: 8/);
    assert.doesNotMatch(report, /Request cap hit/);
  } finally {
    await server.close();
  }
});

test('crawlSite reports when request cap is hit', async () => {
  let baseUrl = '';
  const routes = {
    '/sitemap.xml': (_req, _res, finish) => {
      finish(
        200,
        'application/xml',
        `<urlset><url><loc>${baseUrl}/</loc></url><url><loc>${baseUrl}/a</loc></url><url><loc>${baseUrl}/b</loc></url></urlset>`,
      );
    },
    '/': { body: '<a href="/a">A</a><a href="/b">B</a>' },
    '/a': { body: '<h1>A</h1>' },
    '/b': { body: '<h1>B</h1>' },
  };
  const server = await startServer(routes);
  baseUrl = server.baseUrl;
  try {
    const result = await crawlSite({ baseUrl, maxRequests: 2 });
    assert.equal(result.capHit, true);
    assert.equal(result.requestsMade, 2);
    const report = formatReport(result);
    assert.match(report, /Request cap hit/);
  } finally {
    await server.close();
  }
});
