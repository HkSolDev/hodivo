import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isHodivoDirectPlacement } from '../lib/advertise/ad-placements';
import { AdSenseDisplayAd } from '../components/ads/adsense-display-ad';
import {
  isAdSenseServingEnabled,
  PAPERS_AD_SLOT,
} from '../components/ads/adsense';
import {
  adNetworkMeta,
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

test('corporate jobs has a dedicated direct placement', () => {
  assert.ok(isHodivoDirectPlacement('corporate-jobs-feed'));
});

test('live homepage ads are limited to the production Hodivo hostname', () => {
  assert.equal(isAdSenseServingEnabled('hodivo.app', 'production'), true);
  assert.equal(isAdSenseServingEnabled('hodivo.app', 'development'), false);
  assert.equal(isAdSenseServingEnabled('localhost', 'production'), false);
  assert.equal(
    isAdSenseServingEnabled('hodivo-preview.vercel.app', 'production'),
    false,
  );
});

test('the reusable renderer uses the supplied Google display unit without Hodivo promo fallback', () => {
  const html = renderToStaticMarkup(
    createElement(AdSenseDisplayAd, { slotId: '1234567890' }),
  );
  assert.match(html, /data-ad-slot="1234567890"/);
  assert.match(html, /data-full-width-responsive="true"/);
  assert.doesNotMatch(html, /Advertise from ₹1|Show your ad here/);
});

test('AdSenseDisplayAd collapses unfilled Google slots cleanly without .fallback', () => {
  const css = readFileSync(
    'components/ads/adsense-display-ad.module.css',
    'utf8',
  );
  assert.match(
    css,
    /\.slot\[data-ad-status='unfilled'\]\s*\{\s*display:\s*none\s*!important;\s*\}/,
  );
  assert.doesNotMatch(css, /\.fallback/);
});

test('a Google slot waits for an explicit unfilled status', () => {
  const css = readFileSync(
    'components/ads/adsense-display-ad.module.css',
    'utf8',
  );
  assert.doesNotMatch(css, /data-ad-wait-expired/);
});

test('homepage repeats a Hodivo Direct slot after every 4 cards, without moving slots as feeds grow', () => {
  for (const column of ['job', 'result', 'admit-card'] as const) {
    assert.deepEqual(
      [...planHomeFeedAdPreview(24, column).adIndices],
      [3, 7, 11, 15, 19, 23],
    );
    assert.equal(planHomeFeedAdPreview(400, column).adIndices.size, 100);
    assert.equal(planHomeFeedAdPreview(3, column).adIndices.size, 0);
    const full = planHomeFeedAdPreview(60, column);
    for (let itemCount = 0; itemCount <= 60; itemCount += 1) {
      const partial = planHomeFeedAdPreview(itemCount, column);
      for (const key of ['adIndices', 'affiliateIndices'] as const) {
        assert.deepEqual(
          [...partial[key]].filter((index) => index < itemCount),
          [...partial[key]],
        );
        assert.deepEqual([...full[key]].slice(0, partial[key].size), [
          ...partial[key],
        ]);
      }
    }
    for (const index of full.affiliateIndices) {
      assert.equal(full.adIndices.has(index), false);
    }
    if (full.communityIndex !== null) {
      assert.equal(full.adIndices.has(full.communityIndex), false);
      assert.equal(full.affiliateIndices.has(full.communityIndex), false);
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
  const feed = ['exam-updates-list', 'exam-update-card']
    .map((name) => readFileSync(`components/exam-updates/${name}.tsx`, 'utf8'))
    .join('');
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
    /\{isUnfiltered && matches\.length > 0 \? \(\s*<DisplayAdPlacement\s+placement="paper-catalogue"\s+slotId={PAPERS_AD_SLOT}/,
  );
  const detail = readFileSync(
    'app/papers/[examKey]/[paperSlug]/page.tsx',
    'utf8',
  );
  assert.equal((detail.match(/<DisplayAdPlacement\b/g) ?? []).length, 2);
  assert.match(
    detail,
    /previewQuestions\.length \+ jobs\.length >= 3 && \(\s*<div className={styles\.adBuffer}>\s*<DisplayAdPlacement placement="paper-detail-promo"/,
  );
  assert.match(
    detail,
    /<PaperReaderTabs\b[\s\S]*?<DisplayAdPlacement\s+placement="paper-detail"\s+slotId={PAPERS_AD_SLOT}\s*\/>\s*<\/div>\s*<CommunityPrompt placement="paper-detail"/,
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
    /<\/section>\s*<DisplayAdPlacement\s+placement="mock-test-feed"\s+slotId="3781520101"\s*\/>\s*<section[^>]*?aria-labelledby="section-topic-practice-heading"/,
  );

  for (const path of [
    'app/mock-tests/[examKey]/[setSlug]/page.tsx',
    'components/mock-tests/mock-test-practice.tsx',
    'components/mock-tests/format-countdown.ts',
    'components/mock-tests/palette/number-grid.tsx',
    'components/mock-tests/palette/question-palette.tsx',
    'components/mock-tests/palette/palette.module.css',
    'components/mock-tests/player/attempt-header.tsx',
    'components/mock-tests/player/nat-answer-input.tsx',
    'components/mock-tests/player/option-inputs.tsx',
    'components/mock-tests/player/question-card.tsx',
    'components/mock-tests/player/retry-delay.ts',
    'components/mock-tests/player/save-status.tsx',
    'components/mock-tests/player/submit-bar.tsx',
    'components/mock-tests/player/use-answer-saving.ts',
    'components/mock-tests/player/use-attempt-state.ts',
    'components/mock-tests/player/use-attempt-timer.ts',
    'components/mock-tests/player/use-questions.ts',
    'components/mock-tests/player/use-resume-attempt.ts',
    'components/mock-tests/player/use-start-attempt.ts',
    'components/mock-tests/player/use-submit-attempt.ts',
    'components/mock-tests/attempt-row.tsx',
    'components/mock-tests/results/results-view.tsx',
    'components/mock-tests/results/review-answers.tsx',
    'components/mock-tests/results/review-card.tsx',
    'components/mock-tests/results/review-option-value.tsx',
    'components/mock-tests/results/score-summary.tsx',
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
  assert.match(markup, /data-ad-network="hodivo"/);
  assert.match(markup, /Sponsored/);
  assert.match(markup, /Show your ad here from ₹1/);
  assert.match(markup, /Got something to promote/);
  assert.doesNotMatch(markup, /Ad placement preview|safe tap|100 px/);
  assert.match(markup, /href="\/advertise"[^>]*>Advertise from ₹1<\/a>/);
  assert.match(markup, /data-ad-placement="inline"/);
  assert.doesNotMatch(markup, /googlesyndication|adsbygoogle|ca-pub-/i);
});

test('adNetworkMeta and AdPlacementPreviewBox separate Google and Hodivo direct networks', () => {
  assert.deepEqual(adNetworkMeta(true), {
    network: 'hodivo',
    label: 'Sponsored',
  });
  assert.deepEqual(adNetworkMeta(false), {
    network: 'google',
    label: 'Advertisement',
  });

  const googleSlotMarkup = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, {
      placement: 'inline',
      slotId: '1234567890',
    }),
  );
  assert.match(googleSlotMarkup, /data-ad-network="google"/);
  assert.match(googleSlotMarkup, /Advertisement/);
  assert.doesNotMatch(googleSlotMarkup, /Sponsored/);

  const googlePreviewMarkup = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, {
      placement: 'sidebar',
      googlePreview: true,
    }),
  );
  assert.match(googlePreviewMarkup, /data-ad-network="google"/);
  assert.match(googlePreviewMarkup, /Advertisement/);
  assert.doesNotMatch(googlePreviewMarkup, /Sponsored/);

  const directMarkup = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'sidebar' }),
  );
  assert.match(directMarkup, /data-ad-network="hodivo"/);
  assert.match(directMarkup, /Sponsored/);
  assert.doesNotMatch(directMarkup, /Advertisement/);
});

test('Google slots never wrap HodivoDirectAd in home-overview-feed or ad-placement-preview', () => {
  const feedSource = readFileSync(
    'components/jobs/home-overview-feed.tsx',
    'utf8',
  );
  assert.doesNotMatch(feedSource, /HodivoPilotAd|AdSenseDisplayAd|GoogleAd/);
  assert.match(feedSource, /<HodivoDirectAd/);

  const previewSource = readFileSync(
    'components/jobs/ad-placement-preview.tsx',
    'utf8',
  );
  assert.doesNotMatch(previewSource, /HodivoPilotAd/);
  assert.match(
    previewSource,
    /slotId \?\s*\(\s*<AdSenseDisplayAd slotId=\{slotId\} \/>\s*\)\s*:\s*googlePreview \?\s*\(\s*<GoogleAdSlotPreview \/>\s*\)\s*:\s*\(\s*<HodivoDirectAd/,
  );
  assert.match(
    previewSource,
    /\{isDirect \?\s*\(\s*isHodivoDirectPlacement\(placement\) \?\s*\(\s*<HodivoDirectAd/,
  );
});

test('larger ad previews explain the audience and benefit', () => {
  const sidebar = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'sidebar' }),
  );
  const bottom = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'bottom' }),
  );
  assert.match(sidebar, /Promote on Hodivo/);
  assert.match(sidebar, /YouTube channel, app, website, coaching, or product/);
  assert.match(bottom, /Got something to promote/);
  assert.match(bottom, /Goes live right after payment — pause anytime/);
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

test('planHomeFeedAdPreview coordinates social, affiliate, and ads across columns without overlap', () => {
  const shortJob = planHomeFeedAdPreview(5, 'job');
  assert.deepEqual([...shortJob.adIndices], [3]);
  assert.equal(shortJob.affiliateIndices.size, 0);
  assert.equal(shortJob.communityIndex, null);

  const jobs = planHomeFeedAdPreview(10, 'job');
  assert.equal(jobs.communityIndex, null);
  assert.deepEqual([...jobs.affiliateIndices], [8]);

  const results = planHomeFeedAdPreview(10, 'result');
  assert.equal(results.communityIndex, null);
  assert.deepEqual([...results.affiliateIndices], [4]);

  const admitCards = planHomeFeedAdPreview(10, 'admit-card');
  assert.equal(admitCards.communityIndex, 2);
  assert.deepEqual([...admitCards.affiliateIndices], [8]);
});

test('planExamUpdatesAdPreview guards short lists and alternates every slot without a cap', () => {
  const short = planExamUpdatesAdPreview(5);
  assert.equal(short.adIndices.size, 0);

  const medium = planExamUpdatesAdPreview(8);
  assert.deepEqual([...medium.adIndices], [3]);

  const full = planExamUpdatesAdPreview(30);
  assert.deepEqual([...full.adIndices], [3, 8, 12, 17, 21, 26]);
  assert.deepEqual([...full.houseAdIndices], [8, 17, 26]);

  const long = planExamUpdatesAdPreview(60);
  assert.deepEqual(
    [...long.adIndices],
    [3, 8, 12, 17, 21, 26, 30, 35, 39, 44, 48, 53, 57],
  );
  assert.deepEqual([...long.houseAdIndices], [8, 17, 26, 35, 44, 53]);
});

test('hodivoDirectSize maps placements and AdPlacementPreviewBox tags only direct slots', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const React = await import('react');
  const { AdPlacementPreviewBox, hodivoDirectSize } =
    await import('../components/jobs/ad-placement-preview');

  assert.equal(hodivoDirectSize('sidebar'), 'tall');
  assert.equal(hodivoDirectSize('home-bottom'), 'wide');
  assert.equal(hodivoDirectSize('paper-detail-promo'), 'wide');
  assert.equal(hodivoDirectSize('inline'), 'compact');
  assert.equal(hodivoDirectSize('home-job'), 'compact');

  const directSidebar = renderToStaticMarkup(
    React.createElement(AdPlacementPreviewBox, { placement: 'sidebar' }),
  );
  assert.match(directSidebar, /data-ad-size="tall"/);

  const googleSidebar = renderToStaticMarkup(
    React.createElement(AdPlacementPreviewBox, {
      placement: 'sidebar',
      googlePreview: true,
    }),
  );
  assert.doesNotMatch(googleSidebar, /data-ad-size=/);
});

test('a Hodivo-only sidebar goes live on desktop without a Google ad ID', async (t) => {
  const { getDetailAdSnapshot } =
    await import('../components/jobs/ad-placement-preview');
  const previous = globalThis.window;
  const env = process.env as Record<string, string | undefined>;
  const previousEnv = env.NODE_ENV;
  env.NODE_ENV = 'production';
  t.after(() => {
    globalThis.window = previous;
    if (previousEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = previousEnv;
  });
  const visit = (desktop: boolean) => {
    globalThis.window = {
      location: { hostname: 'hodivo.app', search: '' },
      matchMedia: () => ({ matches: desktop }),
    } as unknown as typeof globalThis.window;
  };

  visit(true);
  assert.equal(getDetailAdSnapshot('sidebar', true, undefined, true), 'live');
  assert.equal(getDetailAdSnapshot('sidebar', true), false);
  visit(false);
  assert.equal(getDetailAdSnapshot('sidebar', true, undefined, true), false);
});
