import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chslMathsQuestions } from '../lib/chsl-maths-practice.ts';

test('the practice set has 20 distinct bilingual questions with four options and worked solutions', () => {
  assert.equal(chslMathsQuestions.length, 20);
  assert.equal(new Set(chslMathsQuestions.map((q) => q.en)).size, 20);
  for (const q of chslMathsQuestions) {
    assert.equal(new Set(q.options).size, 4);
    assert.match(q.hi, /[\u0900-\u097F]/u);
    assert.ok(q.solution.en.length > 15);
    assert.match(q.solution.hi, /[\u0900-\u097F]/u);
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4);
  }
});

test('answer choices agree with independently evaluated calculations', () => {
  const answers = [
    String(0.375 + 5 / 8),
    '42',
    String((1050 / 840 - 1) * 100) + '%',
    String((27 / (7 - 4)) * (4 + 7)),
    String(25 * 5 - (18 + 22 + 25 + 31)),
    '15%',
    String((2400 * 85 * 90) / 10000),
    String((6400 * 75 * 2) / 1000),
    String((8000 * (121 - 100)) / 100),
    String(36 / 5) + ' days / दिन',
    String(150 / (54 / 3.6)) + ' s',
    String(2 * ((30 * 2) / 5) - (30 * 3) / 5) + ' L',
    String(5 ** 2 - 2),
    '3√2',
    String((13 + 2) / 3),
    String((180 * 4) / 9) + '°',
    String(2 * (22 / 7) * 7 * 10) + ' cm²',
    '3/5',
    '12 m',
    '50%',
  ];
  assert.deepEqual(
    chslMathsQuestions.map((q) => q.options[q.answer]),
    answers,
  );
});
