import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  describePractice,
  pickCount,
  pickTime,
  parseStoredChoice,
  readStoredChoice,
  resolveSetupForm,
  storeChoice,
} from '../components/mock-tests/setup/setup-choices';
import { PillGroup } from '../components/mock-tests/setup/pill-group';
import { MockTestResultsView } from '../components/mock-tests/results/results-view';
import { PracticeSetupForm } from '../components/mock-tests/setup/practice-setup-form';

const form = { sections: ['math'], pool: 40, paceSeconds: 55 };

function blockedStorage(t: TestContext) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('blocked');
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'));
}

test('10 questions at exam pace are preselected, none without a pace', () => {
  assert.deepEqual(resolveSetupForm(form).setup, {
    sections: ['math'],
    count: 10,
    time: 'pace',
  });
  assert.equal(
    resolveSetupForm({ ...form, paceSeconds: null }).setup?.time,
    'none',
  );
  assert.equal(
    resolveSetupForm({
      ...form,
      paceSeconds: null,
      remembered: { count: 25, time: 'pace' },
    }).setup?.time,
    'none',
  );
});

test('remembered choices shrink to the pool; typed values are checked', () => {
  for (const count of [25, 33] as const) {
    const fitted = resolveSetupForm({
      ...form,
      pool: 3,
      remembered: { count, time: 'none' },
    });
    assert.equal(fitted.countChoice, 'all');
    assert.equal(fitted.setup?.count, 'all');
  }
  const typed = (countText: string) =>
    resolveSetupForm({ ...form, countChoice: 'custom', countText });
  assert.equal(typed('17').setup?.count, 17);
  assert.equal(typed('41').error, 'Type a number of questions from 1 to 40.');
  assert.equal(typed('').invalid, 'count');
  const minutes = (minutesText: string) =>
    resolveSetupForm({ ...form, timeChoice: 'custom', minutesText });
  assert.equal(minutes('240').setup?.time, 240);
  assert.equal(minutes('241').error, 'Type minutes from 1 to 240.');
  assert.equal(minutes('241').invalid, 'minutes');
  assert.equal(
    resolveSetupForm({ ...form, sections: [], pool: 0 }).error,
    'Tick at least one section.',
  );
});

test('typed fields are filled only on switching into them', () => {
  const shown = { countChoice: '25', countText: '' } as const;
  assert.deepEqual(pickCount('custom', shown, 40), {
    countChoice: 'custom',
    countText: '25',
  });
  assert.deepEqual(pickCount('custom', { ...shown, countChoice: 'all' }, 40), {
    countChoice: 'custom',
    countText: '40',
  });
  // Pressing Other again must not overwrite what was typed.
  assert.deepEqual(
    pickCount('custom', { countChoice: 'custom', countText: '17' }, 40),
    { countChoice: 'custom' },
  );
  assert.deepEqual(pickCount('custom', shown, 0), { countChoice: 'custom' });
  assert.deepEqual(pickCount('10', shown, 40), { countChoice: '10' });

  const time = { timeChoice: 'pace', minutesText: '' } as const;
  const minutes = (count: number, pace: number | null) =>
    pickTime('custom', time, count, pace).minutesText;
  assert.equal(minutes(25, 55), '23');
  assert.equal(minutes(25, null), '25');
  assert.equal(minutes(500, null), '240');
  assert.equal(minutes(0, null), '1');
  assert.deepEqual(pickTime('custom', { ...time, minutesText: '45' }, 25, 55), {
    timeChoice: 'custom',
  });
});

test('the sum is shown before starting', () => {
  assert.equal(
    describePractice(25, 'pace', 55),
    '25 questions, about 23 minutes',
  );
  assert.equal(describePractice(1, 'none', 55), '1 question, no time limit');
  assert.equal(describePractice(10, 1, null), '10 questions, 1 minute');
});

test('blocked or damaged storage is ignored', (t) => {
  assert.equal(parseStoredChoice('not json'), null);
  assert.equal(parseStoredChoice('{"count":0,"time":"none"}'), null);
  assert.equal(parseStoredChoice('null'), null);
  assert.deepEqual(parseStoredChoice('{"count":"all","time":5}'), {
    count: 'all',
    time: 5,
  });
  blockedStorage(t);
  assert.equal(readStoredChoice(), null);
  assert.doesNotThrow(() => storeChoice({ count: 10, time: 'none' }));
});

const sections = [
  { sectionId: 'math', label: 'Maths', questionCount: 30 },
  { sectionId: 'english', label: 'English', questionCount: 12 },
];
const render = (props: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(PracticeSetupForm, {
      sections,
      initialSections: ['math'],
      paceSeconds: 60,
      starting: false,
      error: null,
      onStart: () => {},
      ...props,
    }),
  );

test('the form ticks the chosen section and labels every group', () => {
  const html = render({});
  assert.equal(html.match(/type="checkbox"/g)?.length, 2);
  assert.equal(html.match(/checked=""/g)?.length, 1);
  assert.match(html, /<legend>Sections<\/legend>/);
  assert.match(html, /<legend>Questions<\/legend>/);
  assert.match(html, /<legend>Time<\/legend>/);
  assert.match(html, /Exam pace/);
  assert.match(html, /10 questions, about 10 minutes/);
  assert.doesNotMatch(render({ paceSeconds: null }), /Exam pace/);
  const topic = render({ fixedLabel: 'Algebra', sections: [sections[0]] });
  assert.doesNotMatch(topic, /type="checkbox"/);
  assert.match(topic, /Algebra/);
  const none = render({ initialSections: [] });
  for (const label of ['All 0', 'Other'])
    assert.match(none, new RegExp(`disabled="">${label}<`));
});

test('typed inputs announce their error', () => {
  const html = renderToStaticMarkup(
    createElement(PillGroup<'custom'>, {
      legend: 'Time',
      options: [{ value: 'custom', label: 'Minutes' }],
      value: 'custom',
      onSelect: () => {},
      input: {
        label: 'Minutes',
        value: '0',
        max: 240,
        invalid: true,
        describedBy: 'sum',
        onChange: () => {},
      },
    }),
  );
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /aria-describedby="sum"/);
});

test('results cannot restart twice while a start is pending', () => {
  const result = {
    examKey: 'demo',
    setSlug: 'practice',
    title: 'Demo',
    counts: { correct: 0, incorrect: 1, skipped: 0 },
    review: [],
    retryQuestionIds: ['q'],
  };
  const html = renderToStaticMarkup(
    createElement(MockTestResultsView, {
      set: { kind: 'practice', examKey: 'demo', questions: [] } as never,
      result: result as never,
      starting: true,
      onRetryMissed: () => {},
      onPracticeAgain: () => {},
    }),
  );
  assert.equal(html.match(/disabled=""/g)?.length, 2);
  assert.equal(html.match(/Starting…/g)?.length, 2);
});

// An early tap would otherwise submit the form natively and reload the page.
test('Start is inert in the server HTML, before the page is interactive', () => {
  assert.match(render({}), /<button type="submit"[^>]*disabled=""/);
});
