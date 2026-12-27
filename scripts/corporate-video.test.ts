import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { publishCorporateChanges } from '../src/lib/corporate-jobs/batch-route.js';
import { DEFAULT_OUTBOX_BATCH_LIMIT } from '../src/lib/sync-outbox.js';
import { parseRoadmap } from '../src/lib/corporate-jobs/parse-roadmap.js';
import {
  VIDEO_ACCEPTED,
  parseCorporateVideo,
} from '../src/lib/corporate-jobs/parse-video.js';
import { roleKey } from '../src/lib/corporate-jobs/role-key.js';
import { syncCorporateRole } from '../src/lib/corporate-jobs/sync-role.js';

const video = {
  youtubeId: 'dQw4w9WgXcQ',
  title: 'HTML in one hour',
  channelTitle: 'Example Channel',
  thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
};
const placed = { ...video, why: 'Best first pass.', tier: 'START' };
const link = {
  type: 'DOCS',
  title: 'HTML elements',
  source: 'MDN',
  url: 'https://developer.mozilla.org/en-US/docs/Web/HTML',
  why: 'The reference to keep open.',
  tier: 'CORE',
};
const stage = {
  key: 'html-css',
  title: 'HTML and CSS',
  summary: 'Build pages that work on a phone.',
  whyItMatters: 'Every web page is made of these.',
  skills: ['Semantic HTML', 'Flexbox'],
  videos: [placed],
  links: [link],
};
const roadmap = {
  field: 'SOFTWARE',
  role: 'Frontend Developer',
  stages: [stage],
};

await test('publishes every batch for a shared video and stops on a failed or stalled batch', async () => {
  for (const mode of ['success', 'partial', 'stalled', 'error']) {
    let pending = DEFAULT_OUTBOX_BATCH_LIMIT * 2 + 1;
    const batches: (readonly string[] | undefined)[] = [];
    await publishCorporateChanges({}, 'CORPORATE_ROLE', async (options) => {
      batches.push(options?.entityTypes);
      if (mode === 'error' || batches.length > 3)
        throw new Error('outbox unavailable');
      const selected = Math.min(pending, DEFAULT_OUTBOX_BATCH_LIMIT);
      const markedSent =
        mode === 'stalled' ? 0 : mode === 'partial' ? 1 : selected;
      pending -= markedSent;
      return {
        synced: mode !== 'partial',
        selected,
        markedSent,
        remainingPending: pending,
        distinctEntities: selected,
        distinctSources: 0,
        distinctExamPapers: 0,
        distinctRecruitmentUpdates: 0,
      };
    });
    assert.deepEqual(
      batches,
      Array(mode === 'success' ? 3 : 1).fill(['CORPORATE_ROLE']),
      mode,
    );
    if (mode === 'success') assert.equal(pending, 0);
  }
});

await test('one role has one key however it is typed', () => {
  const key = roleKey('Frontend Developer');
  for (const name of ['front-end developer', ' FrontEnd  Developer ']) {
    assert.equal(roleKey(name), key, name);
  }
  assert.notEqual(roleKey('C++ Developer'), roleKey('C# Developer'));
  assert.notEqual(roleKey('C++ Developer'), roleKey('C Developer'));
  assert.notEqual(roleKey('कल'), roleKey('काल'));
  assert.equal(roleKey('Développeur'), roleKey('De\u0301veloppeur'));
});

await test('a role has its own ordered stages with videos and reading', () => {
  const result = parseRoadmap({
    ...roadmap,
    stages: [stage, { ...stage, key: 'javascript', links: undefined }],
  });
  assert.ok(result.ok);
  const [first, second] = result.value.stages;
  assert.equal(first.videos[0].tier, 'START');
  assert.equal(first.links[0].type, 'DOCS');
  assert.deepEqual(second.links, []);
});

await test('one wrong part refuses the whole roadmap and says where', () => {
  const bad: [object, string][] = [
    [{ role: null }, 'role'],
    [{ stages: [] }, 'stages'],
    [{ stages: [stage, stage] }, 'stages.1.key'],
    [{ stages: [{ ...stage, key: 'Bad Key' }] }, 'stages.0.key'],
    [{ stages: [{ ...stage, videos: [], links: [] }] }, 'stages.0.videos'],
    [{ stages: [{ ...stage, extra: 1 }] }, 'stages.0.extra'],
    [
      { stages: [{ ...stage, videos: [{ ...placed, tier: 'BEST' }] }] },
      'stages.0.videos.0.tier',
    ],
    [
      { stages: [{ ...stage, videos: [placed, placed] }] },
      'stages.0.videos.1.youtubeId',
    ],
    [
      { stages: [{ ...stage, links: [{ ...link, url: 'http://x.example' }] }] },
      'stages.0.links.0.url',
    ],
  ];
  for (const [overrides, where] of bad) {
    const result = parseRoadmap({ ...roadmap, ...overrides });
    assert.ok(!result.ok, where);
    assert.ok(result.errors.includes(where), `${where}: ${result.errors}`);
  }
});

await test('accepts a refreshed video and refuses anything off', () => {
  assert.ok(parseCorporateVideo(video).ok);
  const bad: object[] = [
    { youtubeId: 'short' },
    { title: null },
    { thumbnailUrl: 'https://evil.example/x.jpg' },
    { thumbnailUrl: 'https://i.ytimg.com.evil.example/x.jpg' },
    { durationSeconds: 1.5 },
    { hiddenAt: null },
  ];
  for (const overrides of bad) {
    const result = parseCorporateVideo({ ...video, ...overrides });
    assert.equal(result.ok, false, JSON.stringify(overrides));
  }
});

await test('copying a role to the read database never deletes', async () => {
  const calls: string[] = [];
  const log = (name: string) => async () => calls.push(name);
  const master = {
    corporateRole: {
      findUnique: async () => ({
        id: 'r1',
        name: 'Developer',
        stages: [
          {
            id: 's1',
            videos: [{ id: 'p1', video: { id: 'v1' } }],
            links: [{ id: 'l1' }],
          },
        ],
      }),
    },
  };
  // No delete functions exist here, so a delete would throw.
  const tx = {
    $executeRaw: log('lock'),
    corporateRole: { findUnique: async () => null, createMany: log('role') },
    corporateRoleStage: { upsert: log('stage') },
    corporateVideo: { upsert: log('video') },
    corporateStageVideo: { upsert: log('placement') },
    corporateStageLink: { upsert: log('link') },
  };
  const slave = {
    $transaction: async (run: (t: typeof tx) => unknown) => run(tx),
  };
  await syncCorporateRole('r1', master as never, slave as never);
  assert.deepEqual(calls, [
    'lock',
    'role',
    'stage',
    'video',
    'placement',
    'link',
  ]);
});

await test('the instruction for videos names every accepted field', () => {
  const doc = readFileSync('docs/CORPORATE_JOBS_COLLECTION.md', 'utf8');
  const part = doc.slice(doc.indexOf('## Preparation videos'));
  const names = [
    ...VIDEO_ACCEPTED,
    ...Object.keys(roadmap),
    ...Object.keys(stage),
    ...Object.keys(link),
    'checkpoint',
    'why',
    'tier',
  ];
  for (const name of names) assert.ok(part.includes(`\`${name}\``), name);
});

await test('refuses a bad skills list and a link too long to index', () => {
  const bad = [
    { ...stage, skills: 'Flexbox' },
    {
      ...stage,
      links: [{ ...link, url: `https://x.example/${'é'.repeat(700)}` }],
    },
  ];
  for (const changed of bad) {
    assert.equal(parseRoadmap({ ...roadmap, stages: [changed] }).ok, false);
  }
});
