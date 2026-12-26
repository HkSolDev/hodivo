import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  COMMUNITY_PLATFORMS,
  COMMUNITY_ROTATION_EPOCH_MS,
  getCommunityPrompt,
} from '../frontend/community-links';
import { CommunityPrompt } from '../components/community/community-prompt';
import { Footer } from '../components/layout/footer';
import {
  homeCommunityPromptIndex,
  homeStudyResourceSlots,
} from '../frontend/home-view';

const HOUR_MS = 3_600_000;

test('hourly rotation cycles through all social platforms in order', () => {
  const picks = Array.from({ length: 6 }, (_, hour) =>
    getCommunityPrompt(COMMUNITY_ROTATION_EPOCH_MS + hour * HOUR_MS),
  );
  assert.deepEqual(
    picks.map((p) => p.platform),
    ['telegram', 'whatsapp', 'youtube', 'instagram', 'x', 'facebook'],
  );
  assert.equal(COMMUNITY_PLATFORMS.length, 6);
});

test('hourly rotation switches exactly on the hour boundary', () => {
  const justBeforeBoundary = COMMUNITY_ROTATION_EPOCH_MS + HOUR_MS - 1;
  const exactBoundary = COMMUNITY_ROTATION_EPOCH_MS + HOUR_MS;
  assert.equal(getCommunityPrompt(justBeforeBoundary).platform, 'telegram');
  assert.equal(getCommunityPrompt(exactBoundary).platform, 'whatsapp');
});

test('hourly rotation wraps cleanly across midnight and multi-day spans', () => {
  const beforeMidnight = Date.UTC(2026, 11, 10, 23, 59, 59);
  const afterMidnight = Date.UTC(2026, 11, 11, 0, 0, 0);
  const before = getCommunityPrompt(beforeMidnight);
  const after = getCommunityPrompt(afterMidnight);
  const beforeIndex = COMMUNITY_PLATFORMS.findIndex(
    (p) => p.platform === before.platform,
  );
  const expectedAfter =
    COMMUNITY_PLATFORMS[(beforeIndex + 1) % COMMUNITY_PLATFORMS.length];
  assert.equal(after.platform, expectedAfter.platform);
});

test('fresh visit after hour rollover resolves the new platform', () => {
  const hourOneHtml = renderToStaticMarkup(
    React.createElement(CommunityPrompt, {
      placement: 'home-feed',
      variant: 'feed',
      nowMs: COMMUNITY_ROTATION_EPOCH_MS,
    }),
  );
  const hourTwoHtml = renderToStaticMarkup(
    React.createElement(CommunityPrompt, {
      placement: 'home-feed',
      variant: 'feed',
      nowMs: COMMUNITY_ROTATION_EPOCH_MS + HOUR_MS,
    }),
  );
  assert.match(hourOneHtml, /Join on Telegram/);
  assert.match(hourOneHtml, /New vacancies, results &amp; admit cards/);
  assert.match(hourOneHtml, /href="https:\/\/t\.me\/HodivoJobAlerts"/);
  assert.match(hourTwoHtml, /Follow on WhatsApp/);
  assert.match(hourTwoHtml, /Get job &amp; exam alerts on WhatsApp/);
  assert.match(
    hourTwoHtml,
    /href="https:\/\/whatsapp\.com\/channel\/0029Vb9zB6RA2pLFvJbVpY3w"/,
  );
});

test('CommunityPrompt renders one tappable link with logo, copy, and action for every platform', () => {
  COMMUNITY_PLATFORMS.forEach((expected, index) => {
    const html = renderToStaticMarkup(
      React.createElement(CommunityPrompt, {
        placement: 'job-detail',
        nowMs: COMMUNITY_ROTATION_EPOCH_MS + index * HOUR_MS,
      }),
    );
    const linkMatches = html.match(/<a /g) ?? [];
    assert.equal(linkMatches.length, 1);
    assert.match(html, /<svg /);
    assert.ok(html.includes(expected.href));
    assert.ok(html.includes(expected.actionLabel));
  });
});

test('CommunityPrompt renders a dismiss button only when dismissible is enabled', () => {
  const persistent = renderToStaticMarkup(
    React.createElement(CommunityPrompt, {
      placement: 'job-detail',
      nowMs: COMMUNITY_ROTATION_EPOCH_MS,
    }),
  );
  const dismissible = renderToStaticMarkup(
    React.createElement(CommunityPrompt, {
      placement: 'typing-complete',
      dismissible: true,
      nowMs: COMMUNITY_ROTATION_EPOCH_MS,
    }),
  );
  assert.doesNotMatch(persistent, /Dismiss community prompt/);
  assert.match(dismissible, /Dismiss community prompt/);
});

test('homepage staggers community prompts before slot 7 and keeps slot 7 for study resources', () => {
  const items = Array.from({ length: 15 }, (_, index) => ({
    id: `job-${index}`,
  }));
  const mockResource = {
    primary: { id: 'res-1' },
  };
  assert.equal(homeCommunityPromptIndex(items.length, 0), 2);
  assert.equal(homeCommunityPromptIndex(items.length, 1), 3);
  assert.equal(homeCommunityPromptIndex(items.length, 2), 4);
  assert.equal(homeCommunityPromptIndex(2, 0), null);

  const slots = homeStudyResourceSlots(items, [mockResource]);
  assert.equal(slots.get(6)?.primary.id, 'res-1');
  assert.equal(slots.get(13)?.primary.id, 'res-1');
});

test('footer exposes all five social platforms every hour', () => {
  const html = renderToStaticMarkup(React.createElement(Footer));
  for (const platform of COMMUNITY_PLATFORMS) {
    assert.ok(
      html.includes(`href="${platform.href}"`),
      `Expected footer to include ${platform.platform} (${platform.href})`,
    );
    assert.ok(
      html.includes(`>${platform.label}<`),
      `Expected footer to include label ${platform.label}`,
    );
  }
});
