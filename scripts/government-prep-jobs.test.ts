import assert from 'node:assert/strict';
import { test } from 'node:test';
import { namesBranch } from '../src/lib/government-prep-jobs.js';

// Wording copied from open notices: a tidier rule missed 9 of 10 of these.
test('finds the branch in real qualification wording', () => {
  for (const text of [
    'B.E. / B.Tech in Civil Engineering, Electrical and Electronics Engineering, or Master',
    'B.E./B.Tech./B.Sc.(Engg.) in Electrical (17), Computer Science/IT (17)',
    'Engineering Disciplines (160 posts — Mechanical: 80, Electrical: 30, Civil: 15)',
    'Degree in Electrical or Electronics & Communication Engineering',
    'Graduate degree in Electrical/Mechanical/Electronics Engineering from',
    'Codes 21–28: Mechanical, Chemical, Electrical, Electronics',
    'B.Tech. in Electrical or Mechanical Engineering with 2 years experience',
  ])
    assert.ok(namesBranch(text, 'electrical'), text);
});

test('ignores a mention that is not the qualification', () => {
  for (const text of [
    'ITI Electrician',
    'ITI in Electrical Engineering',
    'Degree in Bioelectrical Engineering',
    'Degree in Mechanical Engineering. Experience in Electrical Engineering',
    'Mechanical Engineering degree for Electrical Engineering department',
    'Degree in Civil Engineering',
    '',
  ])
    assert.ok(!namesBranch(text, 'electrical'), text);
});
