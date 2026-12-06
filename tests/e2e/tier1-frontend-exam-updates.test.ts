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
const queries: URL[] = [];
const backend = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const send = (value: unknown, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  if (url.pathname === '/api/jobs')
    return send({
      data: [],
      pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 1 },
    });
  if (url.pathname === '/api/jobs/example-job') return send(job);
  if (url.pathname === '/api/jobs/example-job/exam-updates')
    return send({ items: [city] });
  if (url.pathname === '/api/papers') return send({ hubs: [] });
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
    return send({ items });
  }
  const update = catalogue.find(
    (item) => url.pathname === `/api/exam-updates/${item.slug}`,
  );
  if (update) return send(update);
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

test('Home renders a pill link to Exam updates', async () => {
  const { status, html } = await read('/');
  assert.equal(status, 200);
  assert.match(
    html,
    /<a[^>]+href="\/exam-updates"[^>]*><span[^>]*>Exam updates<\/span><span[^>]*>Updates<\/span><\/a>/i,
  );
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

test('desktop and mobile candidates can open the standalone admit card from Home', async (t) => {
  const chromium = await launchTestBrowser();
  t.after(() => chromium.close());
  const screenshots = process.env.EXAM_UPDATES_SCREENSHOT_DIR;
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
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
      const homeSearchStyle = await buttonStyle();
      await page
        .getByRole('link', { name: /^(Exam updates|Updates)$/i })
        .first()
        .click();
      await page.waitForURL('**/exam-updates');
      assert.deepEqual(await buttonStyle(), homeSearchStyle, device);
      await page
        .getByRole('link', { name: 'Admit Cards', exact: true })
        .click();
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
