import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tsImport } from 'tsx/esm/api';
import type { PublicJobItem } from '../components/jobs/job-card';

const { JobCard }: typeof import('../components/jobs/job-card') =
  await tsImport('../components/jobs/job-card.tsx', {
    parentURL: import.meta.url,
    tsconfig: 'tsconfig.next.json',
  });

const job: PublicJobItem = {
  id: 'example-job',
  postName: 'Technical Assistant',
  vacancies: 0,
  applicationLastDate: '2026-11-30',
  educationRequired: 'Diploma in Electronics',
  source: { name: 'Example aggregator' },
};

test('homepage job preview shows the role, vacancies, visitors and last date', () => {
  const html = renderToStaticMarkup(
    createElement(JobCard, {
      preview: true,
      job: {
        ...job,
        slug: 'technical-assistant',
        postName: 'Technical Assistant (Electronics) [Advt. No. 71/12-2026]',
        organization: 'Example department',
        locations: ['Example city'],
        payLevel: 'Level 8',
        visitorCount: 12,
      },
    }),
  );
  assert.match(
    html,
    /href="\/jobs\/technical-assistant"[^>]*>Technical Assistant \(Electronics\)<\/a>/,
  );
  assert.doesNotMatch(html, /data-job-org|Example department/);
  assert.match(html, /0 vacancies/);
  assert.match(html, /12 visitors/);
  assert.match(html, /Last date.*30 Nov 2026/);
  assert.doesNotMatch(
    html,
    /71\/12-2026|Example city|Level 8|Diploma|Save|View details/,
  );
});

test('listing cards remove only a recognizable advertisement reference', () => {
  const render = (postName: string) =>
    renderToStaticMarkup(
      createElement(JobCard, {
        listing: true,
        job: { ...job, postName, organization: 'Example Agency' },
      }),
    );

  const html = render(
    'Example Agency — Operator (Code B2) (Advt. PBTI/2026/PS/02)',
  );
  assert.match(html, /Example Agency — Operator \(Code B2\)<\/a>/);
  assert.doesNotMatch(html, /data-job-org|PBTI/);
  assert.match(
    render('Operator [Advt. RC/1434/2026 - (ES2)]'),
    /Operator \(ES2\)<\/a>/,
  );
  assert.doesNotMatch(
    render('Operator [Advt. RC/1434/2026 - (ES2)]'),
    /RC\/1434/,
  );
  assert.match(render('Operator [No. 06/2026]'), /Operator \[No. 06\/2026\]/);
  assert.match(
    render('Operator (Advt. 06/2026, post code B2)'),
    /post code B2/,
  );
  assert.match(render('Operator [Advt. 06/2026)'), /Advt. 06\/2026/);
  assert.match(
    render(
      'Consultant — TSA-Hybrid Cell, ICMR [Advt. D-11016/IFD Extramural/2026-27 (E-300443)]',
    ),
    />Consultant — TSA-Hybrid Cell, ICMR<\/a>/,
  );
  assert.match(
    render(
      'Assistant Professor — 48 Posts [Advt. No. 09/2026, Extended Window]',
    ),
    />Assistant Professor — 48 Posts<\/a>/,
  );
  assert.match(
    render('Act Apprentice [Advt. No. RRC/ER/Act Apprentices/2026-27]'),
    />Act Apprentice<\/a>/,
  );
  assert.match(
    render('Graduate Apprentice [F(Re-Advertisement-Apprentice/1)IoT/KU/26]'),
    />Graduate Apprentice<\/a>/,
  );
  assert.match(render('Operator (ES2)'), />Operator \(ES2\)<\/a>/);
  assert.match(
    render('Operator [10th/12th Pass]'),
    />Operator \[10th\/12th Pass\]<\/a>/,
  );
  assert.match(
    render('Operator [SC/ST/OBC]'),
    />Operator \[SC\/ST\/OBC\]<\/a>/,
  );
  assert.match(
    render('Operator [Advt. No. 02/2026 (ES2)]'),
    />Operator \(ES2\)<\/a>/,
  );
  assert.match(
    render('Operator [Advt. No. 02/2026 - ES2]'),
    />Operator \[Advt\. No\. 02\/2026 - ES2\]<\/a>/,
  );
  assert.match(
    render('Operator [Advt. No. 02/2026, Mechanical Trade]'),
    />Operator \[Advt\. No\. 02\/2026, Mechanical Trade\]<\/a>/,
  );
  assert.match(
    render('Operator [Advt. No. 02/2026, ES II]'),
    />Operator \[Advt\. No\. 02\/2026, ES II\]<\/a>/,
  );
  assert.match(
    render('Group C Posts [Advt. No. 02/2026 for the post of Clerk]'),
    />Group C Posts \[Advt\. No\. 02\/2026 for the post of Clerk\]<\/a>/,
  );
});

test('homepage job preview distinguishes a zero visitor count from an unknown count', () => {
  const render = (visitorCount: number | null) =>
    renderToStaticMarkup(
      createElement(JobCard, { preview: true, job: { ...job, visitorCount } }),
    );
  assert.match(render(0), /0 visitors/);
  assert.doesNotMatch(render(null), /data-job-visitors/);
});

test('public card shows recorded facts without presenting the scraper as employer', () => {
  const html = renderToStaticMarkup(createElement(JobCard, { job }));
  assert.match(html, /Technical Assistant/);
  assert.match(html, /30 Nov 2026/);
  assert.match(html, /Diploma in Electronics/);
  assert.match(html, /0 vacancies/);
  assert.doesNotMatch(html, /Example aggregator/);
  assert.match(html, /href="\/jobs\/example-job"/);
});

test('job location is labeled and omitted when missing', () => {
  const render = (locations?: string[]) =>
    renderToStaticMarkup(
      createElement(JobCard, { job: { ...job, locations } }),
    );
  assert.match(
    render(['Uttar Pradesh']),
    /Job location: <\/span>Uttar Pradesh/,
  );
  assert.doesNotMatch(render(), /Job location/);
});

test('unknown core facts are explicit without inventing optional facts or open status', () => {
  const html = renderToStaticMarkup(
    createElement(JobCard, {
      job: {
        ...job,
        applicationLastDate: null,
        vacancies: null,
        educationRequired: 'Not specified',
      },
    }),
  );
  assert.match(html, /data-job-org[^>]*>Not specified<\/p>/);
  assert.doesNotMatch(html, /Organization:|Appointment:/);
  assert.match(html, /Deadline not specified/);
  assert.doesNotMatch(html, /Last date|Qualification|vacancies|Open/);
  assert.match(html, /View details/);
});

test('pay level stays as recorded and untrusted title text stays escaped', () => {
  const html = renderToStaticMarkup(
    createElement(JobCard, {
      job: {
        ...job,
        postName: '<script>alert(1)</script>',
        applicationLastDate: 'invalid',
        payLevel: 'Level 8',
      },
    }),
  );
  assert.match(html, /Pay: Level 8/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|Last date|₹/);
});

test('inline bullet qualifications split into a scannable list with chips', () => {
  const html = renderToStaticMarkup(
    createElement(JobCard, {
      job: {
        ...job,
        educationRequired:
          '• Graduate in any discipline from a university recognized by Government of India (or equivalent recognized by Central Govt). • Must hold a valid Domicile Certificate of UT of Jammu & Kashmir. • Fresher-eligible (no prior experience required).',
      },
    }),
  );
  assert.match(html, /<ul[^>]*>/);
  assert.match(html, /Domicile req\./);
  assert.match(html, /Fresher OK/);
  assert.doesNotMatch(html, /Experience req\./);
  assert.match(html, /\+1 more in details/);
  assert.doesNotMatch(html, /•/);
});

test('visitor text follows vacancy and pay details and omits unavailable counts', () => {
  const render = (visitorCount: number | null, visitorMetric?: 'views') =>
    renderToStaticMarkup(
      createElement(JobCard, {
        job: { ...job, payLevel: 'Level 8', visitorCount, visitorMetric },
      }),
    );
  assert.match(
    render(1),
    /Pay: Level 8<\/p><p[^>]*data-job-visitors[^>]*>1 visitor/,
  );
  assert.match(render(6), /6 visitors/);
  assert.match(render(1, 'views'), /1 view</);
  assert.match(render(6, 'views'), /6 views</);
  assert.doesNotMatch(render(0), /data-job-visitors/);
  assert.doesNotMatch(render(null), /data-job-visitors/);
});

test('the closing-day label follows the India calendar date', (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-11-29T18:30:00Z'),
  });
  const render = (applicationLastDate: string) =>
    renderToStaticMarkup(
      createElement(JobCard, { job: { ...job, applicationLastDate } }),
    );
  assert.match(
    render('2026-11-30'),
    /data-deadline-urgency="critical"[^>]*>.*Last day to apply.*<time dateTime="2026-11-30">30 Nov 2026<\/time>/,
  );
  assert.match(
    render('2026-12-01'),
    /data-deadline-urgency="critical"[^>]*>.*1 day left.*<time dateTime="2026-12-01">1 Dec 2026<\/time>/,
  );
  assert.match(
    render('2026-12-05'),
    /data-deadline-urgency="soon"[^>]*>.*5 days left.*<time dateTime="2026-12-05">5 Dec 2026<\/time>/,
  );
  assert.doesNotMatch(render('2026-11-29'), /Last day to apply/);
  assert.match(render('2026-12-10'), /Last date 10 Dec 2026/);
  assert.doesNotMatch(
    render('2026-12-10'),
    /data-deadline-urgency="(?:critical|soon)"/,
  );
});

test('home listing shows short recorded education and hides qualification prose', () => {
  const html = renderToStaticMarkup(
    createElement(JobCard, {
      homeListing: true,
      job: { ...job, minEducationLevel: 'DIPLOMA', visitorCount: 14 },
      actions: 'Bookmark',
    }),
  );
  assert.match(html, />Diploma</);
  assert.match(html, />View</);
  assert.match(html, /Bookmark/);
  assert.match(html, /data-job-vacancies.*data-job-visitors[^>]*>14 visitors/);
  assert.doesNotMatch(html, /Diploma in Electronics/);
});

test('home listing does not infer education or repeat appointment when location is known', () => {
  const html = renderToStaticMarkup(
    createElement(JobCard, {
      homeListing: true,
      job: {
        ...job,
        locations: ['All India'],
        appointmentType: 'Direct recruitment',
      },
      actions: 'Bookmark',
    }),
  );
  assert.match(html, /All India/);
  assert.doesNotMatch(html, /Diploma|Direct recruitment|data-job-visitors/);
});

test('job rows show only a reviewed decorative department logo', () => {
  for (const preview of [true, false]) {
    const render = (departmentLogoPath?: string | null) =>
      renderToStaticMarkup(
        createElement(JobCard, {
          preview,
          job: { ...job, departmentLogoPath },
        }),
      );

    assert.match(
      render('/job-logos/example.png'),
      /<img[^>]*src="\/job-logos\/example.png"[^>]*alt=""/,
    );
    assert.doesNotMatch(render(null), /<img/);
    assert.match(
      render('https://example.com/logo.png'),
      /<img[^>]*src="https:\/\/example\.com\/logo\.png"/,
    );
    assert.match(
      render('https://example.com/logo.png'),
      /referrerPolicy="no-referrer"/i,
    );
    assert.match(render('https://example.com/logo.png'), /loading="lazy"/);
    assert.match(render('https://example.com/logo.png'), /decoding="async"/);
    assert.doesNotMatch(render('http://example.com/logo.png'), /<img/);
    assert.doesNotMatch(render('https://127.0.0.1/logo.png'), /<img/);
    assert.doesNotMatch(render('https://0x7f.1/logo.png'), /<img/);
    assert.doesNotMatch(render('https://[::1]/logo.png'), /<img/);
    assert.doesNotMatch(render('https://[::ffff:1.2.3.4]/logo.png'), /<img/);
    assert.doesNotMatch(render('https://localhost./logo.png'), /<img/);
    assert.doesNotMatch(render('https://service.local/logo.png'), /<img/);
    assert.doesNotMatch(render('https://service.local./logo.png'), /<img/);
    assert.doesNotMatch(
      render('https://user:pass@example.com/logo.png'),
      /<img/,
    );
  }
});
