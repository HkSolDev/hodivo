import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdSenseDisplayAd } from '../components/ads/adsense-display-ad';
import {
  isAdSenseServingEnabled,
  PAPERS_AD_SLOT,
} from '../components/ads/adsense';
import {
  AdPlacementPreviewBox,
  isLocalAdPreviewEnabled,
  planExamUpdatesAdPreview,
  planHomeFeedAdPreview,
  shouldRenderAdPreviewSlot,
} from '../components/jobs/ad-placement-preview.tsx';
import {
  JobDetailContent,
  type JobDetailData,
} from '../components/jobs/job-detail-content.tsx';

const sampleJob: JobDetailData = {
  id: 'sample-job-1',
  postName: 'Sample Officer',
  organization: 'Example Commission',
  applicationLastDate: '2026-12-30',
  educationRequired: 'Graduate in any discipline.',
};

test('live homepage ads are limited to the production Hodivo hostname', () => {
  assert.equal(isAdSenseServingEnabled('hodivo.app', 'production'), true);
  assert.equal(isAdSenseServingEnabled('hodivo.app', 'development'), false);
  assert.equal(isAdSenseServingEnabled('localhost', 'production'), false);
  assert.equal(
    isAdSenseServingEnabled('hodivo-preview.vercel.app', 'production'),
    false,
  );
});

test('the reusable renderer uses the supplied display unit', () => {
  const html = renderToStaticMarkup(
    createElement(AdSenseDisplayAd, { slotId: '1234567890' }),
  );
  assert.match(html, /data-ad-slot="1234567890"/);
  assert.match(html, /data-full-width-responsive="true"/);
  assert.match(
    html,
    /<\/ins><div[^>]+>.*Your ad could appear here.*href="\/advertise"[^>]*>Preview your ad<\/a>/,
  );
});

test('the shared AdSense fallback mirrors the preview placement copy', () => {
  for (const [placement, headline] of [
    ['sidebar', /Reach exam aspirants/],
    ['bottom', /Have something exam aspirants would find useful/],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(AdSenseDisplayAd, { slotId: '1234567890', placement }),
    );
    assert.match(html, headline);
    assert.match(html, /href="\/advertise"[^>]*>Preview your ad<\/a>/);
  }
  const css = readFileSync(
    'components/ads/adsense-display-ad.module.css',
    'utf8',
  );
  assert.match(css, /\.slot \+ \.fallback \{\s*display: none/);
  assert.match(
    css,
    /\.slot\[data-ad-status='unfilled'\] \+ \.fallback \{\s*display: (?:block|grid)/,
  );
});

test('a Google slot waits for an explicit unfilled status', () => {
  const css = readFileSync(
    'components/ads/adsense-display-ad.module.css',
    'utf8',
  );
  assert.doesNotMatch(css, /data-ad-wait-expired/);
});

test('homepage alternates existing Google and house slots without moving them as feeds grow', () => {
  for (const [column, googleIndices] of [
    ['job', [3, 13]],
    ['result', [7]],
    ['admit-card', [2, 12]],
  ] as const) {
    const full = planHomeFeedAdPreview(60, column);
    assert.deepEqual([...full.googleAdIndices], googleIndices);
    for (const itemCount of [10, 15, 21, 27, 39]) {
      const partial = planHomeFeedAdPreview(itemCount, column);
      assert.deepEqual(
        [...partial.googleAdIndices],
        googleIndices.filter((index) => index < itemCount),
      );
    }
  }
});

test('homepage mounts the before-footer placement with its own display unit', () => {
  const homepage = readFileSync(
    'components/jobs/home-catalog-page.tsx',
    'utf8',
  );
  const placement = readFileSync(
    'components/jobs/ad-placement-preview.tsx',
    'utf8',
  );
  assert.match(homepage, /<HomeBottomAd \/>/);
  assert.match(
    placement,
    /<DisplayAdPlacement placement="home-bottom" slotId="1717629396" \/>/,
  );
});

test('Open Jobs uses its own responsive unit at the two spaced grid positions', () => {
  const catalogue = readFileSync('components/jobs/catalogue-grid.tsx', 'utf8');
  assert.match(
    catalogue,
    /enrichedJobs\.length >= 6 &&\s*\(index === 3 \|\| index === 8\)/,
  );
  assert.match(
    catalogue,
    /basePath === '\/jobs' \? \([\s\S]*?<DisplayAdPlacement\s+placement="open-jobs-feed"\s+slotId="2515384942"/,
  );
});

test('Closed Jobs uses its own responsive unit at the existing archive positions', () => {
  const archive = readFileSync('components/jobs/jobs-archive-view.tsx', 'utf8');
  assert.match(
    archive,
    /result\.data\.length >= 6 &&\s*\(index === 3 \|\| index === 8\) &&\s*\(isClosed \? \(\s*<DisplayAdPlacement\s+placement="closed-jobs-feed"\s+slotId="6556215078"/,
  );
  assert.match(archive, /const isClosed = !hub && status === 'closed'/);
});

test('Result Detail puts its own unit before recommended jobs in both layouts', () => {
  const detail = readFileSync(
    'components/exam-updates/exam-updates-detail.tsx',
    'utf8',
  );
  assert.match(
    detail,
    /const isPublishedResult =\s*update\.kind === 'RESULT' && update\.status === 'PUBLISHED'/,
  );
  assert.match(
    detail,
    /\{isPublishedResult \? \(\s*<DisplayAdPlacement placement="result-detail" slotId="7192996555" \/>\s*\) : [\s\S]*?\{recommendedJobsSlot \?\?/,
  );
});

test('Admit Card Detail puts its own unit before recommended jobs when published', () => {
  const detail = readFileSync(
    'components/exam-updates/exam-updates-detail.tsx',
    'utf8',
  );
  assert.match(
    detail,
    /const isPublishedAdmitCard =\s*update\.kind === 'ADMIT_CARD' && update\.status === 'PUBLISHED'/,
  );
  assert.match(
    detail,
    /\) : isPublishedAdmitCard \? \(\s*<DisplayAdPlacement\s+placement="admit-card-detail"\s+slotId="2196654899"\s*\/>\s*\) : [\s\S]*?\{recommendedJobsSlot \?\?/,
  );
});

test('exam detail separates Google from the house promo with notice and recommendation content', () => {
  const detail = readFileSync(
    'components/exam-updates/exam-updates-detail.tsx',
    'utf8',
  );
  assert.match(
    detail,
    /placement="admit-card-detail"[\s\S]*?<summary>Notice information<\/summary>[\s\S]*?\{recommendedPaperHubsSlot \?\?[\s\S]*?\{hasGooglePlacement && \(\s*<DisplayAdPlacement placement="exam-update-detail-promo" \/>/,
  );
});

test('Results and Admit Cards use separate units in the existing feed positions', () => {
  const feed = readFileSync(
    'components/exam-updates/exam-updates-list.tsx',
    'utf8',
  );
  assert.match(
    feed,
    /<DisplayAdPlacement\s+placement="exam-updates-feed"\s+slotId={adSlotId}/,
  );
  assert.match(
    feed,
    /activeTab.value === 'admit-cards' \? '4467595010' : '2033003366'/,
  );
  assert.match(feed, /adPlan\.adIndices\.has\(index\)/);
  assert.match(feed, /houseAd={adPlan\.houseAdIndices\.has\(index\)}/);
  assert.match(feed, /<ExamUpdatesAdPreview variant="bottom" \/>/);
});

test('Prepare File and Paper Hub use their own responsive units in existing positions', () => {
  const prepareFile = readFileSync('app/tools/prepare-file/page.tsx', 'utf8');
  assert.match(
    prepareFile,
    /<CommunityPrompt placement="tools-prepare-file" \/>\s*<\/div>\s*<DisplayAdPlacement\s+placement="prepare-file-bottom"\s+slotId="8907046245"/,
  );
  assert.equal(PAPERS_AD_SLOT, '8570491556');
  const paperHub = readFileSync(
    'components/papers/paper-hub-catalogue.tsx',
    'utf8',
  );
  assert.match(
    paperHub,
    /!filtered && \(index === 5 \|\| index === 10\) \? \(\s*<DisplayAdPlacement\s+placement="paper-hub-feed"\s+slotId={PAPERS_AD_SLOT}/,
  );
});

test('Paper catalogue and detail use one Google unit and long details have a separate promo', () => {
  const catalogue = readFileSync(
    'components/papers/paper-catalogue.tsx',
    'utf8',
  );
  assert.match(
    catalogue,
    /\{!query\.trim\(\) && matches\.length > 0 \? \(\s*<DisplayAdPlacement\s+placement="paper-catalogue"\s+slotId={PAPERS_AD_SLOT}/,
  );
  const detail = readFileSync(
    'app/papers/[examKey]/[paperSlug]/page.tsx',
    'utf8',
  );
  assert.equal((detail.match(/<DisplayAdPlacement\b/g) ?? []).length, 2);
  assert.match(
    detail,
    /previewQuestions\.length \+ jobs\.length >= 3 && \(\s*<DisplayAdPlacement placement="paper-detail-promo"/,
  );
  assert.match(
    detail,
    /<PaperReaderTabs\b[\s\S]*?<DisplayAdPlacement\s+placement="paper-detail"\s+slotId={PAPERS_AD_SLOT}\s*\/>\s*<CommunityPrompt placement="paper-detail"/,
  );
});

test('Mock Test ad appears between exam browsing sections and stays off attempts', () => {
  const catalogue = readFileSync('app/mock-tests/page.tsx', 'utf8');
  assert.match(
    catalogue,
    /<DisplayAdPlacement\s+placement="mock-test-feed"\s+slotId="3781520101"/,
  );
  const examView = readFileSync(
    'components/mock-tests/mock-test-exam-view.tsx',
    'utf8',
  );
  assert.match(
    examView,
    /<\/section>\s*<DisplayAdPlacement\s+placement="mock-test-feed"\s+slotId="3781520101"\s*\/>\s*<section\s+className={paperStyles\.section}\s+aria-labelledby="section-topic-practice-heading"/,
  );

  for (const path of [
    'app/mock-tests/[examKey]/[setSlug]/page.tsx',
    'components/mock-tests/mock-test-practice.tsx',
    'app/mock-tests/timed-demo/page.tsx',
  ]) {
    assert.doesNotMatch(
      readFileSync(path, 'utf8'),
      /DisplayAdPlacement|adsbygoogle/,
    );
  }
});

test('local placements show by default outside production and allow an explicit opt-out', () => {
  assert.equal(
    isLocalAdPreviewEnabled({
      nodeEnv: 'development',
      hostname: 'localhost',
      search: '?previewAd=1',
    }),
    true,
  );
  assert.equal(
    isLocalAdPreviewEnabled({
      nodeEnv: 'development',
      hostname: '127.0.0.1',
      search: '?foo=bar&previewAd=1',
    }),
    true,
  );
  assert.equal(
    isLocalAdPreviewEnabled({
      nodeEnv: 'development',
      hostname: 'localhost',
      search: '',
    }),
    true,
  );
  assert.equal(
    isLocalAdPreviewEnabled({
      nodeEnv: 'development',
      hostname: 'localhost',
      search: '?previewAd=0',
    }),
    false,
  );
  assert.equal(
    isLocalAdPreviewEnabled({
      nodeEnv: 'development',
      hostname: 'hodivo.app',
      search: '?previewAd=1',
    }),
    false,
  );
  assert.equal(
    isLocalAdPreviewEnabled({
      nodeEnv: 'production',
      hostname: 'localhost',
      search: '?previewAd=1',
    }),
    false,
  );
});

test('AdPlacementPreviewBox renders visitor-facing copy without AdSense scripts', () => {
  const markup = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'inline' }),
  );
  assert.match(markup, /Advertisement/);
  assert.match(markup, /Your ad could appear here/);
  assert.match(markup, /Have something exam aspirants would find useful/);
  assert.doesNotMatch(markup, /Ad placement preview|safe tap|100 px/);
  assert.match(markup, /href="\/advertise"[^>]*>Preview your ad<\/a>/);
  assert.match(markup, /data-ad-placement="inline"/);
  assert.doesNotMatch(markup, /googlesyndication|adsbygoogle|ca-pub-/i);
});

test('larger ad previews explain the audience and benefit', () => {
  const sidebar = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'sidebar' }),
  );
  const bottom = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'bottom' }),
  );
  assert.match(sidebar, /Reach exam aspirants/);
  assert.match(sidebar, /Showcase your course, service, or study material/);
  assert.match(bottom, /Have something exam aspirants would find useful/);
  assert.match(bottom, /See how it could appear on Hodivo/);
});

test('Job Detail uses the responsive unit in the viewport-selected placement', () => {
  const detail = readFileSync('components/jobs/job-detail-content.tsx', 'utf8');
  assert.match(
    detail,
    /const adSlotId = previewOnly \? undefined : '7623407248'/,
  );
  for (const placement of ['sidebar', 'inline']) {
    assert.match(
      detail,
      new RegExp(
        `<AdPlacementPreview\\s+placement="${placement}"(?:(?!/>)[\\s\\S])*?slotId=\\{adSlotId\\}`,
      ),
    );
  }
  assert.doesNotMatch(
    detail,
    /<AdPlacementPreview\s+placement="bottom"(?:(?!\/>)[\s\S])*?slotId=/,
  );

  const markup = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, {
      placement: 'inline',
      slotId: '7623407248',
    }),
  );
  assert.match(markup, /data-ad-slot="7623407248"/);
  assert.doesNotMatch(markup, /data-ad-preview|Ad placement preview/);
});

test('shouldRenderAdPreviewSlot renders exactly one slot per viewport and falls back when Job at a Glance is absent', () => {
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'sidebar',
      isDesktop: true,
      hasQuickFacts: true,
    }),
    true,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'inline',
      isDesktop: true,
      hasQuickFacts: true,
    }),
    false,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'sidebar',
      isDesktop: false,
      hasQuickFacts: true,
    }),
    false,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'inline',
      isDesktop: false,
      hasQuickFacts: true,
    }),
    true,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'sidebar',
      isDesktop: true,
      hasQuickFacts: false,
    }),
    false,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'inline',
      isDesktop: true,
      hasQuickFacts: false,
    }),
    true,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'bottom',
      isDesktop: true,
      hasQuickFacts: true,
    }),
    true,
  );
  assert.equal(
    shouldRenderAdPreviewSlot({
      placement: 'bottom',
      isDesktop: false,
      hasQuickFacts: true,
    }),
    true,
  );
});

test('JobDetailContent normal server render omits ad placement preview', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: sampleJob }),
  );
  assert.doesNotMatch(markup, /Ad placement preview/);
});

test('planHomeFeedAdPreview coordinates social, affiliate, and AdSense across columns without overlap', () => {
  const shortJob = planHomeFeedAdPreview(5, 'job');
  assert.equal(shortJob.adIndices.size, 0);
  assert.equal(shortJob.communityIndex, null);

  const jobs = planHomeFeedAdPreview(10, 'job');
  assert.equal(jobs.communityIndex, null);
  assert.deepEqual([...jobs.adIndices], [3, 8]);
  assert.deepEqual([...jobs.affiliateIndices], [9]);

  const results = planHomeFeedAdPreview(10, 'result');
  assert.equal(results.communityIndex, null);
  assert.deepEqual([...results.affiliateIndices], [3]);
  assert.deepEqual([...results.adIndices], [2, 7]);

  const admitCards = planHomeFeedAdPreview(10, 'admit-card');
  assert.equal(admitCards.communityIndex, 3);
  assert.deepEqual([...admitCards.affiliateIndices], [8]);
  assert.deepEqual([...admitCards.adIndices], [2, 7]);

  const deepJobs = planHomeFeedAdPreview(60, 'job');
  assert.equal(deepJobs.adIndices.size, 3);
  for (const adIdx of deepJobs.adIndices) {
    assert.equal(deepJobs.affiliateIndices.has(adIdx), false);
  }
});

test('planExamUpdatesAdPreview guards short lists and alternates up to three slots', () => {
  const short = planExamUpdatesAdPreview(5);
  assert.equal(short.adIndices.size, 0);
  assert.equal(short.showPreFooter, false);

  const medium = planExamUpdatesAdPreview(8);
  assert.deepEqual([...medium.adIndices], [3]);
  assert.equal(medium.showPreFooter, true);

  const full = planExamUpdatesAdPreview(30);
  assert.deepEqual([...full.adIndices], [3, 8, 12]);
  assert.deepEqual([...full.houseAdIndices], [8]);
  assert.equal(full.showPreFooter, true);
});
