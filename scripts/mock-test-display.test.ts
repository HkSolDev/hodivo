import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatAcronymAwareLabel,
  formatHumanDate,
  formatMockTestCardTitle,
  formatMockTestMetaDescription,
  formatMockTestSeoTitle,
  formatMockTestSetH1,
  formatShortExamName,
  formatStagePaperLabel,
  normalizeShiftLabel,
  stripMockTestNoise,
  validateSeoTitle,
} from '../src/lib/mock-test-display.js';
import {
  MockTestImportValidationError,
  validateCuratedPaperImportPayload,
} from '../src/lib/mock-test-importer.js';
import { formatMockTestLabel } from '../src/lib/mock-tests.js';

function makeValidImportPayload(seoTitle?: unknown): Record<string, unknown> {
  const sourcePaper: Record<string, unknown> = {
    sourcePaperId: 'rrb-ntpc-2025-cbt-1-2026-03-16-s1',
    setSlug: '2025-cbt-1-2026-03-16-shift-1',
    title: 'RRB NTPC Graduate 2025 CBT-1 · 16 Mar 2026, 9:00 AM–10:30 AM',
    examCycleYear: 2025,
    stageId: 'cbt-1',
    stageLabel: 'CBT-1',
    paperTypeId: 'cbt-1',
    paperTypeLabel: 'CBT-1',
    sittingDate: '2026-03-16',
    shift: 'Shift 1',
    verificationStatus: 'pending',
  };
  if (seoTitle !== undefined) {
    sourcePaper.seoTitle = seoTitle;
  }

  return {
    mode: 'count-only',
    paper: {
      exam: {
        groupId: 'railways',
        groupLabel: 'Railways',
        examKey: 'rrb-ntpc-graduate',
        examName: 'RRB NTPC Graduate',
      },
      sourcePaper,
      questionIds: ['q1'],
      questions: [
        {
          id: 'q1',
          sourcePaperId: 'rrb-ntpc-2025-cbt-1-2026-03-16-s1',
          sourceQuestionNumber: 1,
          sectionId: 'general-awareness',
          topicId: 'polity',
          language: 'en',
          prompt: 'Which article deals with equality before law?',
          options: [
            { id: 'a', text: 'Article 14' },
            { id: 'b', text: 'Article 19' },
          ],
          correctOptionId: 'a',
          answerSource: 'official_final',
          explanation: 'Article 14 guarantees equality before law.',
        },
      ],
    },
  };
}

test('formatAcronymAwareLabel and formatMockTestLabel handle acronyms and future exams', () => {
  assert.equal(formatAcronymAwareLabel('ibps-po'), 'IBPS PO');
  assert.equal(formatMockTestLabel('ibps-po'), 'IBPS PO');
  assert.equal(formatAcronymAwareLabel('ssc-gd-constable'), 'SSC GD Constable');
  assert.equal(formatAcronymAwareLabel('gate-ee'), 'GATE EE');
  assert.equal(formatAcronymAwareLabel('upsc-epfo-apfc'), 'UPSC EPFO APFC');
  assert.equal(formatAcronymAwareLabel('jkssb-cbt'), 'JKSSB CBT');
  assert.equal(
    formatMockTestLabel('quantitative-aptitude'),
    'Quantitative Aptitude',
  );
  assert.equal(formatMockTestLabel(null), 'General');
});

test('formatStagePaperLabel deduplicates case-insensitively and handles blanks', () => {
  assert.equal(formatStagePaperLabel('CBT-1', 'CBT-1'), 'CBT-1');
  assert.equal(formatStagePaperLabel('cbt-1', 'CBT-1'), 'cbt-1');
  assert.equal(
    formatStagePaperLabel('Tier II', 'Paper 1'),
    'Tier II · Paper 1',
  );
  assert.equal(
    formatStagePaperLabel('Tier II', 'Paper 1', ' '),
    'Tier II Paper 1',
  );
  assert.equal(formatStagePaperLabel('CBT-1', ''), 'CBT-1');
  assert.equal(formatStagePaperLabel(null, 'Paper 1'), 'Paper 1');
  assert.equal(formatStagePaperLabel('', null), '');
});

test('formatHumanDate formats ISO dates UTC-safely and leaves non-ISO untouched', () => {
  assert.equal(formatHumanDate('2026-03-16'), '16 Mar 2026');
  assert.equal(formatHumanDate('2025-01-02'), '2 Jan 2025');
  assert.equal(formatHumanDate('2026-02-31'), '2026-02-31');
  assert.equal(formatHumanDate('March 2026'), 'March 2026');
  assert.equal(formatHumanDate('   '), null);
  assert.equal(formatHumanDate(null), null);
});

test('normalizeShiftLabel drops clock ranges and keeps named shifts', () => {
  assert.equal(normalizeShiftLabel('9:00 AM–10:30 AM'), null);
  assert.equal(normalizeShiftLabel('09:00-10:30'), null);
  assert.equal(normalizeShiftLabel('09:30 - 12:30'), null);
  assert.equal(normalizeShiftLabel('Shift 1'), 'Shift 1');
  assert.equal(normalizeShiftLabel(' Forenoon '), 'Forenoon');
  assert.equal(normalizeShiftLabel('Series A'), 'Series A');
  assert.equal(normalizeShiftLabel(''), null);
});

test('stripMockTestNoise removes counts, derived jargon, and clock ranges', () => {
  assert.equal(
    stripMockTestNoise(
      'RRB NTPC Graduate 2025 CBT-1 · 16 Mar 2026, 9:00 AM–10:30 AM (98 questions)',
    ),
    'RRB NTPC Graduate 2025 CBT-1 · 16 Mar 2026',
  );
  assert.equal(
    stripMockTestNoise(
      'RRB NTPC Graduate 2025 CBT-1 — Practice Set 01 (100 derived questions)',
    ),
    'RRB NTPC Graduate 2025 CBT-1 — Practice Set 01',
  );
  assert.equal(
    stripMockTestNoise('GATE Electrical Engineering 2020 (33 MCQs)'),
    'GATE Electrical Engineering 2020',
  );
  assert.equal(
    stripMockTestNoise('SSC CGL 2024 Tier-II · 7-question practice set'),
    'SSC CGL 2024 Tier-II',
  );
});

test('formatShortExamName shortens known verbose names and preserves unknown names', () => {
  assert.equal(formatShortExamName('RRB NTPC Graduate'), 'RRB NTPC');
  assert.equal(formatShortExamName('GATE Electrical (EE)'), 'GATE EE');
  assert.equal(formatShortExamName('SSC GD Constable'), 'SSC GD');
  assert.equal(formatShortExamName('IBPS PO'), 'IBPS PO');
});

test('RRB NTPC multi-shift same date produces distinct card titles and distinct <=60 char SEO titles', () => {
  const shift1 = {
    title:
      'RRB NTPC Graduate 2025 CBT-1 · 16 Mar 2026, 9:00 AM–10:30 AM (98 questions)',
    examName: 'RRB NTPC Graduate',
    examCycleYear: 2025,
    stageLabel: 'CBT-1',
    paperTypeLabel: 'CBT-1',
    sittingDate: '2026-03-16',
    shift: 'Shift 1',
    questionCount: 98,
    kind: 'source-paper' as const,
  };
  const shift2 = {
    ...shift1,
    title:
      'RRB NTPC Graduate 2025 CBT-1 · 16 Mar 2026, 12:45 PM–2:15 PM (98 questions)',
    shift: 'Shift 2',
  };

  const card1 = formatMockTestCardTitle(shift1);
  const card2 = formatMockTestCardTitle(shift2);
  assert.equal(card1, '16 Mar 2026 · Shift 1 (2025)');
  assert.equal(card2, '16 Mar 2026 · Shift 2 (2025)');
  assert.notEqual(card1, card2);

  const seo1 = formatMockTestSeoTitle(shift1);
  const seo2 = formatMockTestSeoTitle(shift2);
  assert.ok(seo1.length <= 60, `seo1 too long: "${seo1}" (${seo1.length})`);
  assert.ok(seo2.length <= 60, `seo2 too long: "${seo2}" (${seo2.length})`);
  assert.notEqual(seo1, seo2);
  assert.ok(seo1.includes('16 Mar 2026'));
  assert.ok(seo1.includes('Shift 1'));
  assert.ok(seo2.includes('Shift 2'));
  assert.ok(!/CBT-1\s+CBT-1/i.test(seo1));
  assert.ok(!/9:00/.test(seo1));

  assert.equal(
    formatMockTestSetH1(shift1),
    'RRB NTPC Graduate 2025 CBT-1 — 16 Mar 2026 (Shift 1)',
  );
  const desc1 = formatMockTestMetaDescription(shift1);
  assert.ok(!/\bderived\b/i.test(desc1));
  assert.ok(!/CBT-1\s+CBT-1/i.test(desc1));
  assert.ok(desc1.includes('98 questions'));
});

test('RRB NTPC Practice Set 01 strips derived jargon and duplicate stage', () => {
  const practiceSet = {
    title:
      'RRB NTPC Graduate 2025 CBT-1 — Practice Set 01 (100 derived questions)',
    examName: 'RRB NTPC Graduate',
    examCycleYear: 2025,
    stageLabel: 'CBT-1',
    paperTypeLabel: 'CBT-1',
    sittingDate: null,
    shift: null,
    questionCount: 100,
    kind: 'source-paper' as const,
  };

  assert.equal(formatMockTestCardTitle(practiceSet), 'Practice Set 01 (2025)');
  assert.equal(
    formatMockTestSetH1(practiceSet),
    'RRB NTPC Graduate 2025 CBT-1 — Practice Set 01',
  );
  const seo = formatMockTestSeoTitle(practiceSet);
  assert.ok(seo.length <= 60, `seo too long: "${seo}" (${seo.length})`);
  assert.ok(!/\bderived\b/i.test(seo));
  assert.ok(!/CBT-1\s+CBT-1/i.test(seo));
  assert.ok(!/\(\d+\s+questions?\)/i.test(seo));

  const desc = formatMockTestMetaDescription(practiceSet);
  assert.ok(!/\bderived\b/i.test(desc));
  assert.ok(!/CBT-1\s+CBT-1/i.test(desc));
  assert.ok(desc.includes('100 questions'));
});

test('SSC CGL Tier II Paper 1 and GATE EE 2020 format cleanly', () => {
  const ssc = {
    title: 'SSC CGL 2024 Tier-II Paper 1 · 20 Jan 2025 (150 questions)',
    examName: 'SSC CGL',
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-20',
    shift: null,
    questionCount: 150,
    kind: 'source-paper' as const,
  };
  assert.equal(
    formatMockTestCardTitle(ssc),
    '20 Jan 2025 · Tier II Paper 1 (2024)',
  );
  assert.equal(
    formatMockTestSetH1(ssc),
    'SSC CGL 2024 Tier II Paper 1 — 20 Jan 2025',
  );
  const sscSeo = formatMockTestSeoTitle(ssc);
  assert.ok(sscSeo.length <= 60, `sscSeo too long: "${sscSeo}"`);
  assert.ok(sscSeo.includes('20 Jan 2025'));

  const gate = {
    title: 'GATE Electrical Engineering 2020 (65 questions)',
    examName: 'GATE Electrical (EE)',
    examCycleYear: 2020,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: null,
    shift: null,
    questionCount: 65,
    kind: 'source-paper' as const,
  };
  assert.equal(formatMockTestCardTitle(gate), '2020 Question Paper');
  assert.equal(
    formatMockTestSetH1(gate),
    'GATE Electrical (EE) 2020 Question Paper',
  );
  const gateSeo = formatMockTestSeoTitle(gate);
  assert.ok(gateSeo.length <= 60, `gateSeo too long: "${gateSeo}"`);
  assert.ok(!/question paper.*question paper/i.test(gateSeo));
});

test('formatMockTestSeoTitle preserves explicit stored seoTitle', () => {
  const custom = 'RRB NTPC 2025 CBT-1 16 Mar Shift 1 Mock Test';
  assert.equal(
    formatMockTestSeoTitle({
      title: 'Noisy Raw Title (98 derived questions)',
      examName: 'RRB NTPC Graduate',
      examCycleYear: 2025,
      stageLabel: 'CBT-1',
      paperTypeLabel: 'CBT-1',
      questionCount: 98,
      seoTitle: custom,
    }),
    custom,
  );
});

test('validateSeoTitle accepts valid titles and rejects noisy/duplicate/long titles', () => {
  assert.deepEqual(validateSeoTitle(undefined), { ok: true, value: null });
  assert.deepEqual(validateSeoTitle(null), { ok: true, value: null });
  assert.deepEqual(validateSeoTitle('   '), { ok: true, value: null });
  assert.deepEqual(
    validateSeoTitle('  RRB NTPC 2025 CBT-1 Shift 1 Mock Test  '),
    {
      ok: true,
      value: 'RRB NTPC 2025 CBT-1 Shift 1 Mock Test',
    },
  );

  assert.equal(validateSeoTitle(123).ok, false);
  assert.equal(validateSeoTitle('A'.repeat(61)).ok, false);
  assert.equal(
    validateSeoTitle('SSC CGL 2024 Mock Test (98 questions)').ok,
    false,
  );
  assert.equal(
    validateSeoTitle('RRB NTPC 2025 (100 derived questions)').ok,
    false,
  );
  assert.equal(validateSeoTitle('RRB NTPC Derived Mock Test').ok, false);
  assert.equal(validateSeoTitle('RRB NTPC CBT-1 CBT-1 Mock Test').ok, false);
  assert.equal(validateSeoTitle('RRB NTPC Mock Mock Test').ok, false);
  assert.equal(
    validateSeoTitle('GATE Question Paper 2020 Question Paper').ok,
    false,
  );
});

test('validateCuratedPaperImportPayload validates optional seoTitle', () => {
  const omitted = validateCuratedPaperImportPayload(makeValidImportPayload());
  assert.equal(omitted.paper.sourcePaper.seoTitle, undefined);

  const cleared = validateCuratedPaperImportPayload(
    makeValidImportPayload(null),
  );
  assert.equal(cleared.paper.sourcePaper.seoTitle, null);

  const valid = validateCuratedPaperImportPayload(
    makeValidImportPayload('  RRB NTPC 2025 16 Mar Shift 1 Mock Test  '),
  );
  assert.equal(
    valid.paper.sourcePaper.seoTitle,
    'RRB NTPC 2025 16 Mar Shift 1 Mock Test',
  );

  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makeValidImportPayload('RRB NTPC 2025 (98 questions) Mock Test'),
      ),
    MockTestImportValidationError,
  );
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(
        makeValidImportPayload('RRB NTPC 2025 CBT-1 CBT-1 Mock Test'),
      ),
    MockTestImportValidationError,
  );
  assert.throws(
    () =>
      validateCuratedPaperImportPayload(makeValidImportPayload('X'.repeat(61))),
    MockTestImportValidationError,
  );
});

test('a card title without a stored date keeps the notice number and date', () => {
  const card = (title: string) =>
    formatMockTestCardTitle({
      title,
      examName: 'RRB NTPC Graduate',
      stageLabel: 'CBT-1',
      paperTypeLabel: 'CBT-1',
      examCycleYear: 2025,
    });
  assert.equal(
    card('RRB NTPC Graduate CBT-1 (CEN 06/2025), 17 March 2026, Shift 3'),
    'CBT-1 (CEN 06/2025), 17 March 2026, Shift 3',
  );
  assert.equal(
    card('RRB NTPC Graduate CBT-1 (CEN 01/2019), 23 July 2021, Shift 1'),
    'CBT-1 (CEN 01/2019), 23 July 2021, Shift 1',
  );
  assert.equal(
    card('RRB NTPC Graduate CBT-1 (CEN 06/2025) Shift 3'),
    'CBT-1 (CEN 06/2025) Shift 3',
  );
  // An older year in the title is not joined by the fallback cycle year.
  assert.equal(
    card('RRB NTPC Graduate CBT-1 (CEN 01/2019) Shift 1'),
    'CBT-1 (CEN 01/2019) Shift 1',
  );
  assert.equal(card('RRB NTPC Graduate 2021 Mock Test'), '2021 Mock Test');
});
