// What YouTube says about one video. Untrusted, like everything sent to us.
import { readObject } from './read-object.js';

export const VIDEO_ACCEPTED = new Set(
  `youtubeId title channelTitle thumbnailUrl language durationSeconds`.split(
    /\s+/,
  ),
);

// Only YouTube's own image host, so a thumbnail cannot point anywhere else.
const THUMBNAIL = /^https:\/\/i\.ytimg\.com\/[\w./-]+$/;

// accepted widens when the video sits in a stage and carries why and tier.
export function readVideo(
  input: unknown,
  accepted: ReadonlySet<string>,
  at: string,
  errors: string[],
) {
  const object = readObject(input, accepted, at, errors);
  const { read } = object;
  const youtubeId = read.text('youtubeId', 11);
  const thumbnailUrl = read.text('thumbnailUrl', 500);
  const seconds = read.amount('durationSeconds');
  if (youtubeId && !/^[\w-]{11}$/.test(youtubeId)) {
    errors.push(`${at}youtubeId`);
  }
  if (thumbnailUrl && !THUMBNAIL.test(thumbnailUrl)) {
    errors.push(`${at}thumbnailUrl`);
  }
  if (seconds !== null && (!Number.isInteger(seconds) || seconds > 86_400)) {
    errors.push(`${at}durationSeconds`);
  }
  const video = object.finish(
    {
      youtubeId,
      title: read.text('title'),
      channelTitle: read.text('channelTitle'),
      thumbnailUrl,
      language: read.text('language', 35),
      durationSeconds: seconds,
    },
    ['language', 'durationSeconds'],
  );
  return { object, video };
}

type Draft = ReturnType<typeof readVideo>['video'];
type Optional = 'language' | 'durationSeconds';

export type ParsedCorporateVideo = {
  [K in Exclude<keyof Draft, Optional>]: NonNullable<Draft[K]>;
} & Pick<Draft, Optional>;

export function parseCorporateVideo(
  input: unknown,
): { ok: true; value: ParsedCorporateVideo } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const { video } = readVideo(input, VIDEO_ACCEPTED, '', errors);
  return errors.length
    ? { ok: false, errors: [...new Set(errors)] }
    : { ok: true, value: video as ParsedCorporateVideo };
}
