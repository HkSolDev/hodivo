import assert from 'node:assert/strict';
import test from 'node:test';
import { listJobName } from '../components/jobs/list-job-name.js';

test('home rows drop reference numbers and keep real details', () => {
  assert.equal(
    listJobName('Apprentice 2026 (Advt. 128/2026 — 100 Seats)'),
    'Apprentice 2026 (100 Seats)',
  );
  assert.equal(
    listJobName('Project Associate-I [CSJMU/R.Camp/1363/2026]'),
    'Project Associate-I',
  );
  assert.equal(
    listJobName('Operator [10th/12th Pass]'),
    'Operator [10th/12th Pass]',
  );
});
