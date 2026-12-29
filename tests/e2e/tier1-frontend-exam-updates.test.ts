import { emptyCatalogues } from './helpers/sitemap-fixtures.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { expect } from 'playwright/test';
import {
  launchTestBrowser,
  startNextServer,
  type NextServerHandle,
} from './helpers/next-harness.js';

const recruitment = {
  title: 'Example Graduate Examination',
  cycleLabel: '2025',
  advertisementNumber: 'EXAMPLE/2025',
};
const base = {
  recruitment,
  summary: 'See the official instructions.',
  stage: 'Phase II',
  officialNoticeUrl: 'https://ssc.gov.in/example-notice',
  publishedAt: '2026-01-02T00:00:00.000Z',
  officialPublishedAt: '2026-01-02T00:00:00.000Z',
  status: 'PUBLISHED',
  scope: 'RECRUITMENT_WIDE',
  relatedJobs: [],
};
const result = {
  ...base,
  id: 'r1',
  slug: 'example-result',
  title: 'Example shortlist',
  kind: 'RESULT',
  details: {
    listType: 'SHORTLIST',
    lists: [],
    scorecard: {
      url: 'https://ssc.gov.in/example-scorecard',
      opensAt: '2026-03-01T00:00:00.000Z',
      closesAt: '2026-03-07T00:00:00.000Z',
    },
  },
};
const admit = {
  ...base,
  id: 'a1',
  slug: 'example-admit-card',
  title: 'Example admit card',
  kind: 'ADMIT_CARD',
  details: {
    availability: 'EXPECTED',
    portalUrl: 'https://ssc.gov.in/example-login',
    examSchedule: { dates: ['2026-02-01', '2026-02-03'] },
  },
};
const city = {
  ...base,
  id: 'c1',
  slug: 'example-city',
  title: 'Example city details',
  kind: 'CITY_DETAILS',
  details: {
    availability: 'AVAILABLE',
    portalUrl: 'https://ssc.gov.in/example-login',
  },
};
const catalogue = [result, admit, city];
const job = {
  id: 'job-example',
  slug: 'example-job',
  postName: 'Example job',
  organization: 'Example board',
  vacancies: 24,
  applicationLastDate: '2099-12-31T00:00:00.000Z',
  examKey: 'ssc-example',
  source: { name: 'SSC' },
  papers: [
    {
      id: 'paper-example',
      slug: '2025-example-paper',
      examKey: 'ssc-example',
      examName: recruitment.title,
      title: 'Example 2025 paper',
      year: 2025,
    },
  ],
};
const jobs = [
  job,
  ...Array.from({ length: 10 }, (_, index) => index + 2).map((number) => ({
    ...job,
    id: `job-example-${number}`,
    slug: `example-job-${number}`,
    postName: `Example job ${number}`,
  })),
];
const queries: URL[] = [];
const backend = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const send = (value: unknown, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  if (url.pathname === '/api/jobs') {
    const page = Number(url.searchParams.get('page') ?? '1');
    return send({
      data:
        page === 1
          ? jobs
          : [
              {
                ...job,
                id: 'more-job',
                slug: 'more-job',
                postName: 'More jobs fixture',
              },
            ],
      pagination: {
        page,
        pageSize: jobs.length,
        totalItems: jobs.length + 1,
        totalPages: 2,
      },
    });
  }
  if (url.pathname === '/api/jobs/example-job') return send(job);
  if (url.pathname === '/api/jobs/visitors/counts')
    return send({ counts: { [job.id]: 12 } });
  if (url.pathname === '/api/jobs/example-job/exam-updates')
    return send({ items: [city] });
  if (url.pathname === '/api/exam-updates') {
    queries.push(url);
    if (url.searchParams.get('limit') === '100') {
      return send(
        url.searchParams.get('cursor') === result.id
          ? { items: [admit, city], nextCursor: null }
          : { items: [result], nextCursor: result.id },
      );
    }
    const kind = url.searchParams.get('kind') ?? url.searchParams.get('type');
    const items =
      kind === 'RESULTS'
        ? [result]
        : kind === 'ADMIT_CARDS'
          ? [admit, city]
          : catalogue;
    if (url.searchParams.get('limit') === '10') {
      if (url.searchParams.has('cursor')) {
        return send({
          items: [
            {
              ...items[0],
              id: `more-${kind}`,
              slug: `more-${kind?.toLowerCase()}`,
              title: `More ${kind} fixture`,
            },
          ],
          nextCursor: null,
        });
      }
      return send({
        items: [
          ...items,
          ...Array.from({ length: 10 - items.length }, (_, index) => ({
            ...items[0],
            id: `${kind}-${index}`,
            slug: `${kind?.toLowerCase()}-preview-${index}`,
            title: `Example ${kind} preview ${index}`,
          })),
        ],
        nextCursor: kind === 'RESULTS' ? 'resultpage2' : 'admitpage2',
      });
    }
    return send({ items });
  }
  const update = catalogue.find(
    (item) => url.pathname === `/api/exam-updates/${item.slug}`,
  );
  if (update) return send(update);
  if (emptyCatalogues.has(url.pathname))
    return send(emptyCatalogues.get(url.pathname));
  return send({ error: 'Not Found' }, 404);
});
let next: NextServerHandle;

before(async () => {
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const address = backend.address();
  assert.ok(address && typeof address !== 'string');
  next = await startNextServer({
    backendUrl: `http://127.0.0.1:${address.port}`,
  });
});

after(async () => {
  await next?.close();
  await new Promise<void>((resolve) => backend.close(() => resolve()));
});

async function read(path: string) {
  const response = await fetch(new URL(path, next.url));
  return { status: response.status, html: await response.text() };
}

test('Home renders three previews with links to each listing and detail page', async () => {
  const { status, html } = await read('/');
  assert.equal(status, 200);
  assert.doesNotMatch(html, /<input[^>]+type="search"/);
  assert.doesNotMatch(html, /id="qualification-filter-label"/);
  for (const href of [
    '/jobs',
    '/jobs/example-job',
    '/exam-updates?tab=results',
    '/exam-updates/example-result',
    '/exam-updates?tab=admit-cards',
    '/exam-updates/example-admit-card',
    '/exam-updates/example-city',
  ]) {
    assert.ok(html.includes(`href="${href}"`), href);
  }
  assert.equal((html.match(/data-job-card=/g) ?? []).length, 10);
  assert.match(html, /href="\/jobs\/example-job-10"/);
  assert.doesNotMatch(html, /href="\/jobs\/example-job-11"/);
  for (const kind of ['RESULTS', 'ADMIT_CARDS']) {
    assert.ok(
      queries.some(
        (query) =>
          query.searchParams.get('kind') === kind &&
          query.searchParams.get('limit') === '10',
      ),
      kind,
    );
  }
  const directory = await read('/jobs');
  assert.match(directory.html, /<input[^>]+type="search"/);
  assert.match(directory.html, /id="qualification-filter-label"/);
  assert.equal((directory.html.match(/data-job-card=/g) ?? []).length, 11);
  assert.doesNotMatch(directory.html, /href="\/exam-updates\/example-result"/);
});

test('Only the homepage panel being scrolled loads its next page at each screen size', async (t) => {
  const chromium = await launchTestBrowser();
  t.after(() => chromium.close());
  for (const width of [390, 834, 1100]) {
    const page = await chromium.browser.newPage({
      viewport: { width, height: 700 },
    });
    try {
      let actionRequests = 0;
      page.on('request', (request) => {
        if (request.headers()['next-action']) actionRequests++;
      });
      await page.goto(next.url);
      const feeds = page.locator('[data-overview-feed]');
      await expect(feeds).toHaveCount(3);
      await expect(
        feeds.getByRole('button', { name: 'Load more' }),
      ).toHaveCount(3);
      assert.equal(actionRequests, 0);
      if (width === 390) {
        const jobsPanel = await page
          .getByRole('region', { name: 'Jobs', exact: true })
          .boundingBox();
        assert.ok(jobsPanel && Math.abs(jobsPanel.height - 420) < 2);
      }
      for (const [index, expected] of [
        'More jobs fixture',
        'More RESULTS fixture',
        'More ADMIT_CARDS fixture',
      ].entries()) {
        await feeds.nth(index).scrollIntoViewIfNeeded();
        assert.equal(actionRequests, index);
        const pageTop = await page.evaluate(() => window.scrollY);
        const position = await feeds.nth(index).evaluate((feed) => {
          feed.scrollTop = feed.scrollHeight;
          return feed.scrollTop;
        });
        assert.ok(position > 0, `feed ${index} can scroll at ${width}px`);
        await expect(feeds.nth(index).getByText(expected)).toBeAttached();
        assert.equal(
          await feeds.nth(index).evaluate((feed) => feed.scrollTop),
          position,
        );
        assert.equal(await page.evaluate(() => window.scrollY), pageTop);
        await expect(page).toHaveURL(`${next.url}/`);
        assert.equal(actionRequests, index + 1);
      }
    } finally {
      await page.close();
    }
  }
});

test('the tabs forward the selected kind and preserve the advert query', async () => {
  const results = await read('/exam-updates?tab=results&q=EXAMPLE%2F2025');
  assert.equal(results.status, 200);
  assert.match(results.html, /Example shortlist/);
  assert.doesNotMatch(results.html, /See the official instructions\./);
  assert.match(
    results.html,
    /href="\/exam-updates\?[^"]*tab=admit-cards[^"]*q=EXAMPLE%2F2025/i,
  );
  const cards = await read('/exam-updates?tab=admit-cards&q=EXAMPLE%2F2025');
  assert.equal(cards.status, 200);
  assert.match(cards.html, /Example admit card/);
  assert.match(cards.html, /Example city details/);
  for (const kind of ['RESULTS', 'ADMIT_CARDS']) {
    assert.ok(
      queries.some(
        (query) =>
          query.searchParams.get('kind') === kind &&
          query.searchParams.get('q') === 'EXAMPLE/2025',
      ),
      kind,
    );
  }
});

test('a standalone detail renders cycle, stage, status and official action in initial HTML', async () => {
  const { status, html } = await read('/exam-updates/example-admit-card');
  assert.equal(status, 200);
  for (const label of ['2025', 'Phase II', 'Expected'])
    assert.ok(html.includes(label), label);
  assert.match(html, /<a[^>]+href="https:\/\/ssc\.gov\.in\/example-login"/);
  assert.match(
    html,
    /rel="canonical" href="https:\/\/hodivo\.app\/exam-updates\/example-admit-card"/,
  );
  assert.doesNotMatch(html, /<h[1-6][^>]*>Related jobs<\/h[1-6]>/i);
  assert.equal((await read('/exam-updates/example-draft')).status, 404);
});

test('sitemap includes later update pages and excludes search URLs and drafts', async () => {
  const { status, html } = await read('/sitemap.xml');
  assert.equal(status, 200);
  assert.match(
    html,
    /<loc>https:\/\/hodivo\.app\/exam-updates\/example-admit-card<\/loc>/,
  );
  assert.doesNotMatch(html, /example-draft|exam-updates\?/);
});

test('the matching job keeps its paper link and shows only the applicable city update', async () => {
  const { status, html } = await read('/jobs/example-job');
  assert.equal(status, 200);
  assert.match(html, /href="\/papers\/ssc-example\/2025-example-paper"/);
  assert.match(html, /href="\/exam-updates\/example-city"/);
  assert.match(html, /City details/i);
  assert.doesNotMatch(html, /href="\/exam-updates\/example-result"/);
});

test('Home previews share a desktop panel and stack in order on mobile', async (t) => {
  const chromium = await launchTestBrowser();
  t.after(() => chromium.close());
  const screenshots = process.env.EXAM_UPDATES_SCREENSHOT_DIR;
  for (const [device, viewport] of [
    ['desktop', { width: 1100, height: 800 }],
    ['mobile', { width: 390, height: 844 }],
  ] as const) {
    const page = await chromium.browser.newPage({ viewport });
    try {
      const buttonStyle = () =>
        page
          .getByRole('button', { name: 'Search', exact: true })
          .evaluate((button) => {
            const style = getComputedStyle(button);
            return [
              style.backgroundColor,
              style.color,
              style.fontSize,
              style.fontWeight,
              style.minHeight,
              style.padding,
              style.borderRadius,
            ];
          });
      await page.goto(next.url);
      await expect(page.getByRole('searchbox')).toHaveCount(0);
      const jobRow = page
        .getByRole('region', { name: 'Jobs', exact: true })
        .locator('[data-job-card]')
        .first();
      await expect(jobRow).toContainText('Example job');
      await expect(jobRow).toContainText('24 vacancies');
      await expect(jobRow).toContainText('12 visitors');
      await expect(jobRow).toContainText('Last date 31 Dec 2099');
      await expect(jobRow).not.toContainText('Example board');
      await expect(jobRow.getByRole('heading')).toHaveCSS('font-size', '14px');
      await expect(
        page.getByRole('heading', { name: 'Example shortlist' }),
      ).toHaveCSS('font-size', '14px');
      await expect(
        page.getByRole('heading', { name: 'Example admit card' }),
      ).toHaveCSS('font-size', '14px');
      const sections = await Promise.all(
        ['Jobs', 'Results', 'Admit Cards'].map((name) =>
          page.getByRole('region', { name, exact: true }).boundingBox(),
        ),
      );
      const [jobsBox, resultsBox, admitBox] = sections;
      assert.ok(jobsBox && resultsBox && admitBox);
      const rowColors = await page
        .locator('[data-overview-feed]')
        .evaluateAll((feeds) =>
          feeds.map((feed) =>
            Array.from(feed.children)
              .slice(0, 3)
              .map((row) => getComputedStyle(row).backgroundColor),
          ),
        );
      for (const [first, second, third] of rowColors) {
        assert.notEqual(first, second);
        assert.equal(first, third);
      }
      if (device === 'desktop') {
        assert.ok(jobsBox.x < resultsBox.x && resultsBox.x < admitBox.x);
        assert.equal(jobsBox.y, resultsBox.y);
        assert.equal(resultsBox.y, admitBox.y);
        assert.ok(admitBox.y < viewport.height);
        assert.ok(Math.abs(jobsBox.width - resultsBox.width) < 1);
        assert.ok(Math.abs(resultsBox.width - admitBox.width) < 1);
        assert.equal(jobsBox.height, resultsBox.height);
        assert.equal(resultsBox.height, admitBox.height);
        const footer = await page.locator('#site-footer').boundingBox();
        assert.ok(footer && footer.y >= viewport.height);
      } else {
        assert.equal(jobsBox.x, resultsBox.x);
        assert.equal(resultsBox.x, admitBox.x);
        assert.equal(jobsBox.width, resultsBox.width);
        assert.equal(resultsBox.width, admitBox.width);
        assert.ok(jobsBox.width > viewport.width * 0.85);
        assert.ok(jobsBox.y + jobsBox.height < resultsBox.y);
        assert.ok(resultsBox.y + resultsBox.height < admitBox.y);
        for (const slug of ['example-result', 'example-admit-card']) {
          const row = page.locator(`a[href="/exam-updates/${slug}"]`).first();
          const stage = await row
            .getByText('Phase II', { exact: true })
            .boundingBox();
          const date = await row
            .getByText('2 Jan 2026', { exact: true })
            .boundingBox();
          assert.ok(stage && date);
          assert.ok(Math.abs(stage.y - date.y) < 2 && stage.x < date.x);
        }
      }
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        device,
      );
      if (screenshots)
        await page.screenshot({
          path: join(screenshots, `${device}-home.png`),
        });
      await page.getByRole('link', { name: 'Example admit card' }).click();
      await expect(
        page.getByRole('heading', { name: 'Example admit card' }),
      ).toBeVisible();
      await page.goBack();
      await page.getByRole('link', { name: 'All admit cards' }).click();
      await page.waitForURL('**/exam-updates?tab=admit-cards');
      const updateSearchStyle = await buttonStyle();
      await expect(
        page.getByRole('link', { name: 'Example city details' }),
      ).toBeVisible();
      if (screenshots)
        await page.screenshot({
          path: join(screenshots, `${device}-index.png`),
        });
      await page.getByRole('link', { name: 'Example admit card' }).click();
      await expect(
        page.getByRole('heading', { name: 'Example admit card' }),
      ).toBeVisible();
      await expect(
        page.locator('a[href="https://ssc.gov.in/example-login"]'),
      ).toBeVisible();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        device,
      );
      if (screenshots)
        await page.screenshot({
          path: join(screenshots, `${device}-detail.png`),
        });
      await page.goto(next.url);
      await page.getByRole('link', { name: 'All jobs' }).click();
      await page.waitForURL('**/jobs');
      assert.deepEqual(await buttonStyle(), updateSearchStyle, device);
      await page.getByRole('button', { name: 'Trending', exact: true }).click();
      await expect(page).toHaveURL(/\/jobs\?sort=popular/);
      await expect(page.locator('[data-job-card]')).toHaveCount(11);
    } finally {
      await page.close();
    }
  }
});

test('official result, city and admit-card details render distinct actions and timing', async () => {
  const resultPage = await read('/exam-updates/example-result');
  assert.equal(resultPage.status, 200);
  assert.match(
    resultPage.html,
    /href="https:\/\/ssc\.gov\.in\/example-scorecard"/,
  );
  assert.match(resultPage.html, /7 Mar 2026/);
  const cityPage = await read('/exam-updates/example-city');
  assert.equal(cityPage.status, 200);
  assert.match(
    cityPage.html,
    /href="https:\/\/ssc\.gov\.in\/example-login"[^>]*>City details portal/,
  );
  const admitPage = await read('/exam-updates/example-admit-card');
  assert.match(admitPage.html, /1 Feb 2026, 3 Feb 2026/);
});
