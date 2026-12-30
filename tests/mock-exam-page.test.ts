import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { splitSourcePapers } from '../src/lib/mock-test-display';

const paper = (
  setSlug: string,
  questionCount: number,
  examCycleYear: number,
  sittingDate: string | null,
) => ({
  id: setSlug,
  setSlug,
  title: setSlug,
  stageLabel: 'Tier II',
  paperTypeLabel: 'Paper 1',
  shift: null,
  isTimed: true,
  durationSeconds: 8100,
  markingLabel: '+3/−1',
  questionCount,
  examCycleYear,
  sittingDate,
});
const papers = [
  paper('tiny', 7, 2024, '2025-01-20'),
  paper('old', 139, 2022, '2023-03-02'),
  paper('undated', 140, 2024, null),
  paper('new', 141, 2025, '2026-01-19'),
  paper('mid', 142, 2024, '2025-01-18'),
];
const slugs = (list: { setSlug: string }[]) => list.map((p) => p.setSlug);

test('full papers come first, newest first, and short sets are apart', () => {
  const { full, short } = splitSourcePapers(papers);
  assert.deepEqual(slugs(full), ['new', 'mid', 'undated', 'old']);
  assert.deepEqual(slugs(short), ['tiny']);
  assert.deepEqual(splitSourcePapers([]), { full: [], short: [] });
});

test('a set of exactly half the largest size still counts as full', () => {
  const split = (...counts: number[]) => {
    const sets = counts.map((n) => paper(`n${n}`, n, 2024, null));
    const { full, short } = splitSourcePapers(sets);
    return [slugs(full), slugs(short)];
  };
  assert.deepEqual(split(140, 70), [['n140', 'n70'], []]);
  assert.deepEqual(split(141, 70, 71), [['n141', 'n71'], ['n70']]);
});

const hooks = registerHooks({
  resolve(specifier, context, next) {
    const stub = (source: string) => ({
      shortCircuit: true,
      url: `data:text/javascript,${source}`,
    });
    if (specifier.endsWith('providers/workspace-provider'))
      return stub('export const useWorkspace=()=>({accountName:null});');
    if (specifier === 'next/headers')
      return stub('export const headers=async()=>new Headers();');
    if (specifier.endsWith('auth/server-session'))
      return stub('export const hasSession=async()=>true;');
    return next(specifier, context);
  },
});
const { MockTestExamView } =
  await import('../components/mock-tests/mock-test-exam-view');
const { default: MistakesPage } =
  await import('../app/mock-tests/[examKey]/mistakes/page');
hooks.deregister();

const exam = {
  groupId: 'ssc',
  groupLabel: 'SSC',
  examKey: 'ssc-cgl',
  examName: 'SSC CGL',
  examFullName: 'Combined Graduate Level',
};

const examPage = (sourcePapers: typeof papers) => {
  return renderToStaticMarkup(
    createElement(MockTestExamView, {
      data: {
        exam,
        sourcePapers: sourcePapers as never,
        sections: [
          {
            sectionId: 'maths',
            label: 'Maths',
            setSlug: 'section-maths',
            questionCount: 2,
          },
        ] as never,
        topics: [
          {
            sectionId: 'maths',
            label: 'Algebra',
            setSlug: 'topic-maths--algebra',
            questionCount: 2,
          },
        ] as never,
        totalQuestions: 2,
      },
    }),
  );
};

test('the exam page lists full papers first and folds topics away', () => {
  const html = examPage(papers);
  const at = (slug: string) => {
    const index = html.indexOf(`/mock-tests/ssc-cgl/${slug}"`);
    assert.notEqual(index, -1, `${slug} is linked`);
    return index;
  };
  const listed = ['new', 'mid', 'undated', 'old', 'tiny'].map(at);
  assert.deepEqual(
    listed,
    [...listed].sort((a, b) => a - b),
  );
  assert.match(html, /Shorter practice sets/);
  assert.match(
    html,
    /<details[^>]*><summary[^>]*>1 topic<\/summary>.*topic-maths--algebra/,
  );
});

test('only full papers support the timed marking claim', () => {
  const untimed = { ...paper('full', 140, 2025, null), isTimed: false };
  const html = examPage([untimed, paper('tiny', 7, 2024, null)]);
  assert.doesNotMatch(html, /Full timed papers/);
  assert.match(html, /Take your time with full papers/);
});

async function mistakesPage(t: test.TestContext, count: number | null) {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const { pathname } = new URL(url);
    if (pathname.endsWith('/mistakes/count')) return Response.json({ count });
    if (pathname === '/api/mock-tests/attempts')
      return Response.json({ attempts: [{ id: 'a1' }] });
    if (pathname.endsWith('/attempt')) return Response.json({});
    return Response.json({ exam });
  });
  return renderToStaticMarkup(
    await MistakesPage({
      params: Promise.resolve({ examKey: 'ssc-cgl' }),
      searchParams: Promise.resolve({}),
    }),
  );
}
const resume =
  /<a[^>]*button-primary[^>]*href="\/mock-tests\/ssc-cgl\/mistakes\?attemptId=a1"[^>]*>Resume</;

test('the mistakes page resumes an unfinished retry', async (t) => {
  const html = await mistakesPage(t, 3);
  assert.match(html, resume);
  assert.match(html, /button-secondary[^>]*>Start</);
});

test('an unfinished retry is offered even with no mistakes left', async (t) => {
  const html = await mistakesPage(t, 0);
  assert.match(html, resume);
  assert.doesNotMatch(html, /<form/);
});

test('an unfinished retry is offered when the count is unavailable', async (t) => {
  const html = await mistakesPage(t, null);
  assert.match(html, resume);
  assert.match(html, /count is temporarily unavailable/);
  assert.doesNotMatch(html, /<form/);
});
