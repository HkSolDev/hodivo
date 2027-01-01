import assert from 'node:assert/strict';
import test from 'node:test';
import {
  englishHash,
  freshTranslations,
} from '../src/lib/mock-translations.js';
import {
  TranslationValidationError,
  validateTranslationPayload,
} from '../src/lib/mock-translation-import.js';

const english = { prompt: 'What is 2 + 2?', options: { a: '3', b: '4' } };
const row = (sourceHash: string, prompt = english.prompt) => ({
  prompt,
  options: [
    { id: 'a', text: '3' },
    { id: 'b', text: '4' },
  ],
  translations: {
    hi: { prompt: '2 + 2 कितना है?', options: english.options, sourceHash },
  },
});

test('a translation is shown while its English is unchanged', () => {
  const shown = freshTranslations(row(englishHash(english)));
  assert.equal(shown?.hi?.prompt, '2 + 2 कितना है?');
});

test('a changed question hides the old translation', () => {
  const changed = row(englishHash(english), 'What is 2 + 3?');
  assert.equal(freshTranslations(changed), undefined);
});

test('a translation import is checked before anything is saved', () => {
  const question = { id: 'q1', sourceHash: 'x', prompt: 'प्रश्न', options: {} };
  assert.throws(
    () => validateTranslationPayload({ language: 'fr', questions: [question] }),
    TranslationValidationError,
  );
  assert.throws(
    () => validateTranslationPayload({ language: 'hi', questions: [] }),
    TranslationValidationError,
  );
  assert.equal(
    validateTranslationPayload({ language: 'hi', questions: [question] })
      .questions.length,
    1,
  );
});
