import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QualificationPoints } from '../components/jobs/qualification-points.tsx';
import {
  JobDetailContent,
  type JobDetailData,
} from '../components/jobs/job-detail-content.tsx';

const completeJob: JobDetailData = {
  id: 'review-technical-assistant',
  postName: 'Technical Assistant — Physics and Electronics',
  organization: 'Example Public Research Institute',
  applicationLastDate: '2026-11-30',
  educationRequired:
    'BSc in Physics with 60% marks OR Diploma in Electronics with 50% marks and 3 years of relevant experience.',
  vacancies: 120,
  payLevel: 'Level 4',
  postGroup: 'Group C',
  minAge: 18,
  maxAge: 30,
  ageAsOnDate: '2026-11-01',
  categoryRelaxationApplies: true,
  designReview: true,
  categoryRelaxationRules: { SC: 5, OBC: 3 },
  eligibilityRules: {
    gender_requirement: 'Applicants of all genders can apply.',
    category_requirement: ['General / UR', 'SC'],
    education_options: [
      {
        minimum_level: 'BACHELOR',
        minimum_marks_percent: 60,
        qualification: 'BSc in Physics',
        conditions: 'Degree from a recognized university.',
      },
      {
        minimum_level: 'DIPLOMA',
        minimum_marks_percent: 50,
        qualification: 'Diploma in Electronics',
        conditions: 'Three years of relevant experience required.',
      },
    ],
    age_rules: [
      {
        category: 'SC',
        min_age: 18,
        max_age: 35,
        relaxation_years: 5,
      },
    ],
  },
  source: {
    fetchedAt: '14 Oct 2026, 2:00 PM',
  },
};

const jobWithReviewedDetails: JobDetailData = {
  id: 'senior-assistant-du',
  postName: 'Senior Assistant (Administration)',
  organization: 'University of Delhi',
  applicationLastDate: '2026-12-15',
  vacancies: 25,
  payLevel: 'Pay Matrix Level 6 plus admissible allowances',
  minAge: 18,
  maxAge: 30,
  reviewedDetails: {
    post_name: 'Senior Assistant (Administration)',
    recruiting_body: 'University of Delhi Recruitment Board',
    advertisement_number: 'Estab.IV/01/2026',
    vacancies: 25,
    employment_type: 'Direct Recruitment (Regular)',
    locations: ['New Delhi', 'Delhi NCR'],
    official_posted_date: '2026-11-10',
    application_start_date: '2026-11-15',
    application_last_date: '2026-12-15',
    fee_payment_last_date: '2026-12-16',
    exam_dates: ['Tier 1 CBT: February 2027'],
    nationality_requirement: 'Citizen of India',
    pay: {
      minimum_amount: 35400,
      maximum_amount: 112400,
      currency: 'INR',
      period: 'per month',
      conditions: 'Pay Matrix Level 6 plus admissible allowances',
    },
    experience_rules: [
      {
        minimum_years: 2,
        conditions:
          'Experience in administration or accounts in university or PSU',
      },
    ],
    fee_rules: [
      {
        categories: ['UR', 'OBC', 'EWS'],
        amount: 500,
        currency: 'INR',
        conditions: 'Online payment gateway',
      },
      {
        categories: ['SC', 'ST', 'PwBD', 'Female'],
        amount: 0,
        currency: 'INR',
        conditions: 'Exempted from application fee',
      },
    ],
    selection_process: [
      'Written Examination (Objective & Descriptive)',
      'Skill Test on Computer',
      'Document Verification',
    ],
    application_steps: [
      'Access the online recruitment portal',
      'Fill required educational and personal details',
      'Upload photograph, signature, and category certificates',
      'Submit the form and retain the application receipt',
    ],
    documents_required: [
      'Class 10 Certificate for date of birth proof',
      'Degree marksheets and pass certificate',
      'Caste/Category certificate in official central format',
      'Relevant experience certificate from employer',
    ],
    language_requirements: ['Working knowledge of English and Hindi'],
    other_requirements: [
      'Typing speed of 35 wpm in English or 30 wpm in Hindi',
    ],
    apply_url: 'https://du.ac.in/apply-online',
    official_site_url: 'https://du.ac.in',
  },
  source: {
    url: 'https://du.ac.in/recruitment',
    notificationPdfUrl: 'https://du.ac.in/notices/advt-01-2026.pdf',
    applyUrl: 'https://du.ac.in/apply-online',
    fetchedAt: '24 Oct 2026, 10:00 AM',
  },
};

test('renders complete job details with linked requirements and application actions', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: completeJob }),
  );

  assert.match(markup, /Technical Assistant — Physics and Electronics/);
  assert.match(markup, /Example Public Research Institute/);
  assert.match(markup, /Minimum qualification/);
  assert.match(markup, /Diploma in Electronics/);
  assert.match(markup, /Age limit &amp; relaxations/);
  assert.match(markup, /Applicant requirements/);
  assert.match(markup, /Vacancies and pay/);
  assert.match(markup, /Preview recruitment notice/);
  assert.match(markup, /Save job/);
  assert.match(markup, /Bachelor’s degree/);
  assert.match(markup, /Preview only/);
  assert.match(markup, /Collection date is not a verification date/);
  assert.doesNotMatch(markup, /example\.invalid/);
});

test('renders published reviewedDetails fields including pay, experience, fees, steps, and documents', (t) => {
  // Freeze the clock before the fixture's 15 Dec 2026 deadline so the open-application UI renders.
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-12-09T06:00:00Z'),
  });
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: jobWithReviewedDetails }),
  );

  const overview = markup.match(
    /<section id="qualification"[\s\S]*?<\/section>/,
  )?.[0];
  assert.ok(overview);
  assert.match(overview, />Overview<\/span>/);
  assert.match(overview, /href="#eligibility">Full eligibility<\/a>/);
  assert.match(overview, /Minimum qualification/);
  assert.match(
    overview,
    /Pay scale<\/dt><dd>₹35,400 – ₹1,12,400 \(per month\)<\/dd>/,
  );
  assert.match(overview, /Appointment type/);
  assert.doesNotMatch(overview, /Hide details/);

  const quickFacts = markup.match(
    /<aside[^>]+aria-labelledby="job-at-a-glance-heading"[\s\S]*?<\/aside>/,
  )?.[0];
  assert.ok(quickFacts);
  assert.match(
    quickFacts,
    /Recruiting body<\/dt><dd>University of Delhi Recruitment Board<\/dd>/,
  );
  assert.match(quickFacts, /Location<\/dt><dd>New Delhi, Delhi NCR/);
  assert.match(
    quickFacts,
    /Application fee<\/dt><dd>₹500 or ₹0 · <a href="#fees">See categories<\/a>/,
  );
  assert.doesNotMatch(quickFacts, /Scorecard|See notice/);

  // Header & identity
  assert.match(markup, /Senior Assistant \(Administration\)/);
  assert.match(markup, /University of Delhi/);
  assert.match(markup, /Advt\. No\. Estab\.IV\/01\/2026/);
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  assert.match(
    summary,
    /Total vacancies[\s\S]*?25 posts[\s\S]*?Age limit[\s\S]*?Application fee/,
  );
  assert.doesNotMatch(summary, /Application deadline/);
  assert.match(markup, /Published 10 Nov 2026/);

  // Pay and employment
  assert.match(markup, /₹35,400 – ₹1,12,400 \(per month\)/);
  assert.match(markup, /Pay Matrix Level 6 plus admissible allowances/);
  assert.match(markup, /Direct Recruitment \(Regular\)/);
  assert.match(markup, /New Delhi, Delhi NCR/);

  // Experience
  assert.match(markup, /Work experience/);
  assert.match(markup, /2 years/);
  assert.match(
    markup,
    /Experience in administration or accounts in university or PSU/,
  );

  const datesAndFees = markup.match(
    /<section id="dates-fees"[\s\S]*?<\/section>/,
  )?.[0];
  assert.ok(datesAndFees);
  assert.match(datesAndFees, /Dates &amp; fees/);
  assert.match(datesAndFees, /id="important-dates"/);
  assert.match(datesAndFees, /Application deadline<\/dt><dd>15 Dec 2026/);
  assert.match(datesAndFees, /id="fees"/);
  assert.doesNotMatch(datesAndFees, /Other requirements/);

  // Application fees & zero fee preservation
  assert.match(markup, /Fee &amp; exemption rules/);
  assert.match(markup, /₹500/);
  assert.match(markup, /Free \/ Nil \(₹0\)/);
  assert.match(markup, /SC, ST, PwBD, Female/);
  assert.match(markup, /Fee payment deadline: 16 Dec 2026/);

  // Selection process & application steps
  assert.doesNotMatch(markup, /href="#selection"/);
  assert.match(markup, /<h2>Eligibility &amp; documents<\/h2>/);
  assert.match(
    markup,
    /href="#prepare-tools"[^>]*>[^]*?Form &amp; typing tools<\/a>/,
  );
  assert.match(
    markup,
    /<section id="eligibility"[\s\S]*?<details id="selection"[^>]*>[\s\S]*?Selection process[\s\S]*?<ol/,
  );
  assert.doesNotMatch(markup, /<section id="selection"/);
  assert.match(markup, /Written Examination \(Objective &amp; Descriptive\)/);
  assert.match(markup, /Skill Test on Computer/);
  assert.match(markup, /How to apply/);
  assert.match(markup, /Access the online recruitment portal/);
  assert.match(markup, /Submit the form and retain the application receipt/);

  assert.match(markup, /<section id="eligibility"[^>]*>/);
  for (const id of ['age', 'vacancies-pay', 'documents', 'how-to-apply']) {
    const accordion = markup.match(
      new RegExp(`<details id="${id}"[^>]*>`),
    )?.[0];
    assert.ok(accordion, `Expected an accordion for ${id}`);
    assert.doesNotMatch(accordion, / open=/);
  }

  // Required documents
  assert.match(markup, /Required documents/);
  assert.match(markup, /Class 10 Certificate for date of birth proof/);
  assert.match(markup, /Relevant experience certificate from employer/);

  // Important dates and other notes
  assert.match(markup, /Key dates/);
  assert.match(markup, /Official notice posted/);
  assert.match(markup, /10 Nov 2026/);
  assert.match(markup, /Application opens/);
  assert.match(markup, /15 Nov 2026/);
  assert.match(markup, /Tier 1 CBT: February 2027/);
  assert.match(markup, /Working knowledge of English and Hindi/);
  assert.match(markup, /Typing speed of 35 wpm in English or 30 wpm in Hindi/);

  // Nationality
  assert.match(markup, /Citizen of India/);

  // Official application action
  assert.match(markup, /Apply on official site/);
  assert.match(markup, /Official notification \(PDF\)/);
  assert.match(
    markup,
    /class="heroApplicationLinks"[^>]*>[\s\S]*?Apply on official site[\s\S]*?Official notification \(PDF\)<\/a><\/div>[\s\S]*?<\/header>/,
  );
  assert.match(
    markup,
    /class="applyPanel"[^>]*>[\s\S]*?Apply on official site[\s\S]*?Official notification \(PDF\)[\s\S]*?data-community-placement="job-detail"[\s\S]*?<\/aside>/,
  );
});

test('shows time remaining for an open job with a stored deadline', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        id: 'future-job',
        postName: 'Future job',
        organization: 'Example board',
        applicationLastDate: '2099-12-31',
      },
    }),
  );

  assert.match(markup, /\d+ days left/);
  assert.match(markup, /Last date 31 Dec 2099/);
  assert.match(markup, /Active notice/);
  assert.match(
    markup,
    /role="progressbar"[^>]*aria-label="Application time remaining"/,
  );
  // No source closing time is stored, so no clock time may be invented.
  assert.doesNotMatch(markup, /\bIST\b|Closes at/);
});

test('renders application icons and a remaining-time bar when the application window is known', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        id: 'future-job',
        postName: 'Future job',
        applicationLastDate: '2099-12-31',
        reviewedDetails: { application_start_date: '2000-01-01' },
        source: {
          applyUrl: 'https://example.invalid/apply',
          notificationPdfUrl: 'https://example.invalid/notice.pdf',
        },
      },
    }),
  );
  assert.match(
    markup,
    /role="progressbar"[^>]*aria-label="Application time remaining"/,
  );
  for (const icon of ['external', 'document', 'share', 'save']) {
    assert.match(markup, new RegExp(`<svg[^>]*data-action-icon="${icon}"`));
  }
});

test('offers compact hero labels and fee amounts while retaining the full fee rules', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          fee_rules: [
            {
              amount: 708,
              currency: 'INR',
              categories: ['UR', 'EWS', 'OBC (NCL)'],
            },
            {
              amount: 0,
              currency: 'INR',
              categories: ['SC', 'ST', 'PwBD', 'Female', 'Ex-SM'],
            },
          ],
        },
      },
    }),
  );
  assert.match(markup, /class="compactTileText">Vacancies</);
  assert.match(markup, /class="compactTileText">₹708<\/span>/);
  assert.match(markup, /class="compactTileText">₹0<\/span>/);
  assert.match(
    markup,
    /class="tileCategory"> · (?:<!-- -->)?SC, ST, PwBD, Female, Ex-SM</,
  );
  for (const icon of ['calendar', 'fee', 'vacancies']) {
    assert.match(markup, new RegExp(`data-action-icon="${icon}"`));
  }
});

test('renders primary view notice action when apply URL is missing', () => {
  const jobWithoutApplyUrl: JobDetailData = {
    id: 'notice-only',
    postName: 'Junior Engineer (Civil)',
    organization: 'State Public Works Department',
    source: {
      url: 'https://spwd.gov.in/notices/je-2026',
      notificationPdfUrl: 'https://spwd.gov.in/docs/je-recruitment.pdf',
      applyUrl: null,
    },
  };

  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: jobWithoutApplyUrl }),
  );

  assert.match(markup, /View recruitment notice/);
  assert.doesNotMatch(markup, /Apply on official site/);
  assert.match(markup, /https:\/\/spwd\.gov\.in\/docs\/je-recruitment\.pdf/);
});

test('preserves legitimate zero values for fees, experience, and vacancies', () => {
  const zeroJob: JobDetailData = {
    id: 'zero-job',
    postName: 'Graduate Apprentice',
    organization: 'National Engineering Corporation',
    vacancies: 0,
    reviewedDetails: {
      vacancies: 0,
      fee_rules: [
        {
          categories: ['All candidates'],
          amount: 0,
          currency: 'INR',
          conditions: 'No fee for apprenticeship',
        },
      ],
      experience_rules: [
        {
          minimum_years: 0,
          conditions: 'Fresh graduates eligible',
        },
      ],
    },
    source: {
      url: 'https://nec.example.org/jobs',
    },
  };

  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: zeroJob }),
  );

  // Total vacancies: 0 preserved
  assert.match(markup, /Total vacancies/);
  assert.match(markup, /<dd>0<\/dd>/);

  // Free application fee preserved
  assert.match(markup, /Free \/ Nil \(₹0\)/);

  // Zero experience preserved
  assert.match(markup, /No minimum experience required \(0 years\)/);
  assert.match(markup, /Fresh graduates eligible/);
});

test('does not render unsafe recruitment links or empty-field placeholders', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        id: 'incomplete',
        postName: 'Incomplete notice',
        source: { notificationPdfUrl: 'javascript:alert(1)' },
      },
    }),
  );

  assert.match(
    markup,
    /Qualification details unavailable here\. Verify in the recruitment notice\./,
  );
  assert.match(
    markup,
    /Age requirements unavailable here\. Verify in the recruitment notice\./,
  );
  assert.doesNotMatch(
    markup,
    /Applicant requirement details unavailable here\. Verify in the recruitment notice\./,
  );
  assert.match(
    markup,
    /Deadline unavailable\. Check the recruitment notice before applying\./,
  );
  assert.match(
    markup,
    /Recruiting organization unavailable here\. Verify in the recruitment notice\./,
  );
  assert.doesNotMatch(markup, /javascript:/);
  assert.doesNotMatch(markup, /Not specified/);
  assert.doesNotMatch(markup, /null/);
  assert.doesNotMatch(markup, /Selection process/);
  assert.doesNotMatch(markup, /How to apply/);
  assert.doesNotMatch(markup, /Required documents/);
  assert.doesNotMatch(markup, /Work experience/);
  assert.doesNotMatch(markup, /Fee &amp; exemption rules/);
});

test('combines the application and fee deadline only when both recorded dates match', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          fee_payment_last_date: '2026-12-15',
        },
      },
    }),
  );
  assert.match(markup, /Application &amp; fee deadline<\/dt><dd>15 Dec 2026/);
  assert.doesNotMatch(markup, /Fee payment deadline: 15 Dec 2026/);
});

test('uses the stored vacancy count and preserves condition-only requirements without inventing currency or fee scope', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        id: 'sparse-reviewed',
        postName: 'Illustrative Assistant',
        minAge: 18,
        reviewedDetails: {
          vacancy_breakdown: [
            { category: 'SC', region_or_organisation: 'North', count: 0 },
          ],
          pay: { minimum_amount: 100, currency: null },
          experience_rules: [
            {
              minimum_years: null,
              conditions: 'Experience assessed according to notice paragraph 4',
            },
          ],
          fee_rules: [
            {
              categories: [],
              amount: null,
              conditions: 'Exemption depends on certificate verification',
            },
          ],
        },
      },
    }),
  );
  assert.match(markup, /North/);
  assert.match(markup, /<strong>0<\/strong>/);
  assert.match(markup, /Experience assessed according to notice paragraph 4/);
  assert.match(markup, /Exemption depends on certificate verification/);
  assert.doesNotMatch(markup, /All applicants|₹100|years or above/);
  assert.match(markup, /Maximum age unavailable here/);
});

test('shows the base age independently of category limits and preserves unknown bounds', () => {
  for (const [minAge, maxAge, expected] of [
    [18, 30, '18–30 years'],
    [null, 35, 'Up to 35 years'],
    [18, null, 'At least 18 years'],
    [null, null, null],
  ] as const) {
    const job: JobDetailData = {
      ...completeJob,
      minAge,
      maxAge,
      reviewedDetails: null,
    };
    const before = JSON.stringify(job);
    const markup = renderToStaticMarkup(
      createElement(JobDetailContent, { job }),
    );
    if (expected) {
      assert.ok(markup.includes(`Base age: <strong>${expected}</strong>`));
    } else {
      assert.doesNotMatch(markup, /Base age:/);
    }
    assert.doesNotMatch(markup, /Base age: <strong>18–35 years/);
    assert.match(markup, /18–35 years/); // The separate SC rule is retained.
    assert.match(markup, /Age calculated as on/);
    assert.equal(JSON.stringify(job), before);
  }
});

test('public projection renders official notice links without discovery-portal redirects', async () => {
  const { publicJobPresentation } =
    await import('../src/lib/public-job-presentation.js');
  const job = publicJobPresentation({
    id: 'official-only-links',
    postName: 'JKSSB IES Junior Engineer | Sarkari Result',
    source: {
      url: 'https://sarkariresult.com/discovery/je',
      notificationPdfUrl: 'https://jkssb.nic.in/notices/je.pdf',
      officialSiteUrl: 'https://jkssb.nic.in/',
      applyUrl: 'https://freejobalert.com/apply',
    },
    reviewedDetails: { apply_url: 'https://mysarkarinaukri.com/apply' },
  });
  const markup = renderToStaticMarkup(createElement(JobDetailContent, { job }));
  assert.match(markup, /JKSSB IES Junior Engineer/);
  assert.match(markup, /href="https:\/\/jkssb\.nic\.in\/notices\/je\.pdf"/);
  assert.doesNotMatch(
    markup,
    /sarkariresult\.com|freejobalert\.com|mysarkarinaukri\.com/i,
  );
  assert.doesNotMatch(markup, /Apply on official site/);
});

test('renders click-to-play YouTube facade without iframe on initial SSR for single video', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          youtube_resources: [
            {
              title: 'SSC CGL Strategy Breakdown',
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              channel: 'StudyIQ',
              topics: ['Strategy'],
            },
          ],
        },
      },
    }),
  );
  assert.match(markup, /Exam preparation videos/);
  assert.match(markup, /SSC CGL Strategy Breakdown/);
  assert.match(markup, /StudyIQ/);
  assert.match(
    markup,
    /https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg/,
  );
  assert.match(markup, /aria-label="Play video: SSC CGL Strategy Breakdown"/);
  assert.match(markup, /Open on YouTube/);
  assert.doesNotMatch(markup, /<iframe/i);
  assert.doesNotMatch(markup, /Up next ·/);
  assert.doesNotMatch(markup, /Filter videos by topic/);
});

test('renders playlist selector and topic filters when multiple YouTube resources have 2+ topics', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          youtube_resources: [
            {
              title: 'Full Quant Revision',
              url: 'https://youtu.be/dQw4w9WgXcQ',
              channel: 'Maths Hub',
              topics: ['Maths'],
            },
            {
              title: 'Complete GS Playlist',
              url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
              channel: 'GS Academy',
              topics: ['General Studies'],
            },
          ],
        },
      },
    }),
  );
  assert.match(markup, /All topics/);
  assert.match(markup, /Maths/);
  assert.match(markup, /General Studies/);
  assert.match(markup, /aria-pressed="true"/);
  assert.match(markup, /aria-pressed="false"/);
  assert.match(markup, /Playlist/);
  assert.doesNotMatch(markup, /<iframe/i);
});

test('ignores invalid or non-YouTube URLs in youtube_resources', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          youtube_resources: [
            {
              title: 'Not YouTube',
              url: 'https://example.com/watch?v=dQw4w9WgXcQ',
            },
            {
              title: 'Insecure HTTP',
              url: 'http://youtube.com/watch?v=dQw4w9WgXcQ',
            },
            {
              title: 'XSS attempt',
              url: 'javascript:alert(1)',
            },
          ],
        },
      },
    }),
  );
  assert.doesNotMatch(markup, /Exam preparation videos/);
  assert.doesNotMatch(markup, /Not YouTube|Insecure HTTP|XSS attempt/);
});

test('caps long YouTube playlists to 4 visible cards with an expand toggle', () => {
  const videos = [1, 2, 3, 4, 5, 6].map((n) => ({
    title: `Preparation Session ${n}`,
    url: `https://www.youtube.com/watch?v=dQw4w9WgXc${n}`,
    channel: `Channel ${n}`,
    topics: ['Strategy'],
  }));
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: { youtube_resources: videos },
      },
    }),
  );
  assert.match(markup, /Preparation Session 1/);
  assert.match(markup, /Preparation Session 4/);
  assert.doesNotMatch(markup, /Preparation Session 5/);
  assert.doesNotMatch(markup, /Preparation Session 6/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /Show all 6 videos \(2 more\)/);
});

test('uses playlist count labels when all youtube_resources are playlists', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          youtube_resources: [
            {
              title: 'GK / GS Practice Playlist',
              url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
              channel: 'Adda247',
              topics: ['General Awareness'],
            },
            {
              title: 'English Language PYQs',
              url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdg',
              channel: 'Adda247',
              topics: ['English'],
            },
          ],
        },
      },
    }),
  );
  assert.match(markup, /2 playlists/);
  assert.match(markup, /Up next · 2 playlists/);
  assert.doesNotMatch(markup, /2 videos/);
});

test('renders age requirements in a native disclosure', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: completeJob }),
  );
  assert.match(markup, /Minimum qualification/);
  assert.match(
    markup,
    /<details id="age" class="detailAccordion"><summary>Age limit &amp; relaxations<\/summary>/,
  );
});

test('renders All details by default with links only for present sections', () => {
  const minimalMarkup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        id: 'minimal-job',
        postName: 'Junior Clerk',
      },
    }),
  );
  assert.match(
    minimalMarkup,
    /<\/header><nav[^>]+aria-label="Job detail views"[\s\S]+?<aside[^>]+aria-label="Application links"/,
  );
  assert.equal(
    minimalMarkup.match(/aria-label="Job detail views"/g)?.length,
    1,
  );
  assert.match(
    minimalMarkup,
    /href="#job-details" aria-current="true"[^>]*><svg[^>]*data-action-icon="info"[\s\S]*?<\/svg>All details<\/a>/,
  );
  assert.match(minimalMarkup, /id="job-details"/);
  assert.match(minimalMarkup, /href="#qualification"/);
  assert.match(minimalMarkup, /id="qualification"/);
  assert.match(minimalMarkup, /href="#eligibility"/);
  assert.match(minimalMarkup, /id="age"/);
  assert.doesNotMatch(minimalMarkup, /href="#links"/);
  assert.doesNotMatch(minimalMarkup, /id="links"/);
  assert.doesNotMatch(minimalMarkup, /href="#exam-prep"/);
  assert.doesNotMatch(minimalMarkup, /href="#syllabus"/);
  assert.doesNotMatch(minimalMarkup, /href="#videos"/);

  const richMarkup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          official_syllabus: [{ subject: 'Maths', topics: ['Algebra'] }],
          youtube_resources: [
            {
              title: 'Maths Revision',
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            },
          ],
          application_steps: ['Fill the online form'],
        },
      },
    }),
  );
  assert.match(
    richMarkup,
    /href="#exam-prep"[^>]*><svg[^>]*data-action-icon="book"[\s\S]*?<\/svg>Exam prep<\/a>/,
  );
  assert.match(
    richMarkup,
    /id="exam-prep"[^>]*>[\s\S]*id="syllabus"[\s\S]*id="videos"/,
  );
  for (const id of ['syllabus', 'videos']) {
    assert.match(
      richMarkup,
      new RegExp(`<details id="${id}" class="detailAccordion"><summary>`),
    );
  }
  assert.match(richMarkup, /id="syllabus"/);
  assert.match(
    richMarkup,
    /href="#videos"[^>]*><svg[^>]*data-action-icon="video"[\s\S]*?<\/svg>Prep videos<\/a>/,
  );
  assert.match(
    richMarkup,
    /<details id="videos"[^>]*><summary>Exam preparation videos/,
  );
  assert.equal(richMarkup.match(/id="videos"/g)?.length, 1);
  assert.match(richMarkup, /id="videos"/);
  assert.doesNotMatch(richMarkup, /href="#how-to-apply"/);
  assert.match(richMarkup, /id="how-to-apply"/);
});

test('omits unpublished dates while preserving announced exam schedules', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        officialPostedDate: null,
        reviewedDetails: {
          official_posted_date: 'Not announced',
          application_start_date: 'TBA',
          exam_dates: ['Not yet announced', 'March 2027 (tentative)'],
        },
      },
    }),
  );
  assert.doesNotMatch(
    markup,
    /Official notice posted|Application opens|Not yet announced/,
  );
  assert.match(
    markup,
    /Exam \/ interview dates<\/dt><dd>March 2027 \(tentative\)/,
  );
});

test('places mobile job actions and the countdown in the notice header', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        designReview: false,
        applicationLastDate: '2099-12-31',
      },
    }),
  );
  const header = markup.match(/<header[^>]*>[\s\S]*?<\/header>/)?.[0];
  assert.ok(header);
  assert.match(
    header,
    /aria-label="Job actions"[\s\S]*?data-action-icon="share"[\s\S]*?data-action-icon="save"/,
  );
  assert.match(header, /class="heroCountdown"/);
  assert.doesNotMatch(header, /<meter/);
});

test('renders comparable historical cutoffs in a table without losing source links', () => {
  const cutoffSource =
    'https://www.upsc.gov.in/uploads/2026/07/combined-defence-services-examination-i-2025-1.pdf';
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        reviewedDetails: {
          historical_cutoffs: [
            {
              examYear: 2025,
              stage: 'Written exam',
              isOfficial: true,
              sourceUrl: cutoffSource,
              cutoffs: { IMA: '120 / 300', INA: '104 / 300' },
            },
            {
              examYear: 2025,
              stage: 'Final result',
              isOfficial: true,
              sourceUrl: cutoffSource,
              cutoffs: { IMA: '243 / 600', INA: '230 / 600' },
            },
          ],
        },
      },
    }),
  );
  assert.match(
    markup,
    /id="historical-cutoffs"[\s\S]*<table[\s\S]*<caption[^>]*><span>Written exam<\/span><\/caption>/,
  );
  assert.match(markup, /<th scope="col"[^>]*>IMA<\/th>/);
  assert.match(markup, /<th scope="row"[^>]*>2025<\/th>/);
  assert.match(markup, /120 \/ 300/);
  assert.match(markup, /<caption[^>]*><span>Final result<\/span><\/caption>/);
  assert.ok(markup.includes(cutoffSource));
});

test('puts the distinct official exam page after tools and omits duplicate links', () => {
  const source = {
    url: 'https://upsc.gov.in/exams/cds',
    officialSiteUrl: 'https://upsc.gov.in/',
    applyUrl: 'https://upsconline.nic.in/',
    notificationPdfUrl: 'https://upsc.gov.in/notices/cds.pdf',
  };
  const render = (url: string) =>
    renderToStaticMarkup(
      createElement(JobDetailContent, {
        job: {
          ...completeJob,
          designReview: false,
          source: { ...source, url },
        },
      }),
    );

  const markup = render(source.url);
  assert.match(
    markup,
    /id="prepare-tools"[\s\S]*id="links"[\s\S]*>Official exam page/,
  );
  const links = markup.slice(markup.indexOf('id="links"'));
  assert.match(links, /href="https:\/\/upsc\.gov\.in\/exams\/cds"/);
  assert.doesNotMatch(links, /upsconline|cds\.pdf/);
  assert.doesNotMatch(render(source.notificationPdfUrl), /id="links"/);
  assert.doesNotMatch(render(source.officialSiteUrl), /id="links"/);
});

test('shows filled progressbar and urgency tiers (critical 0-1d, soon 2-7d) even without start date', (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: new Date('2026-12-09T06:00:00Z'),
  });
  const render = (applicationLastDate: string, startDate?: string) =>
    renderToStaticMarkup(
      createElement(JobDetailContent, {
        job: {
          ...completeJob,
          designReview: false,
          applicationLastDate,
          reviewedDetails: startDate
            ? { application_start_date: startDate }
            : undefined,
        },
      }),
    );

  // 0 days (Closes today) -> critical, 100% progressbar even without start date
  const todayHtml = render('2026-12-09');
  assert.match(todayHtml, /data-deadline-urgency="critical"/);
  assert.match(todayHtml, /role="progressbar"[^>]*aria-valuenow="100"/);

  // 1 day left -> critical
  const oneDayHtml = render('2026-12-10');
  assert.match(oneDayHtml, /data-deadline-urgency="critical"/);
  assert.match(oneDayHtml, /1 day left/);

  // 6 days left without start date -> soon (amber) with non-zero progressbar
  const sixDaysHtml = render('2026-12-15');
  assert.match(sixDaysHtml, /data-deadline-urgency="soon"/);
  assert.match(sixDaysHtml, /6 days left/);
  assert.match(sixDaysHtml, /role="progressbar"/);

  // 20 days left -> normal
  const normalHtml = render('2026-12-29', '2026-12-01');
  assert.match(normalHtml, /data-deadline-urgency="normal"/);
});

test('renders category-wise vacancies card for General, OBC, SC, ST only (excluding EWS) and preserves 0 counts', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancy_breakdown: [
            { category: 'General / UR', count: 12 },
            { category: 'OBC (NCL)', count: 6 },
            { category: 'SC', count: 4 },
            { category: 'ST', count: 0 },
            { category: 'EWS', count: 3 },
          ],
        },
      },
    }),
  );
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  assert.match(
    summary,
    /Total vacancies[\s\S]*?Category-wise[\s\S]*?Age limit[\s\S]*?Application fee/,
  );
  assert.match(summary, /General[\s\S]*?12/);
  assert.match(summary, /OBC[\s\S]*?6/);
  assert.match(summary, /SC[\s\S]*?4/);
  assert.match(summary, /ST[\s\S]*?0/);
  assert.doesNotMatch(summary, /EWS[\s\S]*?3/);
});

test('parses embedded category counts across sub-posts and ignores non-category titles', () => {
  const upPoliceMarkup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancy_breakdown: [
            {
              category:
                'Platoon Commander (PAC) - Male Only (UR: 607, EWS: 151, OBC: 408, SC: 317, ST: 30)',
              count: 1513,
            },
            {
              category:
                'Platoon Commander (SSF) - Male Only (UR: 18, EWS: 4, OBC: 10, SC: 8, ST: 0)',
              count: 40,
            },
          ],
        },
      },
    }),
  );
  const upSummary = upPoliceMarkup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(upSummary);
  assert.match(upSummary, /Category-wise/);
  const categoryGrid = upSummary.match(
    /<div class="categoryGrid">[\s\S]*?<\/dd>/,
  )?.[0];
  assert.ok(categoryGrid);
  assert.match(categoryGrid, /General[\s\S]*?625/);
  assert.match(categoryGrid, /OBC[\s\S]*?418/);
  assert.match(categoryGrid, /SC[\s\S]*?325/);
  assert.match(categoryGrid, /ST[\s\S]*?30/);
  assert.doesNotMatch(categoryGrid, /EWS/);
  assert.match(upSummary, /href="#vacancies-pay">Vacancies &amp; pay<\/a>/);
  assert.match(upSummary, /href="#vacancies-pay">See breakdown<\/a>/);
  assert.match(upSummary, /href="#age"/);
  assert.match(upSummary, /href="#fees"/);

  const nonCategoryMarkup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancy_breakdown: [
            {
              category: 'Project Intern (General) - Rs. 35,000/month',
              count: 2,
            },
          ],
        },
      },
    }),
  );
  const nonCatSummary = nonCategoryMarkup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(nonCatSummary);
  assert.doesNotMatch(nonCatSummary, /Category-wise/);

  const incompleteBhelMarkup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancy_breakdown: [
            {
              category:
                'Engineer Trainee - Mechanical (UR: 32, OBC: 24, EWS, SC, ST)',
              count: 80,
            },
          ],
        },
      },
    }),
  );
  const bhelSummary = incompleteBhelMarkup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(bhelSummary);
  assert.doesNotMatch(bhelSummary, /Category-wise/);
});

test('prefers canonical category_wise_vacancies over conflicting legacy breakdown and keeps partial list partial', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        vacancies: 100,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancies: 100,
          category_wise_vacancies: [
            { category: 'UR', count: 80 },
            { category: 'SC', count: 15 },
          ],
          vacancy_breakdown: [
            { category: 'UR', count: 50 },
            { category: 'OBC', count: 30 },
            { category: 'SC', count: 20 },
          ],
        } as JobDetailData['reviewedDetails'],
      },
    }),
  );
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  const categoryGrid = summary.match(
    /<div class="categoryGrid">[\s\S]*?<\/dd>/,
  )?.[0];
  assert.ok(categoryGrid);
  assert.match(categoryGrid, /General[\s\S]*?80/);
  assert.match(categoryGrid, /SC[\s\S]*?15/);
  assert.doesNotMatch(categoryGrid, /OBC/);
  assert.doesNotMatch(categoryGrid, /ST/);
  assert.doesNotMatch(categoryGrid, /20/);
});

test('displays canonical zero, hides null counts, and does not backfill missing categories from legacy breakdown', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        vacancies: 50,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancies: 50,
          category_wise_vacancies: [
            { category: 'UR', count: 50 },
            { category: 'OBC', count: null },
            { category: 'ST', count: 0 },
          ],
          vacancy_breakdown: [
            { category: 'UR', count: 20 },
            { category: 'OBC', count: 15 },
            { category: 'SC', count: 10 },
            { category: 'ST', count: 5 },
          ],
        } as JobDetailData['reviewedDetails'],
      },
    }),
  );
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  const categoryGrid = summary.match(
    /<div class="categoryGrid">[\s\S]*?<\/dd>/,
  )?.[0];
  assert.ok(categoryGrid);
  assert.match(categoryGrid, /General[\s\S]*?50/);
  assert.match(categoryGrid, /ST[\s\S]*?0/);
  assert.doesNotMatch(categoryGrid, /OBC/);
  assert.doesNotMatch(categoryGrid, /SC/);
});

test('renders job page without throwing when legacy vacancy_breakdown is an object', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancy_breakdown: {
            UR: 10,
            OBC: 5,
          } as unknown as NonNullable<
            JobDetailData['reviewedDetails']
          >['vacancy_breakdown'],
        },
      },
    }),
  );
  assert.match(markup, /Senior Assistant \(Administration\)/);
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  assert.doesNotMatch(summary, /Category-wise/);
});

test('excludes General Recruitment, ST-PwBD, horizontal reservations, and subtotals from category summary', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        vacancies: 100,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          vacancies: 100,
          vacancy_breakdown: [
            { category: 'UR', count: 40 },
            { category: 'OBC-NCL', count: 27 },
            { category: 'SC', count: 15 },
            { category: 'ST', count: 8 },
            { category: 'General Recruitment', count: 100 },
            { category: 'ST-PwBD', count: 2 },
            { category: 'PwBD', count: 4, reservation_type: 'horizontal' },
            { category: 'Total', count: 100, reservation_type: 'total' },
          ] as NonNullable<
            JobDetailData['reviewedDetails']
          >['vacancy_breakdown'],
        },
      },
    }),
  );
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  const categoryGrid = summary.match(
    /<div class="categoryGrid">[\s\S]*?<\/dd>/,
  )?.[0];
  assert.ok(categoryGrid);
  assert.match(categoryGrid, /General[\s\S]*?40/);
  assert.match(categoryGrid, /OBC[\s\S]*?27/);
  assert.match(categoryGrid, /SC[\s\S]*?15/);
  assert.match(categoryGrid, /ST[\s\S]*?8/);
  assert.doesNotMatch(categoryGrid, /140/);
  assert.doesNotMatch(categoryGrid, /10/);
  assert.match(markup, /Vacancy breakdown/);
});

test('hides category-wise card when no usable category counts exist', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...jobWithReviewedDetails,
        reviewedDetails: {
          ...jobWithReviewedDetails.reviewedDetails,
          category_wise_vacancies: [
            { category: 'UR', count: null },
            { category: 'EWS', count: 10 },
          ],
          vacancy_breakdown: [
            { category: 'General Recruitment', count: 50 },
            { category: 'PwBD', count: 3, reservation_type: 'horizontal' },
          ],
        } as JobDetailData['reviewedDetails'],
      },
    }),
  );
  const summary = markup.match(
    /<dl[^>]+aria-label="Job at a glance"[\s\S]*?<\/dl>/,
  )?.[0];
  assert.ok(summary);
  assert.doesNotMatch(summary, /Category-wise/);
});

test('combined recruitment previews three roles and keeps the full list in eligibility', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, {
      job: {
        ...completeJob,
        eligibilityRules: undefined,
        minEducationLevel: 'TENTH',
        educationRequired:
          'Multi-Tasking Staff (2 Posts — Level 1, Age 18–25): 10th pass. Lower Division Clerk (1 Post — Level 2): 12th pass plus typing. Technical Assistant II (1 Post — Level 6): B.Sc. in Science or a diploma. Administrative Officer (1 Post — Level 11): Bachelor’s degree plus 5 years of experience.',
      },
    }),
  );
  const preview =
    markup.match(/<section id="qualification"[\s\S]*?<\/section>/)?.[0] ?? '';
  const full =
    markup.match(/<section id="eligibility"[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.match(preview, /Qualification varies by role/);
  assert.match(preview, /<strong>Lower Division Clerk<\/strong>/);
  assert.doesNotMatch(preview, /Administrative Officer|Age 18|Minimum level/);
  assert.match(full, /Administrative Officer/);
  assert.match(full, /Bachelor’s degree plus 5 years of experience/);
  assert.match(full, /B\.Sc\. in Science or a diploma/);
});

test('keeps short qualifications visible and gives long prose a Read more button', () => {
  const short = '12th pass with English typing at 30 words per minute.';
  const long = `${short} ${'Applicants must submit the applicable certificate in the format specified by the recruiting authority. '.repeat(4)}`;
  function render(educationRequired: string) {
    return renderToStaticMarkup(
      createElement(JobDetailContent, {
        job: { ...completeJob, educationRequired, eligibilityRules: undefined },
      }),
    );
  }

  assert.match(
    render(short),
    /Minimum qualification[\s\S]*12th pass with English typing/,
  );
  const markup = render(long);
  const preview =
    markup.match(/<section id="qualification"[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.doesNotMatch(
    preview,
    /Read qualification requirements|Read the recruitment notice/,
  );
  assert.match(
    preview,
    /<button[^>]*aria-expanded="false"[^>]*>Read more<\/button>/,
  );
  assert.match(preview, /12th pass with English typing/);
  assert.doesNotMatch(preview, /recruiting authority. Applicants must submit/);
});

test('structured qualification routes open behind the overview Read more control', () => {
  const markup = renderToStaticMarkup(
    createElement(JobDetailContent, { job: completeJob }),
  );
  const preview =
    markup.match(/<section id="qualification"[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.match(preview, /<details class="qualificationDisclosure">/);
  assert.match(preview, /BSc in Physics…/);
  assert.match(preview, /<summary>[\s\S]*Read more[\s\S]*<\/summary>/);
  assert.match(
    preview,
    /<\/summary>[\s\S]*Degree from a recognized university[\s\S]*Three years of relevant experience/,
  );
});

test('qualification connectors stay with the following requirement', () => {
  const render = (points: string[]) =>
    renderToStaticMarkup(
      createElement(QualificationPoints, {
        points,
        singleClassName: 'single',
        listClassName: 'list',
      }),
    );
  assert.match(
    render(['plus', 'Computer knowledge']),
    /plus Computer knowledge/,
  );
  assert.match(render(['Degree or diploma', 'plus']), /plus/);
  assert.match(render(['plus', 'or']), /<li>plus<\/li><li>or<\/li>/);
  assert.match(render(['plus', 'plus']), /<li>plus<\/li><li>plus<\/li>/);
  assert.match(
    render([
      'Degree or diploma',
      'plus',
      'Experience',
      'plus',
      'Computer knowledge',
    ]),
    /Read more/,
  );
});
