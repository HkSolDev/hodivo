import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttemptGroups } from '../components/mock-tests/attempt-row';
import {
  formatTimeTaken,
  groupAttempts,
  scorePercent,
  type HistoryAttempt,
} from '../src/lib/mock-history';
import { attemptTypeLabel } from '../src/lib/mock-test-store/attempts';

const done: HistoryAttempt = {
  id: 'done 1',
  status: 'finalized',
  updatedAt: '2026-12-28T20:00:00.000Z',
  examName: 'SSC CGL',
  typeLabel: 'Full paper',
  set: { examKey: 'ssc', setSlug: 'paper', title: 'SSC CGL 2025 Tier 2' },
  score: {
    correct: 106,
    total: 150,
    elapsedSeconds: 125,
    overallMarksScaled: 212,
    maxMarksScaled: 390,
    markingScale: 1,
  },
};
const open: HistoryAttempt = {
  ...done,
  id: 'open',
  status: 'in_progress',
  score: null,
};
const render = (attempts: HistoryAttempt[]) =>
  renderToStaticMarkup(createElement(AttemptGroups, { attempts }));

test('attempts group as in progress first, keeping order, without empty groups', () => {
  const older = { ...done, id: 'older' };
  assert.deepEqual(groupAttempts([done, open, older]), [
    { heading: 'In progress', attempts: [open] },
    { heading: 'Finished', attempts: [done, older] },
  ]);
  assert.deepEqual(groupAttempts([done]), [
    { heading: 'Finished', attempts: [done] },
  ]);
  assert.deepEqual(groupAttempts([]), []);
});

test('percent comes only from saved marks', () => {
  assert.equal(scorePercent(done.score!), 54);
  assert.equal(
    scorePercent({ ...done.score!, overallMarksScaled: null }),
    null,
  );
  assert.equal(scorePercent({ ...done.score!, maxMarksScaled: 0 }), null);
});

test('a finished card is one link with marks, percent and time', () => {
  const html = render([done]);
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.match(html, /href="\/mock-tests\/ssc\/paper\?attemptId=done%201"/);
  assert.match(html, /SSC CGL 2025 Tier 2/);
  assert.match(html, /Full paper/);
  assert.match(html, /212 \/ 390 marks/);
  assert.match(html, /54%/);
  assert.match(html, />2m</);
  assert.match(html, />29 Dec 2026</);
  assert.doesNotMatch(html, /Review|Resume|In progress/);
});

test('count-only scores show correct out of total and no percent', () => {
  const score = { ...done.score!, overallMarksScaled: null };
  const html = render([{ ...done, score }]);
  assert.match(html, /106 of 150 correct/);
  assert.doesNotMatch(html, /\d%</);
});

test('an unfinished card shows the time in India and how to go on', () => {
  const html = render([open]);
  assert.match(html, /In progress/);
  assert.match(html, /29 Dec 2026, 1:30\s?am/);
  assert.match(html, /Tap to resume/);
  assert.doesNotMatch(html, /marks|correct/);
});

test('no attempts offers one way to start', () => {
  const html = render([]);
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.match(html, /href="\/mock-tests"[^>]*>Start a mock test</);
});

test('the attempt type names retries, mistakes, sections and full papers', () => {
  const label = (
    practiceSlug: string | null,
    isRetry = false,
    sectionIds: string[] = [],
  ) => attemptTypeLabel({ practiceSlug, isRetry, sectionIds });
  assert.equal(label(null), 'Full paper');
  assert.equal(label('mistakes', true), 'Retry');
  assert.equal(label('mistakes'), 'Mistakes');
  assert.equal(
    label('practice', false, ['reasoning', 'maths', 'maths']),
    'Section: Maths, Reasoning',
  );
});

test('time taken reads in plain words', () => {
  assert.deepEqual([0, 45, 60, 1125, 3600, 7080].map(formatTimeTaken), [
    '0s',
    '45s',
    '1m',
    '18m',
    '1h',
    '1h 58m',
  ]);
});
