// Shared constants and formatting for corporate Prepare pages.
import type { CorporateTier } from './types.js';

export const DONE_KEY = 'hodivo_corp_done';

export const TIER_LABELS: Record<CorporateTier, string> = {
  START: 'Start here',
  CORE: 'Core',
  DEEP: 'Deep dive',
};

export const roleIdFromSlug = (slug: string) =>
  slug.slice(slug.lastIndexOf('-') + 1);

export const stageDoneKey = (roleId: string, stageKey: string) =>
  `${roleId}:${stageKey}`;

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export function durationText(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(secs)}`
    : `${minutes}:${pad(secs)}`;
}
