// Role pages are addressed by name and ID: readable, and no extra column.
import { slugifySegment } from '../job-slug.js';

const SAFE_SLUG = /^[a-z0-9-]{1,128}$/i;

export function isSafeSlug(value: unknown): value is string {
  return typeof value === 'string' && SAFE_SLUG.test(value);
}

export function roleSlug(role: { id: string; name: string }): string {
  const name = slugifySegment(role.name, { maxLength: 60, fallback: 'role' });
  return `${name}-${role.id}`;
}

export function idFromRoleSlug(slug: string): string | null {
  if (!isSafeSlug(slug)) return null;
  return slug.slice(slug.lastIndexOf('-') + 1) || null;
}
