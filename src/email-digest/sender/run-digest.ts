import { createHash } from 'node:crypto';
import type {
  EmailMessage,
  SendFallbackResult,
} from '../../lib/notification-provider.js';
import type { DigestItem } from '../digest-items.js';
import type { DigestUser } from '../digest-users.js';
import { renderEmail, shortDate } from './email-template.js';
import { pickItems, toolOfTheDay } from './pick-items.js';
import { keyOf, type Slot, type openSendRecord } from './send-record.js';
import type { Wording } from './write-email.js';

const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3_600_000;
const GIVE_UP_AFTER = 3;

export function slotFor(now: Date): Slot {
  const ist = new Date(now.getTime() + IST_MS).toISOString();
  return {
    date: ist.slice(0, 10),
    slot: Number(ist.slice(11, 13)) < 14 ? 'MORNING' : 'EVENING',
  };
}

async function fetchDigest(
  apiUrl: string,
  token: string,
  since: Date,
  fetchFn: typeof fetch,
) {
  let cursor: string | null = null;
  let items: DigestItem[] = [];
  const users: DigestUser[] = [];
  do {
    const url = new URL('/api/admin/email-digest', apiUrl);
    url.searchParams.set('since', since.toISOString());
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await fetchFn(url, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Digest route: ${response.status}`);
    const page = (await response.json()) as {
      items: DigestItem[];
      users: DigestUser[];
      nextCursor: string | null;
    };
    items = page.items;
    users.push(...page.users);
    cursor = page.nextCursor;
  } while (cursor);
  return { items, users };
}

export async function runDigest(options: {
  mode: 'dry' | 'test' | 'send';
  testTo: string | null;
  record: ReturnType<typeof openSendRecord>;
  apiUrl: string;
  token: string;
  launchDate: string;
  from: string;
  now: Date;
  write: (titles: string[]) => Promise<Wording>;
  send: (email: EmailMessage) => Promise<SendFallbackResult>;
  fetchFn?: typeof fetch;
}) {
  const { mode, record, now } = options;
  const slot = slotFor(now);
  // Never before launch day, and never more than two weeks back.
  const since = new Date(
    Math.max(Date.parse(options.launchDate), now.getTime() - 14 * DAY_MS),
  );
  const { items, users } = await fetchDigest(
    options.apiUrl,
    options.token,
    since,
    options.fetchFn ?? fetch,
  );
  record.rememberItems(items, now);

  // People mailed longest ago go first, so a daily limit never skips the same ones.
  const queue =
    mode === 'test'
      ? [
          {
            userId: 'test',
            email: options.testTo!,
            name: '',
            trackedPostIds: [],
          },
        ]
      : [...users].sort((a, b) =>
          record
            .lastSentAt(a.userId)
            .localeCompare(record.lastSentAt(b.userId)),
        );

  const wordings = new Map<string, Wording>();
  const totals = { sent: 0, failed: 0, unsure: 0, nothingNew: 0 };
  let failuresInARow = 0;
  for (const user of queue) {
    if (mode !== 'test' && record.mailedInSlot(user.userId, slot)) continue;
    const picked = pickItems(
      items,
      user.trackedPostIds,
      mode === 'test' ? new Set() : record.handled(user.userId),
      slot.date,
    );
    if (!picked) {
      totals.nothingNew += 1;
      continue;
    }
    if (mode === 'dry') {
      totals.sent += 1;
      continue;
    }

    const titles = picked.updates.map((item) =>
      item.closingDate
        ? `${item.title} (apply by ${shortDate(item.closingDate)})`
        : item.title,
    );
    const cacheKey = titles.join('\n');
    const wording = wordings.get(cacheKey) ?? (await options.write(titles));
    wordings.set(cacheKey, wording);

    const siteUrl = new URL(picked.updates[0].url).origin;
    const body = renderEmail({
      name: user.name,
      wording,
      updates: picked.updates,
      siteUrl,
      today: slot.date,
      alsoTry: picked.promoted.length
        ? picked.promoted
        : [toolOfTheDay(slot.date, siteUrl)],
    });
    const keys = [...picked.updates, ...picked.promoted].map((item) => ({
      type: item.type,
      id: item.id,
      reason: item.reason,
    }));
    if (mode === 'send') record.claim(user.userId, keys, slot);

    const email: EmailMessage = {
      deliveryId: createHash('sha256')
        .update(
          // A repeated test must not be swallowed as a duplicate by the provider.
          `${user.userId}|${keys.map(keyOf).join()}|${slot.date}|${mode === 'test' ? now.getTime() : ''}`,
        )
        .digest('hex')
        .slice(0, 32),
      from: options.from,
      to: user.email,
      subject: wording.subject,
      ...body,
    };
    // A thrown error may come after the provider accepted it, so it counts as unsure.
    const result = await options.send(email).catch((): SendFallbackResult => ({
      ok: false,
      kind: 'ambiguous',
      reason: 'send threw',
    }));

    if (result.ok) {
      totals.sent += 1;
      failuresInARow = 0;
      if (mode === 'send') {
        record.finish(user.userId, slot, 'SENT', result.provider, now);
      }
    } else if (result.kind === 'ambiguous') {
      // It may have gone out, so the rows stay claimed and are not sent again.
      totals.unsure += 1;
      failuresInARow += 1;
      // A provider that is down must not use up everyone's items.
      if (failuresInARow >= GIVE_UP_AFTER) break;
    } else {
      totals.failed += 1;
      failuresInARow += 1;
      if (mode === 'send')
        record.finish(user.userId, slot, 'FAILED', null, now);
      // Out of quota or wrongly set up: stop rather than fail everyone.
      if (
        result.kind === 'no_available_provider' ||
        failuresInARow >= GIVE_UP_AFTER
      ) {
        break;
      }
    }
  }
  return totals;
}
