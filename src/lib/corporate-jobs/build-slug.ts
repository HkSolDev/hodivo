import { randomUUID } from 'node:crypto';
import { slugifySegment } from '../job-slug.js';

// Readable words for people and search, plus a random tail so two equal names
// never collide. Built once when the row is created, so the URL never changes.
export function buildSlug(...words: (string | null)[]): string {
  const text = slugifySegment(words.filter(Boolean).join(' '), {
    maxLength: 70,
    fallback: 'job',
  });
  return `${text}-${randomUUID().slice(0, 8)}`;
}
