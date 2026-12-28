import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matchNotice,
  resolveMonotonicDeadline,
  type ExistingNoticeSource,
} from '../src/lib/notice-identity-matcher.js';

test('N2: two different EXIM advertisement numbers on the same careers page stay separate recruitments', () => {
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_exim_2025',
      noticeKey: 'advt:exim-bank:hrm-mt-2025-26-02',
      issuer: 'EXIM Bank',
      advertisementNumber: 'HRM/MT/2025-26/02',
      url: 'https://www.eximbankindia.in/careers',
      officialSiteUrl: 'https://www.eximbankindia.in/careers',
    },
  ];

  const result = matchNotice(
    {
      issuer: 'EXIM Bank',
      advertisementNumber: 'HRM/MT/2026-27/01',
      url: 'https://www.eximbankindia.in/careers',
      officialSiteUrl: 'https://www.eximbankindia.in/careers',
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'distinct',
    noticeKey: 'advt:exim-bank:hrm-mt-2026-27-01',
    reason: 'separate_advt_number',
  });
});

test('N3 + monotonic deadline: extension updates same notice and reprocessing original PDF keeps extended deadline', () => {
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_dsssb_06',
      noticeKey: 'advt:dsssb:06-2026',
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      url: 'https://dsssb.delhi.gov.in/sites/default/files/advt_06_2026.pdf',
    },
  ];

  const extMatch = matchNotice(
    {
      issuer: 'DSSSB',
      extendsAdvtNo: '06/2026',
      noticeUpdateKind: 'extension',
      url: 'https://dsssb.delhi.gov.in/sites/default/files/corrigendum_06_2026.pdf',
    },
    existing,
  );

  assert.deepEqual(extMatch, {
    outcome: 'match',
    sourceId: 'src_dsssb_06',
    noticeKey: 'advt:dsssb:06-2026',
    reason: 'corrigendum_extension',
  });

  const afterExtension = resolveMonotonicDeadline({
    existingLastDate: '2026-12-01',
    existingWasExtended: false,
    incomingLastDate: '2026-12-18',
    isExtension: true,
  });
  assert.deepEqual(afterExtension, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-18',
    wasExtended: true,
    currentDocumentDate: null,
  });

  const afterBaseReprocess = resolveMonotonicDeadline({
    existingLastDate: afterExtension.applicationLastDate,
    existingWasExtended: afterExtension.wasExtended,
    incomingLastDate: '2026-12-01',
    isExtension: false,
  });
  assert.deepEqual(afterBaseReprocess, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-18',
    wasExtended: true,
    currentDocumentDate: null,
  });
});

test('N4: supersession returns unresolved until official text establishes treatment of prior applications', () => {
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_dsssb_06',
      noticeKey: 'advt:dsssb:06-2026',
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
    },
  ];

  const result = matchNotice(
    {
      issuer: 'DSSSB',
      advertisementNumber: '07/2026',
      supersedesAdvtNo: '06/2026',
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['src_dsssb_06'],
    reason: 'supersession_requires_verification',
  });
});

test('N1b (unequal order 1): PDF + Advt arriving after PDF-only upgrades existing Source.id in place', () => {
  const pdfUrl =
    'https://cdnbbsr.s3waas.gov.in/s34ffd/uploads/2026/11/20261117947374675.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_uksssc_1',
      noticeKey: `doc:${pdfUrl}`,
      issuer: 'UKSSSC',
      advertisementNumber: null,
      url: pdfUrl,
      notificationPdfUrl: pdfUrl,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'UKSSSC',
      advertisementNumber: '05/2026',
      url: 'https://www.sssc.uk.gov.in/',
      notificationPdfUrl: pdfUrl,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'match',
    sourceId: 'src_uksssc_1',
    noticeKey: 'advt:uksssc:05-2026',
    assignAdvertisementNumber: '05-2026',
    reason: 'advt_upgraded_on_pdf',
  });
});

test('N1c (unequal order 2): PDF-only arriving after PDF + Advt reuses Source.id without downgrading advt key', () => {
  const pdfUrl =
    'https://cdnbbsr.s3waas.gov.in/s34ffd/uploads/2026/11/20261117947374675.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_uksssc_1',
      noticeKey: 'advt:uksssc:05-2026',
      issuer: 'UKSSSC',
      advertisementNumber: '05/2026',
      url: 'https://www.sssc.uk.gov.in/',
      notificationPdfUrl: pdfUrl,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'UKSSSC',
      advertisementNumber: null,
      url: pdfUrl,
      notificationPdfUrl: pdfUrl,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'match',
    sourceId: 'src_uksssc_1',
    noticeKey: 'advt:uksssc:05-2026',
    reason: 'pdf_matched_existing_advt',
  });
});

test('N6: missing advertisement number on a shared careers page returns unresolved', () => {
  const result = matchNotice(
    {
      issuer: 'EXIM Bank',
      advertisementNumber: null,
      url: 'https://www.eximbankindia.in/careers',
      notificationPdfUrl: null,
    },
    [],
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: [],
    reason: 'missing_advt_on_shared_portal',
  });
});

test('N7: conflicting advertisement numbers claiming the exact same PDF returns unresolved', () => {
  const pdfUrl =
    'https://www.eximbankindia.in/sites/default/files/2026-11/mt-2026.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_exim_1',
      noticeKey: 'advt:exim-bank:hrm-mt-2025-26-02',
      issuer: 'EXIM Bank',
      advertisementNumber: 'HRM/MT/2025-26/02',
      notificationPdfUrl: pdfUrl,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'EXIM Bank',
      advertisementNumber: 'HRM/MT/2026-27/01',
      notificationPdfUrl: pdfUrl,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['src_exim_1'],
    reason: 'conflicting_advt_on_same_pdf',
  });
});

test('N7-split: advertisement matching row A while PDF matches row B returns unresolved with both IDs', () => {
  const pdfUrl = 'https://agency-a.gov.in/notices/01-26.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_a',
      noticeKey: 'advt:agency-a:01-26',
      issuer: 'Agency A',
      advertisementNumber: '01/26',
      notificationPdfUrl: null,
    },
    {
      id: 'src_b',
      noticeKey: `doc:${pdfUrl}`,
      issuer: 'Agency A',
      advertisementNumber: null,
      notificationPdfUrl: pdfUrl,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'Agency A',
      advertisementNumber: '01/26',
      notificationPdfUrl: pdfUrl,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['src_a', 'src_b'],
    reason: 'conflicting_advt_and_pdf_candidates',
  });
});

test('N7-issuer: same PDF with conflicting verified issuers returns unresolved instead of upgrading', () => {
  const pdfUrl = 'https://cdn.gov.in/notices/doc-1.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_pdf_a',
      noticeKey: `doc:${pdfUrl}`,
      issuer: 'Agency A',
      advertisementNumber: null,
      notificationPdfUrl: pdfUrl,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'Agency B',
      advertisementNumber: '09/26',
      notificationPdfUrl: pdfUrl,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['src_pdf_a'],
    reason: 'conflicting_issuer_on_same_pdf',
  });
});

test('N6-tracking: shared portal URL with only tracking params returns unresolved', () => {
  const result = matchNotice(
    {
      issuer: 'EXIM Bank',
      advertisementNumber: null,
      url: 'https://www.eximbankindia.in/careers?utm_source=x&fbclid=abc',
      notificationPdfUrl: null,
    },
    [],
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: [],
    reason: 'missing_advt_on_shared_portal',
  });
});

test('N5-notice-param: shared portal path with an explicit notice-identifying query param is distinct (tracking stripped)', () => {
  const result = matchNotice(
    {
      issuer: 'EXIM Bank',
      advertisementNumber: null,
      url: 'https://www.eximbankindia.in/careers?notice_id=2026-01&utm_source=x',
      notificationPdfUrl: null,
    },
    [],
  );

  assert.deepEqual(result, {
    outcome: 'distinct',
    noticeKey: 'doc:https://eximbankindia.in/careers?notice_id=2026-01',
    reason: 'no_candidates',
  });
});

test('N3-correction: newer official correction accepts 15 Dec; ambiguous document order returns unresolved and keeps 18 Dec', () => {
  const acceptedCorrection = resolveMonotonicDeadline({
    existingLastDate: '2026-12-18',
    existingWasExtended: true,
    existingDocumentDate: '2026-12-02',
    incomingLastDate: '2026-12-15',
    isExtension: false,
    isOfficialCorrection: true,
    incomingDocumentDate: '2026-12-05',
  });
  assert.deepEqual(acceptedCorrection, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-15',
    wasExtended: false,
    currentDocumentDate: '2026-12-05',
  });

  const ambiguousCorrection = resolveMonotonicDeadline({
    existingLastDate: '2026-12-18',
    existingWasExtended: true,
    existingDocumentDate: null,
    incomingLastDate: '2026-12-15',
    isExtension: false,
    isOfficialCorrection: true,
    incomingDocumentDate: null,
  });
  assert.deepEqual(ambiguousCorrection, {
    outcome: 'unresolved',
    applicationLastDate: '2026-12-18',
    wasExtended: true,
    currentDocumentDate: null,
    reason: 'ambiguous_document_order',
  });
});

test('N3-sequence: replaying original notice or older extension after a newer 5 Dec correction keeps 15 Dec', () => {
  const step1Original = resolveMonotonicDeadline({
    existingLastDate: null,
    existingWasExtended: false,
    existingDocumentDate: null,
    incomingLastDate: '2026-12-11',
    incomingDocumentDate: '2026-11-20',
    isExtension: false,
  });
  assert.deepEqual(step1Original, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-11',
    wasExtended: false,
    currentDocumentDate: '2026-11-20',
  });

  const step2Extension = resolveMonotonicDeadline({
    existingLastDate: step1Original.applicationLastDate,
    existingWasExtended: step1Original.wasExtended,
    existingDocumentDate: step1Original.currentDocumentDate,
    incomingLastDate: '2026-12-18',
    incomingDocumentDate: '2026-12-02',
    isExtension: true,
  });
  assert.deepEqual(step2Extension, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-18',
    wasExtended: true,
    currentDocumentDate: '2026-12-02',
  });

  const step3Correction = resolveMonotonicDeadline({
    existingLastDate: step2Extension.applicationLastDate,
    existingWasExtended: step2Extension.wasExtended,
    existingDocumentDate: step2Extension.currentDocumentDate,
    incomingLastDate: '2026-12-15',
    incomingDocumentDate: '2026-12-05',
    isExtension: false,
    isOfficialCorrection: true,
  });
  assert.deepEqual(step3Correction, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-15',
    wasExtended: false,
    currentDocumentDate: '2026-12-05',
  });

  const replayOriginal = resolveMonotonicDeadline({
    existingLastDate: step3Correction.applicationLastDate,
    existingWasExtended: step3Correction.wasExtended,
    existingDocumentDate: step3Correction.currentDocumentDate,
    incomingLastDate: '2026-12-11',
    incomingDocumentDate: '2026-11-20',
    isExtension: false,
  });
  assert.deepEqual(replayOriginal, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-15',
    wasExtended: false,
    currentDocumentDate: '2026-12-05',
  });

  const replayOldExtension = resolveMonotonicDeadline({
    existingLastDate: step3Correction.applicationLastDate,
    existingWasExtended: step3Correction.wasExtended,
    existingDocumentDate: step3Correction.currentDocumentDate,
    incomingLastDate: '2026-12-18',
    incomingDocumentDate: '2026-12-02',
    isExtension: true,
  });
  assert.deepEqual(replayOldExtension, {
    outcome: 'resolved',
    applicationLastDate: '2026-12-15',
    wasExtended: false,
    currentDocumentDate: '2026-12-05',
  });
});

test('N3-conflict: corrigendum targeting advt A whose PDF already belongs to notice B returns unresolved with both IDs', () => {
  const existingPdfB = 'https://agency-a.gov.in/notices/other-notice.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_a',
      noticeKey: 'advt:agency-a:01-26',
      issuer: 'Agency A',
      advertisementNumber: '01/26',
      notificationPdfUrl: 'https://agency-a.gov.in/notices/01-26.pdf',
    },
    {
      id: 'src_b',
      noticeKey: `doc:${existingPdfB}`,
      issuer: 'Agency A',
      advertisementNumber: null,
      notificationPdfUrl: existingPdfB,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'Agency A',
      extendsAdvtNo: '01/26',
      noticeUpdateKind: 'corrigendum',
      notificationPdfUrl: existingPdfB,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['src_a', 'src_b'],
    reason: 'conflicting_advt_and_pdf_candidates',
  });
});

test('N5-issuer-conflict: PDF-only submission identifying Agency B against Agency A PDF record returns unresolved', () => {
  const pdfUrl = 'https://cdn.gov.in/notices/doc-1.pdf';
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_pdf_a',
      noticeKey: `doc:${pdfUrl}`,
      issuer: 'Agency A',
      advertisementNumber: null,
      notificationPdfUrl: pdfUrl,
    },
  ];

  const result = matchNotice(
    {
      issuer: 'Agency B',
      advertisementNumber: null,
      notificationPdfUrl: pdfUrl,
    },
    existing,
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: ['src_pdf_a'],
    reason: 'conflicting_issuer_on_same_pdf',
  });
});

test('N6-generic-id: /careers?id=careers without advt or notice-specific doc returns unresolved', () => {
  const result = matchNotice(
    {
      issuer: 'EXIM Bank',
      advertisementNumber: null,
      url: 'https://www.eximbankindia.in/careers?id=careers',
      notificationPdfUrl: null,
    },
    [],
  );

  assert.deepEqual(result, {
    outcome: 'unresolved',
    candidateIds: [],
    reason: 'missing_advt_on_shared_portal',
  });
});

test('two BEL units listing on one job-notifications page are not one conflicting notice', () => {
  const existing: ExistingNoticeSource[] = [
    {
      id: 'src_bel_milcom',
      issuer: 'BEL Military Communication SBU, Bengaluru Complex',
      advertisementNumber: '383/HR/MIL.COM.&NWCS',
      url: 'https://bel-india.in/job-notifications',
    },
  ];

  const result = matchNotice(
    {
      issuer: 'Bharat Electronics Limited (BEL), Chennai Unit',
      advertisementNumber: 'BEL/CHN/APP/2026-27',
      url: 'https://bel-india.in/job-notifications',
    },
    existing,
  );

  assert.equal(result.outcome, 'distinct');
});

test('an apprenticeships page does not tie a new recruitment to an old one', () => {
  const page = 'https://iocl.com/apprenticeships';
  const incoming = {
    issuer: 'Indian Oil Corporation Limited',
    advertisementNumber: 'JR/02/2026-27',
    url: page,
  };
  const saved = (issuer: string, advertisementNumber: string | null) =>
    matchNotice(incoming, [
      { id: 'saved', issuer, advertisementNumber, url: page },
    ]).outcome;

  assert.equal(
    saved('Indian Oil Corporation Limited (IOCL)', null),
    'distinct',
  );
  assert.equal(saved(incoming.issuer, 'JR/01/2026-27'), 'distinct');
  // The same employer's unnumbered record is still recognised, not duplicated.
  assert.equal(saved(incoming.issuer, null), 'match');

  // Beside a numbered one it is unclear which recruitment it is, so nothing is attached.
  const unclear = matchNotice(
    { ...incoming, advertisementNumber: 'JR/03/2026-27' },
    [
      {
        id: 'a',
        issuer: incoming.issuer,
        advertisementNumber: null,
        url: page,
      },
      {
        id: 'b',
        issuer: incoming.issuer,
        advertisementNumber: incoming.advertisementNumber,
        url: page,
      },
    ],
  );
  assert.equal(unclear.outcome, 'unresolved');
});
