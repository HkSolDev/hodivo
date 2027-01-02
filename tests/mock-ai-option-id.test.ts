import assert from 'node:assert/strict';
import test from 'node:test';
import { parseExplanation } from '../src/lib/mock-ai/explanation.js';

test('bracketed option ids are read as the plain ids', () => {
  const parsed = parseExplanation(
    JSON.stringify({
      idea: 'i',
      steps: ['s'],
      remember: 'r',
      options: [
        { id: '(a)', correct: false, why: 'w' },
        { id: '(b)', correct: true, why: 'w' },
      ],
    }),
  );
  assert.equal(parsed?.finalAnswer, 'b');
  assert.deepEqual(
    parsed?.options.map((option) => option.id),
    ['a', 'b'],
  );
});
