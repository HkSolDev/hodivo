import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('advertising sample renders three contextual placement previews without an ad embed', async () => {
  const { default: AdvertisePage, metadata } =
    await import('../app/advertise/page');
  const html = renderToStaticMarkup(createElement(AdvertisePage));
  assert.match(html, /<h1>Advertise on Hodivo<\/h1>/);
  assert.match(html, /Records Assistant.*Study Planner.*Library Clerk/);
  assert.equal(
    (html.match(/aria-label="Sample advertisement"/g) ?? []).length,
    3,
  );
  assert.match(html, /Before the footer on Papers/);
  assert.match(html, /On a job detail page/);
  assert.match(html, /study-planner-sample\.webp/);
  assert.match(
    html,
    /media="\(min-width: 1050px\)" srcSet="\/study-planner-sidebar\.webp"/i,
  );
  assert.match(
    html,
    /media="\(min-width: 760px\)" srcSet="\/study-planner-papers\.webp"/i,
  );
  assert.doesNotMatch(html, /<script|<iframe|adsbygoogle|<form/);
  assert.equal(metadata.alternates?.canonical, 'https://hodivo.app/advertise');
});
