import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildAdmitCardEmail,
  buildJobPublishedEmail,
  buildNewJobsRoundupEmail,
  renderHodivoNotificationEmail,
} from '../src/lib/notification-email-template.js';

test('buildJobPublishedEmail renders HTML + text with IST deadline and canonical job link', () => {
  const rendered = buildJobPublishedEmail({
    id: 'post-1',
    slug: 'rajasthan-junior-engineer-2026',
    postName: 'Rajasthan Junior Engineer 2026',
    organization: 'RSSB',
    applicationLastDate: new Date('2026-12-20T18:29:00.000Z'), // 20 Dec 2026 23:59 IST
    isPreview: true,
  });

  assert.equal(rendered.subject, 'New job: Rajasthan Junior Engineer 2026');
  assert.match(rendered.previewText, /20 Dec 2026 \(IST\)/);
  assert.match(rendered.html, /Hodivo<span[^>]*>\.<\/span>/);
  assert.match(rendered.html, /View job details/);
  assert.match(
    rendered.html,
    /https:\/\/hodivo\.app\/jobs\/rajasthan-junior-engineer-2026/,
  );
  assert.match(rendered.html, /Recruiting body: RSSB/);
  assert.match(rendered.html, /20 Dec 2026 \(IST\)/);
  assert.match(
    rendered.text,
    /View job details: https:\/\/hodivo\.app\/jobs\/rajasthan-junior-engineer-2026/,
  );
  assert.match(rendered.html, /Preview sent to your Hodivo pilot inbox\./);
  assert.match(rendered.text, /Preview sent to your Hodivo pilot inbox\./);
  assert.doesNotMatch(rendered.html, /Unsubscribe/);
});

test('buildJobPublishedEmail prefers reviewed application_last_date over stored deadline and omits invalid dates', () => {
  const withReviewed = buildJobPublishedEmail({
    id: 'post-rev',
    slug: 'rev-job',
    postName: 'Reviewed Deadline Job',
    organization: 'SSC',
    applicationLastDate: new Date('2026-12-10T18:29:00.000Z'),
    reviewedDetails: { application_last_date: '2026-12-28' },
  });
  assert.match(withReviewed.html, /28 Dec 2026 \(IST\)/);
  assert.doesNotMatch(withReviewed.html, /10 Dec 2026/);

  const invalidBoth = buildJobPublishedEmail({
    id: 'post-inv',
    slug: 'inv-job',
    postName: 'Unverified Date Job',
    organization: 'SSC',
    applicationLastDate: 'not-a-date',
    reviewedDetails: { application_last_date: 'also-invalid' },
  });
  assert.doesNotMatch(invalidBoth.html, /Application deadline/);
  assert.doesNotMatch(invalidBoth.html, /Invalid Date/);
});

test('buildJobPublishedEmail uses verified structured detail when available and omits summary when unavailable', () => {
  const withDetail = buildJobPublishedEmail({
    id: 'biada-1',
    slug: 'biada-gm-dgm-2026',
    postName: 'BIADA GM and DGM Recruitment 2026',
    organization: 'Bihar Industrial Area Development Authority',
    vacancies: 14,
    payLevel: 'Monthly honorarium Rs. 1,04,173–1,43,444',
    applicationLastDate: new Date('2027-01-13T00:00:00.000Z'),
    isPreview: true,
  });
  assert.match(withDetail.html, /font-weight: 700[^>]*>14 vacancies</);
  assert.match(withDetail.html, /Monthly honorarium Rs\. 1,04,173–1,43,444\./);
  assert.match(withDetail.text, /14 vacancies/);
  assert.match(withDetail.text, /Monthly honorarium Rs\. 1,04,173–1,43,444\./);
  assert.doesNotMatch(withDetail.html, /Review eligibility criteria/);

  const withoutDetail = buildJobPublishedEmail({
    id: 'no-detail-1',
    slug: 'no-detail-slug',
    postName: 'State Officer Recruitment 2026',
    organization: 'State Commission',
    vacancies: null,
    payLevel: null,
    educationRequired: 'Line 1\nLine 2',
    applicationLastDate: new Date('2027-01-20T00:00:00.000Z'),
  });
  assert.doesNotMatch(withoutDetail.html, /<p /);
  assert.match(withoutDetail.html, /Recruiting body: State Commission/);
  assert.match(withoutDetail.html, /20 Jan 2027 \(IST\)/);
});

test('buildJobPublishedEmail omits missing organization and deadline cleanly', () => {
  const rendered = buildJobPublishedEmail({
    id: 'post-missing',
    slug: null,
    postName: 'District Clerk 2026',
    organization: null,
    sourceName: null,
    applicationLastDate: null,
  });

  assert.equal(rendered.subject, 'New job: District Clerk 2026');
  assert.doesNotMatch(rendered.html, /Recruiting body/);
  assert.doesNotMatch(rendered.html, /Application deadline/);
  assert.doesNotMatch(rendered.html, /null|undefined/);
  assert.match(rendered.html, /https:\/\/hodivo\.app\/jobs\/post-missing/);
});

test('buildAdmitCardEmail differentiates interview call letter vs admit card', () => {
  const callLetter = buildAdmitCardEmail({
    slug: 'ibps-crp-spl-xvi-2026-interview-call-letter',
    title:
      'IBPS Specialist Officers (CRP SPL-XVI) Interview Call Letter 2026 Released',
    summary: null,
    examTitle: 'IBPS SO',
    recipientTracksRecruitment: true,
  });
  assert.equal(callLetter.subject, 'IBPS SO: Interview call letter released');
  assert.match(callLetter.html, /Interview call letter/);
  assert.match(
    callLetter.html,
    /Your IBPS SO interview call letter is available/,
  );
  assert.match(callLetter.html, /View call letter update/);
  assert.match(
    callLetter.html,
    /https:\/\/hodivo\.app\/exam-updates\/ibps-crp-spl-xvi-2026-interview-call-letter/,
  );

  const admitCard = buildAdmitCardEmail({
    slug: 'ssc-cgl-2026-admit',
    title: 'SSC CGL Tier 1 Admit Card 2026',
    summary: 'Download your Tier 1 admit card.',
    examTitle: 'SSC CGL',
    recipientTracksRecruitment: false,
  });
  assert.equal(admitCard.subject, 'SSC CGL: Admit card released');
  assert.match(admitCard.html, /View admit card update/);
});

test('buildNewJobsRoundupEmail excludes closed jobs, caps at 5 rows, and omits Unsubscribe without real URL', () => {
  const now = new Date('2026-12-15T00:00:00.000Z');
  const jobs = [
    {
      id: 'closed-1',
      slug: 'closed-job',
      postName: 'Closed Job',
      organization: 'SSC',
      applicationLastDate: new Date('2026-12-01T00:00:00.000Z'),
    },
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `j-${i + 1}`,
      slug: `job-${i + 1}`,
      postName: `Job ${i + 1}`,
      organization: 'SSC',
      applicationLastDate: null,
    })),
  ];

  const noUnsub = buildNewJobsRoundupEmail({ jobs, now });
  assert.equal(noUnsub.subject, '5 new government jobs on Hodivo');
  assert.match(noUnsub.html, /See all new jobs/);
  assert.doesNotMatch(noUnsub.html, /Closed Job/);
  assert.doesNotMatch(noUnsub.html, /Job 6/);
  assert.doesNotMatch(noUnsub.html, /Unsubscribe/);

  const withUnsub = buildNewJobsRoundupEmail({
    jobs,
    now,
    unsubscribeUrl: 'https://hodivo.app/unsubscribe?token=abc',
  });
  assert.match(withUnsub.html, /Unsubscribe/);
  assert.match(
    withUnsub.text,
    /Unsubscribe: https:\/\/hodivo\.app\/unsubscribe\?token=abc/,
  );
});

test('renderHodivoNotificationEmail escapes imported HTML and rejects unsafe URLs', () => {
  const escaped = buildJobPublishedEmail({
    id: 'xss-1',
    slug: 'xss-slug',
    postName: '<script>alert("xss")</script>',
    organization: 'Board & Co "Test"',
    applicationLastDate: null,
  });

  assert.doesNotMatch(escaped.html, /<script>/);
  assert.match(
    escaped.html,
    /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/,
  );
  assert.match(escaped.html, /Board &amp; Co &quot;Test&quot;/);

  assert.throws(() =>
    renderHodivoNotificationEmail({
      subject: 'Test',
      previewText: 'Test',
      label: 'New job',
      headline: 'Test',
      summary: 'Test',
      buttonLabel: 'View job',
      buttonUrl: 'javascript:alert(1)',
      footerReason: 'Test',
    }),
  );
});
