// Entrance check for preparation videos. Same stance as for jobs: untrusted.
import { FIELDS } from './fields.js';
import { fieldReader } from './read-fields.js';
import { roleKey } from './role-key.js';

const STAGES = [
  'SCREENING',
  'SKILLS_TEST',
  'INTERVIEW',
  'FINAL_ROUND',
] as const;

export const VIDEO_ACCEPTED = new Set(
  `field role stage youtubeId title channelTitle thumbnailUrl language
  durationSeconds`.split(/\s+/),
);

// Only YouTube's own image host, so a thumbnail cannot point anywhere else.
const isThumbnail = (value: string) =>
  /^https:\/\/i\.ytimg\.com\/[\w./-]+$/.test(value);

function readVideo(input: Record<string, unknown>, errors: string[]) {
  const read = fieldReader(input, errors);
  return {
    field: read.oneOf('field', FIELDS),
    role: read.text('role'),
    stage: read.oneOf('stage', STAGES),
    youtubeId: read.text('youtubeId', 11),
    title: read.text('title'),
    channelTitle: read.text('channelTitle'),
    thumbnailUrl: read.text('thumbnailUrl', 500),
    language: read.text('language', 35),
    durationSeconds: read.amount('durationSeconds'),
  };
}

type Draft = ReturnType<typeof readVideo>;
type Optional = 'language' | 'durationSeconds';

export type ParsedCorporateVideo = {
  [K in Exclude<keyof Draft, Optional>]: NonNullable<Draft[K]>;
} & Pick<Draft, Optional>;

export function parseCorporateVideo(
  input: unknown,
): { ok: true; value: ParsedCorporateVideo } | { ok: false; errors: string[] } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: ['body'] };
  }
  const errors = Object.keys(input).filter((key) => !VIDEO_ACCEPTED.has(key));
  const video = readVideo(input as Record<string, unknown>, errors);

  for (const [key, value] of Object.entries(video)) {
    if (value === null && key !== 'language' && key !== 'durationSeconds') {
      errors.push(key);
    }
  }
  if (video.role && !roleKey(video.role)) errors.push('role');
  if (video.youtubeId && !/^[\w-]{11}$/.test(video.youtubeId)) {
    errors.push('youtubeId');
  }
  if (video.thumbnailUrl && !isThumbnail(video.thumbnailUrl)) {
    errors.push('thumbnailUrl');
  }
  if (
    video.durationSeconds !== null &&
    (!Number.isInteger(video.durationSeconds) || video.durationSeconds > 86_400)
  ) {
    errors.push('durationSeconds');
  }

  return errors.length
    ? { ok: false, errors: [...new Set(errors)] }
    : { ok: true, value: video as ParsedCorporateVideo };
}
