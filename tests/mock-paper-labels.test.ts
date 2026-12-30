import assert from 'node:assert/strict';
import test from 'node:test';
import { paperMetadata } from '../src/lib/mock-test-store/metadata';
import { formatRulePreviewNote } from '../src/lib/mock-test-store/rules';

test('the Station Master CBT-2 paper is not labelled CBT-1', () => {
  const meta = paperMetadata(
    'rrb-ntpc-graduate',
    'rrb-ntpc-grad-cen-06-2025-cbt2-2026-07-10-s1',
  );
  assert.equal(meta.stageLabel, 'CBT-2');
  assert.equal(meta.paperTypeLabel, 'CBT-2');
  assert.equal(meta.sittingDate, '2026-07-10');
  assert.equal(meta.verificationStatus, 'pending');
});

test('the 13 October CBT-2 paper is labelled CBT-2 with its date', () => {
  const meta = paperMetadata('rrb-ntpc-graduate', '2024-cbt2-13oct-shift1');
  assert.equal(meta.stageLabel, 'CBT-2');
  assert.equal(meta.paperTypeLabel, 'CBT-2');
  assert.equal(meta.sittingDate, '2025-10-13');
  // CEN 05/2024: the cycle is the notice's year, not the sitting's.
  assert.equal(meta.examCycleYear, 2024);
  assert.equal(meta.shift, 'Shift 1');
  assert.equal(meta.verificationStatus, 'pending');
});

test('a paper without a marking rule makes no claim about its answer key', () => {
  assert.equal(formatRulePreviewNote(null), 'Untimed practice.');
});
