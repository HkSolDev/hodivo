// What publishing a course file would change, so the admin sees it first. The
// file replaces the whole catalogue: a course left out of it is deleted.
import { createHash } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/index.js';
import type {
  CatalogueChanges,
  CourseChange,
  CourseSummary,
} from '../../lib/prep/types.js';
import { catalogueRows, type GovernmentPrepFile } from './government-prep.js';

type Rows = ReturnType<typeof catalogueRows>;
type Track = Rows['tracks'][number];

export async function liveCatalogue(
  database: Prisma.TransactionClient,
): Promise<Rows> {
  const [tracks, subjects, topics, videos] = await Promise.all([
    database.governmentPrepTrack.findMany(),
    database.governmentPrepSubject.findMany(),
    database.governmentPrepTopic.findMany(),
    database.governmentPrepVideo.findMany(),
  ]);
  return { tracks, subjects, topics, videos };
}

// Every topic and video id starts with its course id.
const idsOf = (rows: { id: string }[], course: string) =>
  rows.map((row) => row.id).filter((id) => id.startsWith(`${course}/`));
const missingFrom = (list: string[], other: string[]) => {
  const known = new Set(other);
  return list.filter((id) => !known.has(id));
};

export function courseSummaries(rows: Rows): CourseSummary[] {
  return rows.tracks.map((track) => ({
    id: track.id,
    name: courseName(track),
    published: track.published,
    topics: idsOf(rows.topics, track.id).length,
    videos: idsOf(rows.videos, track.id).length,
  }));
}

function courseName({ names, family, exam, branch }: Track) {
  const labels = names as Record<string, string>;
  return [family, exam, branch]
    .flatMap((part) => (part ? [labels[part] ?? part] : []))
    .join(' ');
}

export function catalogueChanges(
  live: Rows,
  file: GovernmentPrepFile,
): CatalogueChanges {
  const next = catalogueRows(file);
  const before = new Map(live.tracks.map((track) => [track.id, track]));
  const after = new Map(next.tracks.map((track) => [track.id, track]));
  // Each thing that would disappear, so a confirmation covers exactly these.
  const lost: string[] = [];
  const courses = [...new Set([...after.keys(), ...before.keys()])].map(
    (id) => {
      const old = before.get(id);
      const now = after.get(id);
      const count = (kind: 'topics' | 'videos') => {
        const was = idsOf(live[kind], id);
        const is = idsOf(next[kind], id);
        const gone = missingFrom(was, is);
        lost.push(...gone);
        return [missingFrom(is, was).length, gone.length];
      };
      const [topicsAdded, topicsRemoved] = count('topics');
      const [videosAdded, videosRemoved] = count('videos');
      const status: CourseChange['status'] = !old
        ? 'new'
        : !now
          ? 'removed'
          : old.published === now.published
            ? 'kept'
            : now.published
              ? 'published'
              : 'unpublished';
      if (status === 'removed' || status === 'unpublished') lost.push(id);
      return {
        id,
        name: courseName((now ?? old) as Track),
        status,
        published: now?.published ?? false,
        topicsAdded,
        topicsRemoved,
        videosAdded,
        videosRemoved,
      };
    },
  );
  // Empty when nothing is lost; otherwise the token the admin sends back.
  const removalKey = lost.length
    ? createHash('sha256').update(lost.sort().join('\n')).digest('hex')
    : '';
  return { courses, removes: lost.length > 0, removalKey };
}
