import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaClient } from '../generated/prisma/index.js';
import { listRolePaths } from '../src/lib/corporate-jobs/list-role-paths.js';

await test('returns each role with its whole ordered learning path and no ids', async () => {
  let received: unknown;
  const refreshedAt = new Date('2026-12-20T10:00:00.000Z');
  const roles = await listRolePaths({
    corporateRole: {
      findMany: async (args: unknown) => {
        received = args;
        return [
          {
            id: 'role-1',
            field: 'SOFTWARE',
            name: 'Frontend Developer',
            stages: [
              {
                id: 'stage-1',
                key: 'html-css',
                title: 'HTML and CSS',
                summary: 'Build pages that work on a phone.',
                whyItMatters: 'Every web page is made of these.',
                skills: ['Semantic HTML', 'Flexbox'],
                checkpoint: 'Clone a page in HTML and CSS.',
                videos: [
                  {
                    id: 'place-1',
                    why: 'Best first pass.',
                    tier: 'START',
                    video: {
                      id: 'video-1',
                      youtubeId: 'dQw4w9WgXcQ',
                      title: 'HTML in one hour',
                      channelTitle: 'Example Channel',
                      thumbnailUrl:
                        'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
                      language: 'en',
                      durationSeconds: 3600,
                      refreshedAt,
                      hiddenAt: new Date('2026-12-21T10:00:00.000Z'),
                    },
                  },
                ],
                links: [
                  {
                    id: 'link-1',
                    type: 'DOCS',
                    title: 'HTML elements',
                    source: 'MDN',
                    url: 'https://developer.mozilla.org/en-US/docs/Web/HTML',
                    why: 'The reference to keep open.',
                    tier: 'CORE',
                  },
                ],
              },
            ],
          },
        ];
      },
    },
  } as unknown as PrismaClient);

  assert.deepEqual(received, {
    select: {
      field: true,
      name: true,
      stages: {
        where: { retiredAt: null },
        orderBy: { position: 'asc' },
        select: {
          key: true,
          title: true,
          summary: true,
          whyItMatters: true,
          skills: true,
          checkpoint: true,
          videos: {
            where: { retiredAt: null },
            orderBy: { position: 'asc' },
            select: {
              why: true,
              tier: true,
              video: {
                select: {
                  youtubeId: true,
                  title: true,
                  channelTitle: true,
                  thumbnailUrl: true,
                  language: true,
                  durationSeconds: true,
                  refreshedAt: true,
                  hiddenAt: true,
                },
              },
            },
          },
          links: {
            where: { retiredAt: null },
            orderBy: { position: 'asc' },
            select: {
              type: true,
              title: true,
              source: true,
              url: true,
              why: true,
              tier: true,
            },
          },
        },
      },
    },
    orderBy: [{ field: 'asc' }, { name: 'asc' }],
  });

  assert.deepEqual(roles, [
    {
      field: 'SOFTWARE',
      name: 'Frontend Developer',
      stages: [
        {
          key: 'html-css',
          title: 'HTML and CSS',
          summary: 'Build pages that work on a phone.',
          whyItMatters: 'Every web page is made of these.',
          skills: ['Semantic HTML', 'Flexbox'],
          checkpoint: 'Clone a page in HTML and CSS.',
          videos: [
            {
              why: 'Best first pass.',
              tier: 'START',
              video: {
                youtubeId: 'dQw4w9WgXcQ',
                title: 'HTML in one hour',
                channelTitle: 'Example Channel',
                thumbnailUrl:
                  'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
                language: 'en',
                durationSeconds: 3600,
                refreshedAt,
                hidden: true,
              },
            },
          ],
          links: [
            {
              type: 'DOCS',
              title: 'HTML elements',
              source: 'MDN',
              url: 'https://developer.mozilla.org/en-US/docs/Web/HTML',
              why: 'The reference to keep open.',
              tier: 'CORE',
            },
          ],
        },
      ],
    },
  ]);
});

await test('marks a video not hidden when hiddenAt is null', async () => {
  const roles = await listRolePaths({
    corporateRole: {
      findMany: async () => [
        {
          field: 'SOFTWARE',
          name: 'Developer',
          stages: [
            {
              key: 'html-css',
              title: 'HTML and CSS',
              summary: 'Summary.',
              whyItMatters: 'Why.',
              skills: [],
              checkpoint: null,
              videos: [
                {
                  why: 'Why watch.',
                  tier: 'CORE',
                  video: {
                    youtubeId: 'dQw4w9WgXcQ',
                    title: 'HTML',
                    channelTitle: 'Channel',
                    thumbnailUrl:
                      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
                    language: null,
                    durationSeconds: null,
                    refreshedAt: new Date('2026-12-20T10:00:00.000Z'),
                    hiddenAt: null,
                  },
                },
              ],
              links: [],
            },
          ],
        },
      ],
    },
  } as unknown as PrismaClient);

  assert.equal(roles[0].stages[0].videos[0].video.hidden, false);
  assert.equal(roles[0].stages[0].checkpoint, null);
  assert.equal(roles[0].stages[0].videos[0].video.language, null);
  assert.equal(roles[0].stages[0].videos[0].video.durationSeconds, null);
});
