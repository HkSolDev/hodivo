import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import {
  englishHash,
  optionTexts,
  TRANSLATION_LANGUAGES,
  type QuestionText,
  type TranslationLanguage,
} from './mock-translations.js';
import { stripTexEscapes } from './mock-question-text.js';

const MAX_QUESTIONS = 300;

export interface TranslationImportPayload {
  language: TranslationLanguage;
  questions: (QuestionText & { id: string; sourceHash: string })[];
}

export class TranslationValidationError extends Error {}

const isText = (value: unknown): value is string => typeof value === 'string';

export function validateTranslationPayload(
  body: unknown,
): TranslationImportPayload {
  const { language, questions } = (body ?? {}) as TranslationImportPayload;
  if (!TRANSLATION_LANGUAGES.includes(language)) {
    throw new TranslationValidationError('Unknown language.');
  }
  if (
    !Array.isArray(questions) ||
    !questions.length ||
    questions.length > MAX_QUESTIONS
  ) {
    throw new TranslationValidationError(
      `Send 1 to ${MAX_QUESTIONS} questions.`,
    );
  }
  for (const q of questions) {
    if (
      !isText(q?.id) ||
      !isText(q.sourceHash) ||
      !isText(q.prompt) ||
      !q.prompt.trim() ||
      !q.options ||
      typeof q.options !== 'object' ||
      Array.isArray(q.options) ||
      !Object.values(q.options).every(isText)
    ) {
      throw new TranslationValidationError(`Bad question: ${String(q?.id)}`);
    }
  }
  return { language, questions };
}

/**
 * Saves one language. A question is refused, and listed, when it is missing,
 * its English has changed, or its options do not match the English ones.
 */
export async function importTranslations(
  database: PrismaClient,
  { language, questions }: TranslationImportPayload,
) {
  const rows = await database.mockQuestion.findMany({
    where: { id: { in: questions.map((q) => q.id) } },
    select: { id: true, prompt: true, options: true, translations: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const rejected: { id: string; reason: string }[] = [];
  let saved = 0;
  for (const q of questions) {
    const row = byId.get(q.id);
    const english = row && optionTexts(row.options);
    const reason = !row
      ? 'not found'
      : englishHash({ prompt: row.prompt, options: english! }) !== q.sourceHash
        ? 'English has changed'
        : Object.keys(q.options).sort().join() !==
              Object.keys(english!).sort().join() ||
            Object.entries(english!).some(
              ([id, text]) => text.trim() && !q.options[id].trim(),
            )
          ? 'options do not match'
          : null;
    if (reason) {
      rejected.push({ id: q.id, reason });
      continue;
    }
    await database.mockQuestion.update({
      where: { id: q.id },
      data: {
        translations: {
          ...(row!.translations as Prisma.JsonObject | null),
          [language]: {
            prompt: stripTexEscapes(q.prompt),
            options: Object.fromEntries(
              Object.entries(q.options).map(([id, text]) => [
                id,
                stripTexEscapes(text),
              ]),
            ),
            sourceHash: q.sourceHash,
          },
        },
      },
    });
    saved += 1;
  }
  return { saved, rejected };
}
