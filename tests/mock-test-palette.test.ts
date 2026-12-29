import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NumberGrid } from '../components/mock-tests/palette/number-grid';
import {
  PaletteTrigger,
  QuestionPalette,
} from '../components/mock-tests/palette/question-palette';

const items = [
  { number: 1, answered: true },
  { number: 2, answered: false },
  { number: 3, answered: true },
];
const render = (filter: 'all' | 'unanswered', current = 1) =>
  renderToStaticMarkup(
    createElement(NumberGrid, { items, current, filter, onSelect: () => {} }),
  );

test('labels and visual indicators describe answered and current states', () => {
  const html = render('all');
  assert.match(html, /aria-label="Question 1, answered, current"/);
  assert.match(html, /aria-label="Question 2, unanswered"/);
  assert.match(html, /aria-current="step"/);
  assert.match(html, /✓/);
});

test('unanswered filter keeps original question numbers', () => {
  const html = render('unanswered');
  assert.match(html, /Question 2, unanswered/);
  assert.doesNotMatch(html, /Question 1,/);
  assert.doesNotMatch(html, /Question 3,/);
});

test('empty filtered list explains there are no unanswered questions', () => {
  const html = renderToStaticMarkup(
    createElement(NumberGrid, {
      items: [items[0]],
      current: 1,
      filter: 'unanswered',
      onSelect: () => {},
    }),
  );
  assert.match(html, /No unanswered questions/);
});

test('no palette button can submit the answers form', () => {
  const dialog = { current: null };
  const html = renderToStaticMarkup(
    createElement(
      'form',
      null,
      createElement(PaletteTrigger, { dialog, current: 1, total: 3 }),
      createElement(QuestionPalette, {
        dialog,
        items,
        current: 1,
        onSelect: () => {},
      }),
    ),
  );
  const buttons = html.match(/<button[^>]*>/g) ?? [];
  assert.ok(buttons.length > items.length);
  for (const button of buttons) assert.match(button, /type="button"/);
});
