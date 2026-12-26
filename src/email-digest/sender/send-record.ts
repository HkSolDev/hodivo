import { DatabaseSync } from 'node:sqlite';

export type Slot = { date: string; slot: 'MORNING' | 'EVENING' };
/** CLOSING is kept apart so a job can be announced once and reminded once. */
export type SentKey = { type: string; id: string; reason: 'NEW' | 'CLOSING' };

const MAX_ATTEMPTS = 3;

/** Who got what. A row is written before sending, so a crash cannot send twice. */
export function openSendRecord(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS item (
      type TEXT, id TEXT, title TEXT, url TEXT, closing_date TEXT, first_seen_at TEXT,
      PRIMARY KEY (type, id));
    CREATE TABLE IF NOT EXISTS sent (
      user_id TEXT, type TEXT, id TEXT, reason TEXT, send_date TEXT, slot TEXT,
      status TEXT, attempts INTEGER, provider TEXT, sent_at TEXT,
      PRIMARY KEY (user_id, type, id, reason));
  `);

  return {
    rememberItems(
      items: {
        type: string;
        id: string;
        title: string;
        url: string;
        closingDate: string | null;
      }[],
      now: Date,
    ) {
      const insert = db.prepare(
        `INSERT INTO item VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (type, id) DO UPDATE SET title = excluded.title,
           url = excluded.url, closing_date = excluded.closing_date`,
      );
      for (const item of items) {
        insert.run(
          item.type,
          item.id,
          item.title,
          item.url,
          item.closingDate,
          now.toISOString(),
        );
      }
    },

    /** Keys this person must not get again: sent, maybe sent, or failed too often. */
    handled(userId: string): Set<string> {
      const rows = db
        .prepare(
          `SELECT type, id, reason FROM sent
           WHERE user_id = ? AND (status != 'FAILED' OR attempts >= ${MAX_ATTEMPTS})`,
        )
        .all(userId) as SentKey[];
      return new Set(rows.map(keyOf));
    },

    mailedInSlot(userId: string, { date, slot }: Slot): boolean {
      return Boolean(
        db
          .prepare(
            `SELECT 1 FROM sent WHERE user_id = ? AND send_date = ? AND slot = ?
             AND status != 'FAILED' LIMIT 1`,
          )
          .get(userId, date, slot),
      );
    },

    lastSentAt(userId: string): string {
      const row = db
        .prepare(
          `SELECT MAX(sent_at) AS at FROM sent WHERE user_id = ? AND status = 'SENT'`,
        )
        .get(userId) as { at: string | null };
      return row.at ?? '';
    },

    claim(userId: string, keys: SentKey[], { date, slot }: Slot) {
      const upsert = db.prepare(
        `INSERT INTO sent VALUES (?, ?, ?, ?, ?, ?, 'CLAIMED', 1, NULL, NULL)
         ON CONFLICT (user_id, type, id, reason) DO UPDATE SET status = 'CLAIMED',
           attempts = attempts + 1, send_date = excluded.send_date, slot = excluded.slot`,
      );
      for (const key of keys) {
        upsert.run(userId, key.type, key.id, key.reason, date, slot);
      }
    },

    /** Settles only this slot's rows, so an earlier unsure send stays claimed. */
    finish(
      userId: string,
      { date, slot }: Slot,
      status: 'SENT' | 'FAILED',
      provider: string | null,
      now: Date,
    ) {
      db.prepare(
        `UPDATE sent SET status = ?, provider = ?, sent_at = ?
         WHERE user_id = ? AND send_date = ? AND slot = ? AND status = 'CLAIMED'`,
      ).run(status, provider, now.toISOString(), userId, date, slot);
    },

    close: () => db.close(),
  };
}

export const keyOf = (key: SentKey) => `${key.type}:${key.id}:${key.reason}`;

// Kept referenced: a garbage-collected connection would drop the lock mid-run.
const locks: DatabaseSync[] = [];

/** Held until the process ends, even if it crashes. Returns false if another run has it. */
export function takeRunLock(path: string): boolean {
  const db = new DatabaseSync(path);
  try {
    db.exec('BEGIN EXCLUSIVE');
    locks.push(db);
    return true;
  } catch {
    db.close();
    return false;
  }
}
