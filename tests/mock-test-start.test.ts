import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MockTestPractice } from '../components/mock-tests/mock-test-practice';
import { getMockTestSetForClient } from '../src/lib/mock-tests';

const set = getMockTestSetForClient('ssc-cgl', '2024-tier-2-paper-1');
assert.ok(set);

test('opening a fresh sitting asks the student to start', () => {
  const html = renderToStaticMarkup(createElement(MockTestPractice, { set }));
  assert.match(html, />Start practice<\/button>/);
});

test('opening history shows the existing attempt loading', () => {
  const html = renderToStaticMarkup(
    createElement(MockTestPractice, { set, initialAttemptId: 'saved-attempt' }),
  );
  assert.match(html, /Loading your attempt/);
  assert.doesNotMatch(html, /Start practice/);
});
