import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { DigestItem } from '../src/email-digest/digest-items.js';
import { runDigest } from '../src/email-digest/sender/run-digest.js';
import { openSendRecord } from '../src/email-digest/sender/send-record.js';
import {
  FALLBACK,
  isSafeWording,
  writeWording,
} from '../src/email-digest/sender/write-email.js';
import type { EmailMessage } from '../src/lib/notification-provider.js';

const job = (id: string, closingDate = '2027-01-20'): DigestItem => ({
  type: 'JOB',
  id,
  title: `Job ${id}`,
  url: `https://hodivo.app/jobs/${id}`,
  publishedAt: null,
  closingDate,
  postIds: [id],
});

function setup(items: DigestItem[], trackedPostIds: string[] = []) {
  const record = openSendRecord(
    join(mkdtempSync(join(tmpdir(), 'digest-test-')), 'record.sqlite'),
  );
  const mail: EmailMessage[] = [];
  const run = (
    now: string,
    options: Partial<Parameters<typeof runDigest>[0]> = {},
  ) =>
    runDigest({
      mode: 'send',
      testTo: null,
      record,
      apiUrl: 'https://api.example.test',
      token: 'fictional',
      launchDate: '2026-12-01',
      from: 'Hodivo <updates@example.test>',
      now: new Date(now),
      write: async () => FALLBACK,
      send: async (email) => {
        mail.push(email);
        return { ok: true, provider: 'brevo', messageId: 'm' };
      },
      fetchFn: async () =>
        Response.json({
          items,
          users: [
            {
              userId: 'u1',
              email: 'fictional@example.test',
              name: 'Asha',
              trackedPostIds,
            },
          ],
          nextCursor: null,
        }),
      ...options,
    });
  return { run, mail, record };
}

const MORNING = '2026-12-27T02:30:00Z';
const EVENING = '2026-12-27T13:30:00Z';

test('nothing is sent twice, in the same slot or the next', async () => {
  const items = Array.from({ length: 10 }, (_, n) => job(`j${n}`));
  const { run, mail } = setup(items);
  await run(MORNING);
  await run(MORNING);
  assert.equal(mail.length, 1);
  assert.equal(new Set(mail[0].text.match(/\/jobs\/j\d/g)).size, 8);
  await run(EVENING);
  assert.equal(new Set(mail[1].text.match(/\/jobs\/j\d/g)).size, 2);
  const third = await run('2026-12-28T02:30:00Z');
  assert.equal(third.nothingNew, 1);
});

test('a saved job is mentioned only when it is closing, once', async () => {
  const { run, mail } = setup([job('saved', '2026-12-29')], ['saved']);
  await run(MORNING);
  assert.match(mail[0].text, /\[APPLY BY 29 DEC\] Job saved/);
  await run(EVENING);
  assert.equal(mail.length, 1);
});

test('a definite failure is retried; an unsure one is not', async () => {
  const failed = setup([job('a')]);
  await failed.run(MORNING, {
    send: async () => ({ ok: false, kind: 'error', reason: 'x' }),
  });
  await failed.run(EVENING);
  assert.equal(failed.mail.length, 1);

  const unsure = setup([job('a')]);
  await unsure.run(MORNING, {
    send: async () => ({ ok: false, kind: 'ambiguous', reason: 'x' }),
  });
  await unsure.run(EVENING);
  assert.equal(unsure.mail.length, 0);
});

test('a later failure does not release an earlier unsure email', async () => {
  const items = [job('a')];
  const { run, mail } = setup(items);
  await run(MORNING, {
    send: async () => ({ ok: false, kind: 'ambiguous', reason: 'x' }),
  });
  items.push(job('b'));
  await run(EVENING, {
    send: async () => ({ ok: false, kind: 'error', reason: 'x' }),
  });
  await run('2026-12-28T02:30:00Z');
  assert.equal(mail.length, 1);
  assert.match(mail[0].text, /Job b/);
  assert.doesNotMatch(mail[0].text, /Job a/);
});

test('dry run sends nothing; test mode goes only to the given address', async () => {
  const { run, mail } = setup([job('a')]);
  await run(MORNING, { mode: 'dry' });
  assert.equal(mail.length, 0);
  await run(MORNING, { mode: 'test', testTo: 'owner@example.test' });
  assert.deepEqual(
    mail.map((m) => m.to),
    ['owner@example.test'],
  );
  await run(MORNING);
  assert.equal(mail.length, 2);
});

test('a thrown send error counts as unsure, not lost or resent', async () => {
  const { run, mail } = setup([job('a')]);
  const result = await run(MORNING, {
    send: async () => {
      throw new Error('network');
    },
  });
  assert.equal(result.unsure, 1);
  await run(EVENING);
  assert.equal(mail.length, 0);
});

test('invented numbers and links are refused', async () => {
  const titles = ['Clerk recruitment 2027'];
  const wording = (subject: string) => ({ ...FALLBACK, subject });
  assert.ok(isSafeWording(wording('Clerk recruitment 2027'), titles));
  assert.ok(!isSafeWording(wording('500 new posts'), titles));
  assert.ok(!isSafeWording(wording('See www.example.test'), titles));
  const rejected = await writeWording(titles, async (_agent, prompt) =>
    prompt.startsWith('Write')
      ? '{"subject":"Clerk jobs","preview":"New.","headline":"new","intro":"New."}'
      : '{"ok":false}',
  );
  assert.deepEqual(rejected, FALLBACK);
});
