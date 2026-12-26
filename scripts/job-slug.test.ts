import assert from 'node:assert/strict';
import test from 'node:test';
import { buildJobSlug, slugifySegment } from '../src/lib/job-slug.js';

test('buildJobSlug preserves existing slug output, parenthetical stripping, truncation, and fallbacks', () => {
  assert.equal(
    buildJobSlug({
      id: 'cmwsjv6b00001ems0luufoh42',
      postName: 'Special Tiger Guard',
      officialPostedDate: '2026-10-01',
    }),
    'special-tiger-guard-2026-luufoh42',
  );

  assert.equal(
    buildJobSlug({
      id: 'cmwsjresy000eems0usvdaqll',
      postName:
        'APPSC Group-II Services (471 Executive + 249 Non-Executive across 30 Post Codes)',
      applicationLastDate: '2026-12-11',
    }),
    'appsc-group-ii-services-2026-usvdaqll',
  );

  assert.equal(
    buildJobSlug({
      id: 'ID-99887766',
      postName: 'Rāṣṭrīya Café e\u0301 Officer',
      publishedAt: new Date('2026-08-15T00:00:00Z'),
    }),
    'rastriya-cafe-e-officer-2026-99887766',
  );

  // Truncation at 56 chars with lastDash >= 20 cuts cleanly at word boundary.
  assert.equal(
    buildJobSlug(
      {
        id: 'abc12345',
        postName:
          'State Public Service Commission Assistant Section Officer Recruitment',
      },
      2026,
    ),
    'state-public-service-commission-assistant-section-2026-abc12345',
  );

  // Truncation at 56 chars with lastDash < 20 hard-cuts at 56 chars.
  const noLateDashTitle = `${'a'.repeat(18)}-${'b'.repeat(45)}`;
  assert.equal(
    buildJobSlug({ id: 'abc12345', postName: noLateDashTitle }, 2026),
    `${'a'.repeat(18)}-${'b'.repeat(37)}-2026-abc12345`,
  );

  // Fallback to 'govt-job' when stripped title has no alphanumeric characters.
  assert.equal(
    buildJobSlug({ id: 'abc12345', postName: '(100 Posts)' }, 2026),
    'govt-job-2026-abc12345',
  );
  assert.equal(
    buildJobSlug({ id: 'abc12345', postName: '---' }, 2026),
    'govt-job-2026-abc12345',
  );

  // Year deduplication when title already ends with the resolved year or equals it.
  assert.equal(
    buildJobSlug({
      id: 'abc12345',
      postName: 'SSC CGL 2026',
      officialPostedDate: '2026-05-01',
    }),
    'ssc-cgl-2026-abc12345',
  );
  assert.equal(
    buildJobSlug({
      id: 'abc12345',
      postName: '2026',
      officialPostedDate: '2026-05-01',
    }),
    '2026-abc12345',
  );

  // Short ID fallback to 'job' when id has no alphanumeric characters.
  assert.equal(
    buildJobSlug({ id: '---!', postName: 'Clerk' }, 2026),
    'clerk-2026-job',
  );
});

test('slugifySegment normalizes segments with sensible defaults and explicit options', () => {
  assert.equal(slugifySegment('UPSC NDA & NA'), 'upsc-nda-na');
  assert.equal(
    slugifySegment('JKSSB Driver / Field Asst'),
    'jkssb-driver-field-asst',
  );
  assert.equal(slugifySegment('NDA & NA (I) 2026'), 'nda-na-i-2026');
  assert.equal(
    slugifySegment('NDA & NA (I) 2026', { stripParentheticals: true }),
    'nda-na-2026',
  );
  assert.equal(slugifySegment('Rāṣṭrīya Café e\u0301'), 'rastriya-cafe-e');
  assert.equal(slugifySegment('---SSC  CHSL---'), 'ssc-chsl');

  assert.equal(slugifySegment(''), '');
  assert.equal(slugifySegment('---'), '');
  assert.equal(
    slugifySegment('(100 Posts)', { stripParentheticals: true }),
    '',
  );
  assert.equal(slugifySegment('---', { fallback: 'paper' }), 'paper');

  // Does not truncate when maxLength is omitted.
  const longPaperTitle =
    'UPSC NDA & NA (I) 2026 Mathematics and General Ability Test Official Question Paper Set A';
  assert.equal(
    slugifySegment(longPaperTitle),
    'upsc-nda-na-i-2026-mathematics-and-general-ability-test-official-question-paper-set-a',
  );

  // Word-boundary truncation when maxLength is supplied.
  assert.equal(
    slugifySegment(longPaperTitle, { maxLength: 56 }),
    'upsc-nda-na-i-2026-mathematics-and-general-ability-test',
  );
  assert.equal(
    slugifySegment('upsc-nda-na-2026-mathematics-paper', { maxLength: 24 }),
    'upsc-nda-na-2026',
  );
  assert.equal(
    slugifySegment(`${'a'.repeat(8)}-${'b'.repeat(25)}`, { maxLength: 24 }),
    `${'a'.repeat(8)}-${'b'.repeat(15)}`,
  );
});
