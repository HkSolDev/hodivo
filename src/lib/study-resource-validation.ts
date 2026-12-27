import { isValidAsin } from './affiliate-recommendations.js';
import { ImportRequestError, isRecord } from './researched-jobs-validation.js';

const MAX_ITEMS = 50;

export type StudyRecommendationInput = {
  postId: string;
  title: string;
  asin: string | null;
  searchQuery: string | null;
  reason: string;
  position: number;
};

function text(value: unknown, field: string, maxLength: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > maxLength) {
    throw new ImportRequestError(
      400,
      `${field} is required (at most ${maxLength} characters).`,
    );
  }
  return trimmed;
}

export function extractStudyRecommendations(body: unknown): unknown[] {
  const items = isRecord(body) ? body.recommendations : null;
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) {
    throw new ImportRequestError(
      400,
      `recommendations must be a list of 1 to ${MAX_ITEMS} items.`,
    );
  }
  return items;
}

export function validateStudyRecommendation(
  item: unknown,
): StudyRecommendationInput {
  if (!isRecord(item)) {
    throw new ImportRequestError(400, 'Each item must be an object.');
  }
  const asin = item.asin ?? null;
  if (asin !== null && !isValidAsin(asin)) {
    throw new ImportRequestError(400, 'asin must be a valid Amazon ID.');
  }
  const position = item.position ?? 0;
  if (
    typeof position !== 'number' ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > 100
  ) {
    throw new ImportRequestError(400, 'position must be 0 to 100.');
  }
  return {
    postId: text(item.postId, 'postId', 64),
    title: text(item.title, 'title', 200),
    asin: asin === null ? null : asin.trim().toUpperCase(),
    searchQuery:
      asin === null ? text(item.searchQuery, 'searchQuery', 150) : null,
    reason: text(item.reason, 'reason', 300),
    position,
  };
}
