import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HodivoDirectAdCard,
  type HodivoDirectDelivery,
} from '../components/ads/hodivo-direct-ad';
import { buildApp } from '../src/app.js';

const imageDelivery: HodivoDirectDelivery = {
  deliveryId: '11111111-2222-4333-8444-555555555555',
  imageUrl: '/api/ad-delivery/media/abc123.webp',
  headline: 'Crack SSC <2026> & RRB',
  description: 'Daily mocks with "expert" solutions.',
  businessName: 'Apex <Academy>',
};

const textDelivery: HodivoDirectDelivery = {
  deliveryId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  imageUrl: null,
  headline: 'Free mock test series',
  description: 'Full length bilingual mocks.',
  businessName: 'Hodivo Partner',
};

test('HodivoDirectAdCard renders tall, compact, and wide layouts with image creatives', () => {
  for (const size of ['tall', 'compact', 'wide'] as const) {
    const html = renderToStaticMarkup(
      createElement(HodivoDirectAdCard, { delivery: imageDelivery, size }),
    );
    assert.match(html, /<form[^>]*action="\/api\/ad-delivery\/click"/);
    assert.match(html, /method="post"/i);
    assert.match(html, new RegExp(`data-ad-size="${size}"`));
    assert.match(html, new RegExp(`class="[^"]*\\b${size}\\b[^"]*"`));
    assert.match(
      html,
      new RegExp(
        `<input type="hidden" name="deliveryId" value="${imageDelivery.deliveryId}"`,
      ),
    );
    assert.match(html, /src="\/api\/ad-delivery\/media\/abc123\.webp"/);
    assert.match(html, /alt="Apex &lt;Academy&gt;"/);
    // The blurred backdrop is decoration: hidden from screen readers.
    assert.match(html, /<img[^>]*alt="" aria-hidden="true"/);
    assert.equal(html.match(/<img\b/g)?.length, 2);
    assert.match(html, /Crack SSC &lt;2026&gt; &amp; RRB/);
    assert.match(html, /Learn more/);
    if (size === 'compact') {
      assert.doesNotMatch(html, /Daily mocks with/);
    } else {
      assert.match(html, /Daily mocks with &quot;expert&quot; solutions\./);
    }
  }
});

test('HodivoDirectAdCard renders text-only creatives without img tag', () => {
  for (const size of ['tall', 'compact', 'wide'] as const) {
    const html = renderToStaticMarkup(
      createElement(HodivoDirectAdCard, { delivery: textDelivery, size }),
    );
    assert.doesNotMatch(html, /<img\b/);
    assert.match(html, /class="[^"]*\btextOnly\b[^"]*"/);
    assert.match(html, /Free mock test series/);
    assert.match(html, /Hodivo Partner/);
  }
});

test('buildApp returns 204 no-store for POST /api/ad-delivery/placements when disabled', async (t) => {
  const app = buildApp(null, {
    NODE_ENV: 'production',
    SITE_URL: 'https://hodivo.app',
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/ad-delivery/placements',
    headers: { 'content-type': 'application/json' },
    payload: { placement: 'home-job' },
  });

  assert.equal(response.statusCode, 204);
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('the card names the destination and keeps the description when there is no picture', () => {
  const delivery = {
    ...textDelivery,
    description: 'Shown without a picture.',
    destinationHostname: 'shop.example',
  };
  const html = renderToStaticMarkup(
    createElement(HodivoDirectAdCard, { delivery, size: 'compact' }),
  );
  assert.match(html, /shop\.example/);
  assert.match(html, /Shown without a picture\./);
});
