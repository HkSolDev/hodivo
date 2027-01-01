import { createHash } from 'node:crypto';
import { cleanMockQuestionText } from './mock-question-text.js';

export const TRANSLATION_LANGUAGES = ['hi'] as const;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number];

export interface QuestionText {
  prompt: string;
  /** Option text by option id. */
  options: Record<string, string>;
}

export type QuestionTranslations = Partial<
  Record<TranslationLanguage, QuestionText>
>;

/**
 * Fingerprint of the English a translation was made from, so a later change to
 * the question hides the old translation instead of showing it.
 */
export function englishHash(english: QuestionText): string {
  const parts = [
    cleanMockQuestionText(english.prompt),
    ...Object.keys(english.options)
      .sort()
      .map((id) => [id, cleanMockQuestionText(english.options[id])]),
  ];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

export function optionTexts(options: unknown): Record<string, string> {
  return Object.fromEntries(
    (options as { id: string; text: string }[]).map((o) => [o.id, o.text]),
  );
}

/** The stored translations that still match the English. */
export function freshTranslations(row: {
  prompt: string;
  options: unknown;
  translations?: unknown;
}): QuestionTranslations | undefined {
  if (!row.translations) return undefined;
  const stored = row.translations as Partial<
    Record<TranslationLanguage, QuestionText & { sourceHash: string }>
  >;
  const hash = englishHash({
    prompt: row.prompt,
    options: optionTexts(row.options),
  });
  const fresh: QuestionTranslations = {};
  for (const language of TRANSLATION_LANGUAGES) {
    const entry = stored[language];
    if (entry?.sourceHash === hash) {
      fresh[language] = { prompt: entry.prompt, options: entry.options };
    }
  }
  return Object.keys(fresh).length ? fresh : undefined;
}
