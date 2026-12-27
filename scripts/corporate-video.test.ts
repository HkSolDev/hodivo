import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  VIDEO_ACCEPTED,
  parseCorporateVideo,
} from '../src/lib/corporate-jobs/parse-video.js';
import { roleKey } from '../src/lib/corporate-jobs/role-key.js';
import { syncCorporateRole } from '../src/lib/corporate-jobs/sync-role.js';

const valid = {
  field: 'SOFTWARE',
  role: 'Frontend Developer',
  stage: 'INTERVIEW',
  youtubeId: 'dQw4w9WgXcQ',
  title: 'Frontend interview questions',
  channelTitle: 'Example Channel',
  thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
};

await test('one role has one key however it is typed', () => {
  const key = roleKey('Frontend Developer');
  for (const name of ['front-end developer', ' FrontEnd  Developer ']) {
    assert.equal(roleKey(name), key, name);
  }
  assert.notEqual(roleKey('C++ Developer'), roleKey('C# Developer'));
  assert.notEqual(roleKey('C++ Developer'), roleKey('C Developer'));
});

await test('accepts a video and refuses anything off', () => {
  assert.ok(parseCorporateVideo(valid).ok);
  const bad: object[] = [
    { role: null },
    { role: '---' },
    { stage: 'HR' },
    { field: 'IT' },
    { youtubeId: 'short' },
    { title: null },
    { thumbnailUrl: 'https://evil.example/x.jpg' },
    { thumbnailUrl: 'https://i.ytimg.com.evil.example/x.jpg' },
    { durationSeconds: 1.5 },
    { hiddenAt: null },
  ];
  for (const overrides of bad) {
    const result = parseCorporateVideo({ ...valid, ...overrides });
    assert.equal(result.ok, false, JSON.stringify(overrides));
  }
});

await test('copying a role to the read database never removes a video', async () => {
  const calls: string[] = [];
  const log = (name: string) => async () => calls.push(name);
  const master = {
    corporateRole: {
      findUnique: async () => ({ id: 'r1', videos: [{ id: 'v1' }] }),
    },
  };
  // No delete functions exist here, so a delete would throw.
  const tx = {
    $executeRaw: log('lock'),
    corporateRole: { createMany: log('role') },
    corporatePrepVideo: { upsert: log('video') },
  };
  const slave = {
    $transaction: async (run: (t: typeof tx) => unknown) => run(tx),
  };
  await syncCorporateRole('r1', master as never, slave as never);
  assert.deepEqual(calls, ['lock', 'role', 'video']);
});

await test('the instruction for videos names every accepted field', () => {
  const doc = readFileSync('docs/CORPORATE_JOBS_COLLECTION.md', 'utf8');
  const part = doc.slice(doc.indexOf('## Preparation videos'));
  for (const name of VIDEO_ACCEPTED) {
    assert.ok(part.includes(`\`${name}\``), name);
  }
});

await test('vowel marks keep different names apart', () => {
  assert.notEqual(roleKey('कल'), roleKey('काल'));
  assert.equal(roleKey('Développeur'), roleKey('De\u0301veloppeur'));
});
