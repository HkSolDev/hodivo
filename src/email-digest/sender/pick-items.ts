import type { DigestItem } from '../digest-items.js';
import { keyOf, type SentKey } from './send-record.js';

export type Picked = DigestItem & { reason: SentKey['reason']; mine: boolean };

const MAX_UPDATES = 8;
const MAX_PROMOTED = 2;
const DAY_MS = 86_400_000;

const TOOLS = [
  [
    'Fit your photo and signature to a form’s upload limit',
    '/tools/prepare-file',
  ],
  ['Practise a mock test', '/mock-tests'],
  ['Practise typing for your skill test', '/typing'],
  ['Solve previous year papers', '/papers'],
] as const;

/** Chooses one person's email. Returns null when there is nothing new to tell. */
export function pickItems(
  items: DigestItem[],
  trackedPostIds: string[],
  handled: Set<string>,
  today: string,
): { updates: Picked[]; promoted: Picked[] } | null {
  const tracked = new Set(trackedPostIds);
  const closingBy = new Date(Date.parse(today) + 3 * DAY_MS)
    .toISOString()
    .slice(0, 10);

  const ranked = items.flatMap((item) => {
    const mine = item.postIds.some((id) => tracked.has(id));
    const closing =
      mine &&
      item.type === 'JOB' &&
      item.closingDate !== null &&
      item.closingDate <= closingBy;
    // A saved job is not news to the person who saved it; only its closing is.
    if (item.type === 'JOB' && mine && !closing) return [];
    const reason = closing ? ('CLOSING' as const) : ('NEW' as const);
    if (handled.has(keyOf({ type: item.type, id: item.id, reason }))) return [];
    let rank = 4;
    if (item.type === 'EXAM_UPDATE' && mine) rank = 1;
    else if (closing) rank = 2;
    else if (item.type === 'JOB') rank = 3;
    return [{ ...item, reason, mine, rank }];
  });

  const byRank = (a: (typeof ranked)[number], b: (typeof ranked)[number]) =>
    a.rank - b.rank ||
    (a.closingDate ?? '9999').localeCompare(b.closingDate ?? '9999') ||
    Number(b.mine) - Number(a.mine);

  const updates = ranked
    .filter((item) => item.type === 'JOB' || item.type === 'EXAM_UPDATE')
    .sort(byRank)
    .slice(0, MAX_UPDATES);
  if (!updates.length) return null;

  const promoted = ranked
    .filter((item) => item.type === 'PAPER' || item.type === 'MOCK_TEST')
    .sort((a, b) => Number(b.mine) - Number(a.mine))
    .slice(0, MAX_PROMOTED);
  return { updates, promoted };
}

/** With no new paper or mock test, the site's tools take turns. */
export function toolOfTheDay(today: string, siteUrl: string) {
  const [title, path] = TOOLS[(Date.parse(today) / DAY_MS) % TOOLS.length];
  return { title, url: `${siteUrl}${path}` };
}
