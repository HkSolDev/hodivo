import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MathText } from '../components/mock-tests/ai/math-text.js';

test('MathText keeps fenced diagrams as text and renders outside formulas', () => {
  const html = renderToStaticMarkup(
    React.createElement(MathText, {
      text: 'Before $x^2$\n```\nfirst $y$ <b>bold</b>\nsecond line\n```\nAfter $z$',
    }),
  );
  const pre = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/);
  assert.ok(pre);
  assert.equal(pre[1], 'first $y$ &lt;b&gt;bold&lt;/b&gt;\nsecond line');
  assert.doesNotMatch(pre[1]!, /class="katex|<b>/);
  const outside = html.replace(pre[0], '');
  assert.equal((outside.match(/class="katex"/g) ?? []).length, 2);
});

test('MathText without fences does not render a pre', () => {
  const html = renderToStaticMarkup(
    React.createElement(MathText, { text: 'Solve $x^2$' }),
  );
  assert.doesNotMatch(html, /<pre\b/);
  assert.match(html, /class="katex/);
});
