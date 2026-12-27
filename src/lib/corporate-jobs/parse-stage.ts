// One stage of a learning path: its text, its videos and its reading.
import { safeUrl } from './clean-url.js';
import { VIDEO_ACCEPTED, readVideo } from './parse-video.js';
import type { ParsedCorporateVideo } from './parse-video.js';
import { readObject } from './read-object.js';

const TIERS = ['START', 'CORE', 'DEEP'] as const;
const LINK_TYPES = ['COURSE', 'READ', 'REPO', 'DOCS'] as const;
const MAX_ITEMS = 20;

const PLACED_ACCEPTED = new Set([...VIDEO_ACCEPTED, 'why', 'tier']);
const LINK_ACCEPTED = new Set([
  'type',
  'title',
  'source',
  'url',
  'why',
  'tier',
]);
const STAGE_ACCEPTED = new Set(
  `key title summary whyItMatters skills checkpoint videos links`.split(/\s+/),
);

function readPlacedVideo(input: unknown, at: string, errors: string[]) {
  const { object, video } = readVideo(input, PLACED_ACCEPTED, at, errors);
  const placement = object.finish({
    why: object.read.text('why', 500),
    tier: object.read.oneOf('tier', TIERS),
  });
  return { ...video, ...placement };
}

function readLink(input: unknown, at: string, errors: string[]) {
  const object = readObject(input, LINK_ACCEPTED, at, errors);
  const { read } = object;
  // The address is part of a unique index, which holds about 2,700 bytes.
  const url = read.text('url', 600);
  if (url && !safeUrl(url)) errors.push(`${at}url`);
  return object.finish({
    type: read.oneOf('type', LINK_TYPES),
    title: read.text('title'),
    source: read.text('source'),
    url,
    why: read.text('why', 500),
    tier: read.oneOf('tier', TIERS),
  });
}

// Reads a list, refusing repeats of whatever key() picks out.
function readList<T>(
  input: unknown,
  at: string,
  errors: string[],
  read: (item: unknown, at: string, errors: string[]) => T,
  name: string,
  key: (item: T) => unknown,
): T[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > MAX_ITEMS) {
    errors.push(at.slice(0, -1));
    return [];
  }
  const seen = new Set<unknown>();
  return input.map((item, index) => {
    const result = read(item, `${at}${index}.`, errors);
    if (seen.has(key(result))) errors.push(`${at}${index}.${name}`);
    seen.add(key(result));
    return result;
  });
}

export function readStage(input: unknown, at: string, errors: string[]) {
  const object = readObject(input, STAGE_ACCEPTED, at, errors);
  const { read, value } = object;
  const key = read.text('key', 60);
  if (key && !/^[a-z0-9-]+$/.test(key)) errors.push(`${at}key`);
  const videos = readList(
    value.videos,
    `${at}videos.`,
    errors,
    readPlacedVideo,
    'youtubeId',
    (video) => video.youtubeId,
  );
  const links = readList(
    value.links,
    `${at}links.`,
    errors,
    readLink,
    'url',
    (link) => link.url,
  );
  // A stage with nothing to watch or read would be an empty page.
  if (!videos.length && !links.length) errors.push(`${at}videos`);
  // Read before finish(), which collects what was wrong up to that point.
  const skills = read.list('skills');
  const text = object.finish(
    {
      key,
      title: read.text('title'),
      summary: read.text('summary', 500),
      whyItMatters: read.text('whyItMatters', 1000),
      checkpoint: read.text('checkpoint', 1000),
    },
    ['checkpoint'],
  );
  return { ...text, skills, videos, links };
}

type Required<T, Optional extends keyof T = never> = {
  [K in Exclude<keyof T, Optional>]: NonNullable<T[K]>;
} & Pick<T, Optional>;

export type ParsedStage = Required<
  Omit<ReturnType<typeof readStage>, 'videos' | 'links'>,
  'checkpoint'
> & {
  videos: (ParsedCorporateVideo & {
    why: string;
    tier: (typeof TIERS)[number];
  })[];
  links: Required<ReturnType<typeof readLink>>[];
};
