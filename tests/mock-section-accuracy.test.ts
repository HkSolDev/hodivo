import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { sectionAccuracy } from '../src/lib/mock-practice';
import { MockTestPractice } from '../components/mock-tests/mock-test-practice';
import { MockTestResultsView } from '../components/mock-tests/results/results-view';

const item = (sectionId: string, status: string, id = sectionId) => ({
  id,
  sectionId,
  sectionLabel: sectionId.toUpperCase(),
  status,
});

test('sections are counted with skips in the total, weakest first', () => {
  assert.deepEqual(
    sectionAccuracy([
      item('maths', 'correct'),
      item('maths', 'correct'),
      item('english', 'correct'),
      item('english', 'skipped'),
      item('reasoning', 'incorrect'),
    ]),
    [
      { sectionId: 'reasoning', label: 'REASONING', correct: 0, total: 1 },
      { sectionId: 'english', label: 'ENGLISH', correct: 1, total: 2 },
      { sectionId: 'maths', label: 'MATHS', correct: 2, total: 2 },
    ],
  );
});

test('equally weak sections put the one with more questions first', () => {
  const rows = sectionAccuracy([
    item('a', 'skipped'),
    item('b', 'incorrect'),
    item('b', 'incorrect'),
  ]);
  assert.deepEqual(
    rows.map((row) => row.sectionId),
    ['b', 'a'],
  );
});

test('old results without a usable section id are counted but not linked', () => {
  assert.deepEqual(
    sectionAccuracy([
      { sectionLabel: 'History', status: 'correct' },
      { sectionLabel: 'History', status: 'incorrect' },
      { status: 'skipped' },
      { sectionId: '../x', sectionLabel: 'Odd', status: 'correct' },
    ]),
    [
      { sectionId: null, label: 'Other questions', correct: 0, total: 1 },
      { sectionId: null, label: 'History', correct: 1, total: 2 },
      { sectionId: null, label: 'Odd', correct: 1, total: 1 },
    ],
  );
  assert.deepEqual(sectionAccuracy([]), []);
});

const review = [item('maths', 'correct', 'q1'), item('gk', 'skipped', 'q2')];

const render = (result: object) =>
  renderToStaticMarkup(
    createElement(MockTestResultsView, {
      set: { kind: 'practice', examKey: 'demo', questions: [] } as never,
      attemptId: 'at1',
      result: {
        counts: { correct: 1, incorrect: 0, skipped: 1 },
        review,
        retryQuestionIds: ['q2'],
        ...result,
      } as never,
    }),
  );

test('results list each section with a link to its setup', () => {
  const html = render({});
  assert.match(html, /Accuracy by section/);
  assert.match(html, /0 of 1 correct[\s\S]*1 of 1 correct/);
  assert.match(html, /href="\/mock-tests\/demo\/section-gk\?from=at1"/);
  assert.match(html, /aria-label="Practise this GK"/);
  assert.match(html, /aria-label="Practise this MATHS"/);
});

test('a marked paper shows section scores and accuracy links', () => {
  const marked = {
    overallMarksScaled: 2,
    maxMarksScaled: 4,
    markingScale: 1,
    sectionScores: [
      { sectionId: 'gk', label: 'GK', marksScaled: 2, maxMarksScaled: 4 },
    ],
  };
  const html = render(marked);
  assert.match(html, /Section scores/);
  assert.match(html, /Accuracy by section/);
  assert.match(html, /href="\/mock-tests\/demo\/section-gk\?from=at1"/);
  assert.match(render({ ...marked, sectionScores: [] }), /Accuracy by section/);
});

// Back restores the page as first rendered, without the id now in the URL.
test('an attempt id in the address is resumed after going back', () => {
  const html = renderToStaticMarkup(
    createElement(
      SearchParamsContext.Provider,
      { value: new URLSearchParams('attemptId=at1') },
      createElement(MockTestPractice, {
        set: { kind: 'section', examKey: 'demo', questions: [] } as never,
      }),
    ),
  );
  assert.match(html, /Loading your attempt/);
});
