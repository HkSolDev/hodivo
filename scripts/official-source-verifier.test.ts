import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyAndResolveWithOfficialEvidence } from '../src/lib/official-source-verifier.js';
import type { ExistingNoticeSource } from '../src/lib/notice-identity-matcher.js';
import type { ExistingNoticePost } from '../src/lib/post-identity-matcher.js';

const DSSSB_PDF_URL =
  'https://dsssb.delhi.gov.in/sites/default/files/DSSSB/circulars-orders/final_advt_06_2026_j_e_electrical_mts.pdf';

const DSSSB_PDF_TEXT = [
  'DELHI SUBORDINATE SERVICES SELECTION BOARD (DSSSB)',
  'VACANCY NOTICE ADVERTISEMENT NO. 06/2026',
  'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11',
  'Post Code 812/26 | Junior Engineer (Civil) | Vacancies: 90 | Closing Date: 2026-12-11',
].join('\n');

test('1. self-fills missing postCode 809/26 for Junior Engineer (Electrical) and keeps same Post.id', () => {
  const existingSources: ExistingNoticeSource[] = [
    {
      id: 'src_dsssb_06',
      noticeKey: 'advt:dsssb:06-2026',
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
  ];
  const existingPosts: ExistingNoticePost[] = [
    {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
      vacancies: 185,
      applicationLastDate: '2026-12-11',
    },
  ];

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
      vacancies: 185,
      applicationLastDate: '2026-12-11',
    },
    missingOrDisputedFields: ['postCode'],
    existingSources,
    existingPostsInNotice: existingPosts,
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1, Vacancy Table', text: DSSSB_PDF_TEXT },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1, Vacancy Table',
      excerpt:
        'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11',
    },
  });

  assert.deepEqual(result, {
    outcome: 'update',
    sourceId: 'src_dsssb_06',
    postId: 'post_je_elec_1',
    postKey: 'code:809-26',
    proposedUpdates: {
      postCode: '809-26',
    },
    evidence: {
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1, Vacancy Table',
      excerpt:
        'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11',
    },
  });
});

test('2. rejects excerpt from a different post (Civil row used for Electrical listing)', () => {
  const existingSources: ExistingNoticeSource[] = [
    {
      id: 'src_dsssb_06',
      noticeKey: 'advt:dsssb:06-2026',
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
  ];
  const existingPosts: ExistingNoticePost[] = [
    {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
  ];

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources,
    existingPostsInNotice: existingPosts,
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1, Vacancy Table', text: DSSSB_PDF_TEXT },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '812/26',
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1, Vacancy Table',
      excerpt:
        'Post Code 812/26 | Junior Engineer (Civil) | Vacancies: 90 | Closing Date: 2026-12-11',
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal(result.reason, 'excerpt_belongs_to_different_post');
});

test('3. applies newer verified correction (18 Dec -> 15 Dec) and keeps conflicting same-day documents unresolved', () => {
  const correctionUrl =
    'https://dsssb.delhi.gov.in/sites/default/files/DSSSB/corrigendum_06_2026_05dec.pdf';
  const correctionText =
    'DSSSB CORRIGENDUM (Dated 2026-12-05) for Advt. No. 06/2026: Closing date for Post Code 809/26 Junior Engineer (Electrical) is revised to 2026-12-15.';

  const existingSources: ExistingNoticeSource[] = [
    {
      id: 'src_dsssb_06',
      noticeKey: 'advt:dsssb:06-2026',
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
  ];
  const existingPosts: ExistingNoticePost[] = [
    {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-18',
    },
  ];

  const newerCorrection = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-18',
      existingWasExtended: true,
      existingDocumentDate: '2026-12-02',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources,
    existingPostsInNotice: existingPosts,
    fixtureDocument: {
      sourceUrl: correctionUrl,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1, Corrigendum', text: correctionText },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-15',
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      sourceUrl: correctionUrl,
      pageOrSection: 'Page 1, Corrigendum',
      excerpt:
        'Closing date for Post Code 809/26 Junior Engineer (Electrical) is revised to 2026-12-15.',
    },
  });

  assert.deepEqual(newerCorrection, {
    outcome: 'update',
    sourceId: 'src_dsssb_06',
    postId: 'post_je_elec_1',
    postKey: 'code:809-26',
    proposedUpdates: {
      applicationLastDate: '2026-12-15',
      currentDocumentDate: '2026-12-05',
    },
    evidence: {
      sourceUrl: correctionUrl,
      pageOrSection: 'Page 1, Corrigendum',
      excerpt:
        'Closing date for Post Code 809/26 Junior Engineer (Electrical) is revised to 2026-12-15.',
    },
  });

  const sameDayConflict = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-18',
      existingWasExtended: true,
      existingDocumentDate: '2026-12-05',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources,
    existingPostsInNotice: existingPosts,
    fixtureDocument: {
      sourceUrl: correctionUrl,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1, Corrigendum', text: correctionText },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-15',
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      sourceUrl: correctionUrl,
      pageOrSection: 'Page 1, Corrigendum',
      excerpt:
        'Closing date for Post Code 809/26 Junior Engineer (Electrical) is revised to 2026-12-15.',
    },
  });

  assert.equal(sameDayConflict.outcome, 'unresolved');
  assert.equal(sameDayConflict.reason, 'conflicting_same_day_documents');
});

test('4. different verified recruitment never overwrites existing listing (returns distinct)', () => {
  const exim2026Pdf =
    'https://www.eximbankindia.in/sites/default/files/2026-11/MT_2026_27.pdf';
  const exim2026Text =
    'Export-Import Bank of India | Advt No. HRM/MT/2026-27/01 | Management Trainee (MT) | Closing Date: 2026-12-11';

  const existingSources: ExistingNoticeSource[] = [
    {
      id: 'src_exim_2025',
      noticeKey: 'advt:exim-bank:hrm-mt-2025-26-02',
      issuer: 'EXIM Bank',
      advertisementNumber: 'HRM/MT/2025-26/02',
      url: 'https://www.eximbankindia.in/careers',
    },
  ];
  const existingPosts: ExistingNoticePost[] = [
    {
      id: 'post_exim_2025_mt',
      postName: 'Management Trainee (MT)',
      postCode: null,
    },
  ];

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'EXIM Bank',
      advertisementNumber: null,
      url: 'https://www.eximbankindia.in/careers',
    },
    knownPost: {
      postName: 'Management Trainee (MT)',
      postCode: null,
    },
    missingOrDisputedFields: ['advertisementNumber'],
    existingSources,
    existingPostsInNotice: existingPosts,
    fixtureDocument: {
      sourceUrl: exim2026Pdf,
      provenance: {
        verifiedIssuer: 'EXIM Bank',
        authorityBasis: 'direct_official_host',
      },
      sections: [{ pageOrSection: 'Page 1, Header', text: exim2026Text }],
    },
    aiProposal: {
      issuingAuthority: 'EXIM Bank',
      advertisementNumber: 'HRM/MT/2026-27/01',
      fullPostDesignation: 'Management Trainee (MT)',
      postCode: null,
      sourceUrl: exim2026Pdf,
      pageOrSection: 'Page 1, Header',
      excerpt:
        'Advt No. HRM/MT/2026-27/01 | Management Trainee (MT) | Closing Date: 2026-12-11',
    },
  });

  assert.equal(result.outcome, 'distinct');
  assert.equal(result.noticeKey, 'advt:exim-bank:hrm-mt-2026-27-01');
  assert.equal(result.postKey, 'title:management-trainee-mt');
});

test('5. unofficial source (example.org without trusted provenance) returns unresolved', () => {
  const unofficialUrl = 'https://example.org/jobs.pdf';
  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: unofficialUrl,
      text: DSSSB_PDF_TEXT,
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      sourceUrl: unofficialUrl,
      pageOrSection: 'Page 1, Vacancy Table',
      excerpt:
        'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11',
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('6. verified CDN source linked from official issuer page is accepted', () => {
  const cdnPdfUrl =
    'https://cdnbbsr.s3waas.gov.in/s34ffd/uploads/2026/11/20261117947374675.pdf';
  const cdnText =
    'UKSSSC Advt. No. 05/2026 | Post Code 101/26 | Fireman | Vacancies: 201 | Closing Date: 2026-12-20';

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'UKSSSC',
      advertisementNumber: '05/2026',
      notificationPdfUrl: cdnPdfUrl,
    },
    knownPost: {
      id: 'post_uk_fireman',
      postName: 'Fireman',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_uksssc_05',
        noticeKey: 'advt:uksssc:05-2026',
        issuer: 'UKSSSC',
        advertisementNumber: '05/2026',
        notificationPdfUrl: cdnPdfUrl,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_uk_fireman',
        postName: 'Fireman',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: cdnPdfUrl,
      provenance: {
        verifiedIssuer: 'UKSSSC',
        authorityBasis: 'linked_from_official_page',
        linkingOfficialPageUrl: 'https://www.sssc.uk.gov.in/',
      },
      sections: [{ pageOrSection: 'Page 1', text: cdnText }],
    },
    aiProposal: {
      issuingAuthority: 'UKSSSC',
      advertisementNumber: '05/2026',
      fullPostDesignation: 'Fireman',
      postCode: '101/26',
      sourceUrl: cdnPdfUrl,
      pageOrSection: 'Page 1',
      excerpt:
        'Post Code 101/26 | Fireman | Vacancies: 201 | Closing Date: 2026-12-20',
    },
  });

  assert.equal(result.outcome, 'update');
  assert.equal(result.postId, 'post_uk_fireman');
  assert.deepEqual(result.proposedUpdates, { postCode: '101-26' });
});

test('7. quote spanning Electrical (809/26) and Civil (812/26) rejects 812/26 for Electrical', () => {
  const twoRowExcerpt = [
    'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11',
    'Post Code 812/26 | Junior Engineer (Civil) | Vacancies: 90 | Closing Date: 2026-12-11',
  ].join('\n');

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1, Vacancy Table', text: DSSSB_PDF_TEXT },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '812/26',
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1, Vacancy Table',
      excerpt: twoRowExcerpt,
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('8. partial code match (1809/260 vs 809/26) returns unresolved', () => {
  const partialCodeText =
    'Post Code 1809/260 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11';

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [{ pageOrSection: 'Page 1', text: partialCodeText }],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1',
      excerpt: partialCodeText,
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('9. wrong page or section (excerpt on Page 2, proposal cites Page 1) returns unresolved', () => {
  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1', text: 'General Instructions Only' },
        { pageOrSection: 'Page 2', text: DSSSB_PDF_TEXT },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1',
      excerpt:
        'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185 | Closing Date: 2026-12-11',
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('10. target listing changes (requested Electrical Post.id, AI supplies valid Civil evidence) returns unresolved', () => {
  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: null,
      },
      {
        id: 'post_je_civil_1',
        postName: 'Junior Engineer (Civil)',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Page 1, Vacancy Table', text: DSSSB_PDF_TEXT },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Civil)',
      postCode: '812/26',
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1, Vacancy Table',
      excerpt:
        'Post Code 812/26 | Junior Engineer (Civil) | Vacancies: 90 | Closing Date: 2026-12-11',
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('11. deadline absent or different in excerpt returns unresolved', () => {
  const noDateExcerpt =
    'Post Code 809/26 | Junior Engineer (Electrical) | Vacancies: 185';
  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-18',
      existingWasExtended: true,
      existingDocumentDate: '2026-12-02',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: '809/26',
      },
    ],
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        {
          pageOrSection: 'Page 1',
          text: `DSSSB CORRIGENDUM Dated 2026-12-05\n${noDateExcerpt}`,
        },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-15',
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1',
      excerpt: noDateExcerpt,
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('12. identity or revision asserted without evidence in document returns unresolved', () => {
  const plainText =
    'DSSSB Advt. No. 06/2026: Post Code 809/26 Junior Engineer (Electrical) closing date 2026-12-15.';

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-18',
      existingWasExtended: true,
      existingDocumentDate: '2026-12-02',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: '809/26',
      },
    ],
    fixtureDocument: {
      sourceUrl: DSSSB_PDF_URL,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [{ pageOrSection: 'Page 1', text: plainText }],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-15',
      // Asserted without any 2026-12-05 date or corrigendum wording in the document!
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      sourceUrl: DSSSB_PDF_URL,
      pageOrSection: 'Page 1',
      excerpt: plainText,
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('13. wrong notice (requested 06/2026, official HTML page is 07/2026 with same title) returns unresolved', () => {
  const htmlUrl = 'https://dsssb.delhi.gov.in/notices/advt-07-2026';
  const htmlSectionText =
    'DSSSB Vacancy Notice Advertisement No. 07/2026\nPost Code 909/26 | Junior Engineer (Electrical) | Closing Date: 2026-12-20';

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      notificationPdfUrl: DSSSB_PDF_URL,
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: null,
    },
    missingOrDisputedFields: ['postCode'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
        notificationPdfUrl: DSSSB_PDF_URL,
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: null,
      },
    ],
    fixtureDocument: {
      sourceUrl: htmlUrl,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Section: Vacancy Table', text: htmlSectionText },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      // AI tries to reuse the request's 06/2026 even though the page says 07/2026
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '909/26',
      sourceUrl: htmlUrl,
      pageOrSection: 'Section: Vacancy Table',
      excerpt:
        'Post Code 909/26 | Junior Engineer (Electrical) | Closing Date: 2026-12-20',
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('14. wrong field label (Closing date 2026-12-11, Exam date 2026-12-31; AI proposes 2026-12-31 as closing) returns unresolved', () => {
  const htmlUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  const htmlSectionText =
    'DSSSB Advt. No. 06/2026 (Dated 2026-12-05) Revised Schedule\nPost Code 809/26 | Junior Engineer (Electrical) | Closing date: 2026-12-11 | Exam date: 2026-12-31';

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-10',
      existingDocumentDate: '2026-11-20',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: '809/26',
      },
    ],
    fixtureDocument: {
      sourceUrl: htmlUrl,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Section: Important Dates', text: htmlSectionText },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-31',
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      sourceUrl: htmlUrl,
      pageOrSection: 'Section: Important Dates',
      excerpt:
        'Post Code 809/26 | Junior Engineer (Electrical) | Closing date: 2026-12-11 | Exam date: 2026-12-31',
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('15. wrong post row (Electrical closes 2026-12-11, Civil closes 2026-12-31; AI proposes 2026-12-31 for Electrical) returns unresolved', () => {
  const htmlUrl = 'https://dsssb.delhi.gov.in/notices/advt-06-2026';
  const twoRowHtml = [
    'DSSSB Advt. No. 06/2026 (Dated 2026-12-05) Revised Dates',
    'Post Code 809/26 | Junior Engineer (Electrical) | Closing date: 2026-12-11',
    'Post Code 812/26 | Junior Engineer (Civil) | Closing date: 2026-12-31',
  ].join('\n');

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-10',
      existingDocumentDate: '2026-11-20',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: '809/26',
      },
    ],
    fixtureDocument: {
      sourceUrl: htmlUrl,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'direct_official_host',
      },
      sections: [
        { pageOrSection: 'Section: Schedule Table', text: twoRowHtml },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-31',
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      sourceUrl: htmlUrl,
      pageOrSection: 'Section: Schedule Table',
      excerpt: [
        'Post Code 809/26 | Junior Engineer (Electrical) | Closing date: 2026-12-11',
        'Post Code 812/26 | Junior Engineer (Civil) | Closing date: 2026-12-31',
      ].join('\n'),
    },
  });

  assert.equal(result.outcome, 'unresolved');
  assert.equal('proposedUpdates' in result, false);
});

test('16. notice-wide closing date on official application portal is accepted for a covered post', () => {
  const portalUrl = 'https://dsssbonline.nic.in/advt-06-2026';
  const portalSection =
    'DSSSB Online Application Portal — Advt. No. 06/2026 (Revised 2026-12-05)\nLast date to apply for all posts under Advt. No. 06/2026: 2026-12-15';

  const result = verifyAndResolveWithOfficialEvidence({
    knownNotice: {
      issuer: 'DSSSB',
      advertisementNumber: '06/2026',
      noticeUpdateKind: 'corrigendum',
      extendsAdvtNo: '06/2026',
      existingLastDate: '2026-12-11',
      existingDocumentDate: '2026-11-20',
    },
    knownPost: {
      id: 'post_je_elec_1',
      postName: 'Junior Engineer (Electrical)',
      postCode: '809/26',
    },
    missingOrDisputedFields: ['applicationLastDate'],
    existingSources: [
      {
        id: 'src_dsssb_06',
        noticeKey: 'advt:dsssb:06-2026',
        issuer: 'DSSSB',
        advertisementNumber: '06/2026',
      },
    ],
    existingPostsInNotice: [
      {
        id: 'post_je_elec_1',
        postName: 'Junior Engineer (Electrical)',
        postCode: '809/26',
      },
    ],
    fixtureDocument: {
      sourceUrl: portalUrl,
      provenance: {
        verifiedIssuer: 'DSSSB',
        authorityBasis: 'linked_from_official_page',
        linkingOfficialPageUrl: 'https://dsssb.delhi.gov.in/',
      },
      sections: [
        { pageOrSection: 'Section: Important Dates', text: portalSection },
      ],
    },
    aiProposal: {
      issuingAuthority: 'DSSSB',
      advertisementNumber: '06/2026',
      fullPostDesignation: 'Junior Engineer (Electrical)',
      postCode: '809/26',
      applicationLastDate: '2026-12-15',
      documentDate: '2026-12-05',
      isOfficialCorrection: true,
      appliesToAllPostsInNotice: true,
      sourceUrl: portalUrl,
      pageOrSection: 'Section: Important Dates',
      excerpt:
        'Last date to apply for all posts under Advt. No. 06/2026: 2026-12-15',
    },
  });

  assert.equal(result.outcome, 'update');
  assert.equal(result.postId, 'post_je_elec_1');
  assert.deepEqual(result.proposedUpdates, {
    applicationLastDate: '2026-12-15',
    currentDocumentDate: '2026-12-05',
  });
});
