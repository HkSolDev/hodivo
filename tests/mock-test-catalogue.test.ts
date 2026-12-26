import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import MockTestsCataloguePage from '../app/mock-tests/page';
import type { MockTestExamCatalogueItem } from '../src/lib/mock-tests';

test('the public catalogue describes timing without inferring key provenance', async (t) => {
  const timedPaper: MockTestExamCatalogueItem = {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    examFullName: 'Combined Graduate Level',
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper I',
    latestCycleYear: 2024,
    questionCount: 10,
    setCount: 1,
    verificationStatus: 'pending',
    isTimed: true,
  };
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      exams: [
        timedPaper,
        {
          ...timedPaper,
          examKey: 'ssc-gd',
          examName: 'SSC GD',
          isTimed: false,
        },
      ],
    }),
  );

  const html = renderToStaticMarkup(await MockTestsCataloguePage());
  assert.match(html, />Timed papers<\/span>/);
  assert.match(html, />Untimed practice<\/span>/);
  assert.doesNotMatch(html, /Official keys|Derived answers/i);
  assert.match(html, /href="\/mock-tests\/ssc-cgl"/);
  assert.match(html, /href="\/mock-tests\/ssc-gd"/);
});
