import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AdPlacementPreviewBox,
  isLocalAdPreviewEnabled,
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
