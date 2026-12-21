import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExamUpdateSummary } from '../components/exam-updates/exam-updates-data';
import { withExamUpdateStudyResources } from '../components/jobs/home-study-resources';

test('result feed recommends only the confirmed next stage while admit cards use their own stage', (t) => {
  const previousFlag = process.env.AFFILIATE_ENABLED;
  process.env.AFFILIATE_ENABLED = 'true';
  t.after(() => {
    if (previousFlag === undefined) delete process.env.AFFILIATE_ENABLED;
    else process.env.AFFILIATE_ENABLED = previousFlag;
  });
  const result: ExamUpdateSummary = {
    id: 'fixture-result',
    slug: 'fixture-result',
    kind: 'RESULT',
    scope: 'RECRUITMENT_WIDE',
    stage: 'Prelims',
    nextStage: 'Mains',
    title: 'Office Assistant Prelims result',
    summary: 'Mains is the confirmed next stage.',
    officialNoticeUrl: 'https://example.test/result',
    officialPublishedAt: null,
    verifiedAt: null,
    status: 'PUBLISHED',
    publishedAt: null,
    recruitment: {
      identityKey: 'ibps-rrb-clerk',
      title: 'IBPS RRB Office Assistant',
      cycleLabel: '2026',
    },
  };

  const [mains, unknown, final, tierOne, admitCard] =
    withExamUpdateStudyResources([
      result,
      { ...result, nextStage: undefined },
      { ...result, stage: 'Final selection', nextStage: 'Prelims' },
      {
        ...result,
        nextStage: 'Tier I',
        recruitment: { ...result.recruitment, identityKey: 'ssc-cgl' },
      },
      { ...result, kind: 'ADMIT_CARD' },
    ]);

  assert.equal(mains.studyResource, undefined);
  assert.equal(unknown.studyResource, undefined);
  assert.equal(final.studyResource, undefined);
  assert.equal(tierOne.studyResource?.primary.id, 'ssc-cgl-tier1-examatlas');
  assert.equal(tierOne.studyResource?.contextualSearch, null);
  assert.equal(
    admitCard.studyResource?.primary.id,
    'ibps-rrb-clerk-examatlas-mock-free',
  );
});
