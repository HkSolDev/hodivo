export interface PracticePassage {
  id: string;
  title: string;
  text: string;
  language?: 'hi';
}

import { HINDI_EXAM_LETTER, HINDI_EXAM_TEXT } from './exam-contract';

const endpoint = '/api/typing/practice-passage';
const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const passageCache = new Map<
  string,
  { value: PracticePassage | null; cachedAt: number }
>();
const catalogueCache = new Map<
  string,
  {
    value: {
      passages: Pick<PracticePassage, 'id' | 'title'>[];
      nextCursor: string | null;
    };
    cachedAt: number;
  }
>();

export async function loadPracticePassage(
  signal: AbortSignal,
  passageId?: string,
): Promise<PracticePassage | null> {
  const path = passageId
    ? `${endpoint}s/${encodeURIComponent(passageId)}`
    : endpoint;
  if (typeof window !== 'undefined') {
    const cached = passageCache.get(path);
    if (cached && Date.now() - cached.cachedAt < CLIENT_CACHE_TTL_MS) {
      return cached.value;
    }
  }
  const response = await fetch(path, { cache: 'no-store', signal });
  if (passageId && response.status === 404) return null;
  if (!response.ok) throw new Error('Practice passage request failed.');

  const payload: unknown = await response.json();
  if (!isRecord(payload) || !hasOnlyKeys(payload, ['passage'])) {
    throw new Error('Practice passage response was invalid.');
  }
  if (payload.passage === null) return null;
  if (
    !isRecord(payload.passage) ||
    !hasOnlyKeys(
      payload.passage,
      payload.passage.language === 'hi'
        ? ['id', 'title', 'text', 'language']
        : ['id', 'title', 'text'],
    )
  ) {
    throw new Error('Practice passage response was invalid.');
  }
  const { id, title, text, language } = payload.passage;
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    id.length > 128 ||
    typeof title !== 'string' ||
    title.length === 0 ||
    Array.from(title).length > 200 ||
    typeof text !== 'string' ||
    !isSupportedPassageText(text, language === 'hi')
  ) {
    throw new Error('Practice passage response was invalid.');
  }
  const result =
    language === 'hi'
      ? ({ id, title, text, language } as PracticePassage)
      : ({ id, title, text } as PracticePassage);
  if (typeof window !== 'undefined') {
    passageCache.set(path, { value: result, cachedAt: Date.now() });
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => key in value);
}

function isSupportedPassageText(value: string, hindi: boolean): boolean {
  return (
    value.length >= 1 &&
    value.length <= 50_000 &&
    (hindi
      ? HINDI_EXAM_TEXT.test(value) && HINDI_EXAM_LETTER.test(value)
      : /^[\t\n -~]+$/.test(value) && /[!-~]/.test(value))
  );
}

export async function loadPracticeCatalogue(
  signal: AbortSignal,
  cursor?: string,
  language?: 'en' | 'hi',
) {
  const query = new URLSearchParams();
  if (cursor) query.set('cursor', cursor);
  if (language) query.set('language', language);
  const url = `${endpoint}s${query.size ? `?${query}` : ''}`;
  if (typeof window !== 'undefined') {
    const cached = catalogueCache.get(url);
    if (cached && Date.now() - cached.cachedAt < CLIENT_CACHE_TTL_MS) {
      return cached.value;
    }
  }
  const response = await fetch(url, {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw new Error('Practice catalogue request failed.');
  const payload: unknown = await response.json();
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.passages) ||
    !payload.passages.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.id === 'string' &&
        typeof item.title === 'string',
    ) ||
    (payload.nextCursor !== null && typeof payload.nextCursor !== 'string')
  ) {
    throw new Error('Practice catalogue response was invalid.');
  }
  const result = {
    passages: payload.passages as Pick<PracticePassage, 'id' | 'title'>[],
    nextCursor: payload.nextCursor,
  };
  if (typeof window !== 'undefined') {
    catalogueCache.set(url, { value: result, cachedAt: Date.now() });
  }
  return result;
}
