'use client';

import { useEffect, useState } from 'react';
import type { ClientMockQuestion } from '../../../src/lib/mock-tests';

export type QuestionLanguage = 'en' | 'hi';
const STORAGE_KEY = 'hodivo:mock-language';

/** The question's text in that language, or the English when there is none. */
export function questionInLanguage(
  question: ClientMockQuestion,
  language: QuestionLanguage,
): ClientMockQuestion {
  const text =
    language === 'en' ? undefined : question.translations?.[language];
  if (!text) return question;
  return {
    ...question,
    prompt: text.prompt,
    options: question.options.map((option) => ({
      ...option,
      text: text.options[option.id] ?? option.text,
    })),
  };
}

export function savedQuestionLanguage(): QuestionLanguage {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    // Storage can be blocked; English is the default.
    return 'en';
  }
}

/** "My language" is remembered on the device; "See in English" is one question. */
export function useQuestionLanguage(question: ClientMockQuestion | undefined) {
  const [language, setLanguage] = useState<QuestionLanguage>('en');
  const [englishFor, setEnglishFor] = useState<string | null>(null);

  useEffect(() => {
    setLanguage(savedQuestionLanguage());
  }, []);

  const translated = language === 'hi' && Boolean(question?.translations?.hi);
  const peeking = translated && englishFor === question?.id;
  return {
    language,
    chooseLanguage(next: QuestionLanguage) {
      setLanguage(next);
      setEnglishFor(null);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Not remembered, but still applied now.
      }
    },
    translated,
    peeking,
    toggleEnglish: () => setEnglishFor(peeking ? null : (question?.id ?? null)),
    shown: question && questionInLanguage(question, peeking ? 'en' : language),
    shownLanguage: translated && !peeking ? 'hi' : 'en',
  };
}
