import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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

test('isLocalAdPreviewEnabled only enables on localhost with previewAd=1 outside production', () => {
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
    false,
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

test('AdPlacementPreviewBox renders Advertisement label and static placeholder without AdSense scripts', () => {
  const markup = renderToStaticMarkup(
    createElement(AdPlacementPreviewBox, { placement: 'inline' }),
  );
  assert.match(markup, /Advertisement/);
  assert.match(markup, /Ad placement preview/);
  assert.match(markup, /data-ad-placement="inline"/);
  assert.doesNotMatch(markup, /googlesyndication|adsbygoogle|ca-pub-/i);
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
  assert.deepEqual([...jobs.adIndices], [3]);
  assert.deepEqual([...jobs.affiliateIndices], [8]);

  const results = planHomeFeedAdPreview(10, 'result');
  assert.equal(results.communityIndex, null);
  assert.deepEqual([...results.affiliateIndices], [3]);
  assert.deepEqual([...results.adIndices], [8]);

  const admitCards = planHomeFeedAdPreview(10, 'admit-card');
  assert.equal(admitCards.communityIndex, 3);
  assert.deepEqual([...admitCards.affiliateIndices], [8]);
  assert.deepEqual([...admitCards.adIndices], []);

  const deepJobs = planHomeFeedAdPreview(60, 'job');
  assert.equal(deepJobs.adIndices.size, 3);
  for (const adIdx of deepJobs.adIndices) {
    assert.equal(deepJobs.affiliateIndices.has(adIdx), false);
  }
});

test('planExamUpdatesAdPreview guards short lists, avoids affiliate slots, and caps ads', () => {
  const short = planExamUpdatesAdPreview(5);
  assert.equal(short.adIndices.size, 0);
  assert.equal(short.showPreFooter, false);

  const medium = planExamUpdatesAdPreview(8);
  assert.deepEqual([...medium.adIndices], [7]);
  assert.equal(medium.showPreFooter, false);

  const full = planExamUpdatesAdPreview(30);
  assert.deepEqual([...full.adIndices], [7, 12, 17]);
  assert.equal(full.showPreFooter, true);
});
