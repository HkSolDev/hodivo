import type {
  GovernmentPrepTrack,
  GovernmentPrepSubject,
  GovernmentPrepTopic,
  GovernmentPrepVideo,
  PrismaClient,
} from '../../generated/prisma/index.js';
import { Prisma } from '../../generated/prisma/index.js';
import { recordSyncOutbox } from './sync-outbox.js';

type Clip = Omit<
  GovernmentPrepVideo,
  'id' | 'subjectId' | 'topicId' | 'position'
>;
type Topic = Omit<GovernmentPrepTopic, 'id' | 'subjectId' | 'position'> & {
  videos: Clip[];
};
type Subject = Omit<GovernmentPrepSubject, 'id' | 'trackId' | 'position'> & {
  topics: Topic[];
  videos: Clip[];
};
type Track = Omit<
  GovernmentPrepTrack,
  'position' | 'names' | 'syllabusYear' | 'syllabusUrl' | 'checkedOn'
> & {
  syllabus: { year: number; url: string; checkedOn: string };
  subjects: Subject[];
};
export type GovernmentPrepFile = {
  names: Record<string, string>;
  tracks: Track[];
};

// Row ids are built from keys, never positions, so a student's done mark and
// reports still point at the same topic after a reorder or re-import.
export function catalogueRows({ names, tracks }: GovernmentPrepFile) {
  const subjects: GovernmentPrepSubject[] = [];
  const topics: GovernmentPrepTopic[] = [];
  const videos: GovernmentPrepVideo[] = [];
  function addVideos(
    list: Clip[],
    subjectId: string | null,
    topicId: string | null,
  ) {
    for (const [position, clip] of list.entries()) {
      const id = `${topicId ?? subjectId}/${clip.youtubeId}`;
      videos.push({ ...clip, id, subjectId, topicId, position });
    }
  }

  const courses: GovernmentPrepTrack[] = tracks.map(
    ({ syllabus, subjects: items, ...track }, position) => {
      for (const [
        position,
        { topics: children, videos, ...subject },
      ] of items.entries()) {
        const subjectId = `${track.id}/${subject.key}`;
        subjects.push({
          ...subject,
          id: subjectId,
          trackId: track.id,
          position,
        });
        addVideos(videos, subjectId, null);
        for (const [position, { videos, ...topic }] of children.entries()) {
          const id = `${subjectId}/${topic.key}`;
          topics.push({ ...topic, id, subjectId, position });
          addVideos(videos, null, id);
        }
      }
      return {
        ...track,
        position,
        names,
        syllabusYear: syllabus.year,
        syllabusUrl: syllabus.url,
        checkedOn: new Date(syllabus.checkedOn),
      };
    },
  );
  return { tracks: courses, subjects, topics, videos };
}

// Lock the replica before reading the primary so an older snapshot cannot win.
async function lockCatalogue(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('government-prep'))`;
}

// The file is the whole truth: replacing everything is what makes a removed
// video or topic disappear, and it is small enough to rewrite each time.
async function replaceCatalogue(
  tx: Prisma.TransactionClient,
  rows: ReturnType<typeof catalogueRows>,
) {
  await tx.governmentPrepTrack.deleteMany();
  await tx.governmentPrepTrack.createMany({
    data: rows.tracks.map((track) => ({
      ...track,
      names: track.names as Prisma.InputJsonObject,
    })),
  });
  await tx.governmentPrepSubject.createMany({
    data: rows.subjects.map((row) => ({
      ...row,
      reading: row.reading as Prisma.InputJsonValue,
    })),
  });
  await tx.governmentPrepTopic.createMany({
    data: rows.topics.map((row) => ({
      ...row,
      reading: row.reading as Prisma.InputJsonValue,
      // Prisma needs its own marker to store an empty JSON column.
      notes: (row.notes ?? Prisma.DbNull) as Prisma.InputJsonValue,
    })),
  });
  await tx.governmentPrepVideo.createMany({ data: rows.videos });
}

export async function importGovernmentPrep(
  database: PrismaClient,
  file: GovernmentPrepFile,
  // Runs under the lock, so nothing can change between its look and the write.
  check?: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  const rows = catalogueRows(file);
  await database.$transaction(
    async (tx) => {
      await lockCatalogue(tx);
      await check?.(tx);
      await replaceCatalogue(tx, rows);
      await recordSyncOutbox(tx, 'GOVERNMENT_PREP', 'catalogue');
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
  return {
    tracks: rows.tracks.length,
    subjects: rows.subjects.length,
    topics: rows.topics.length,
    videos: rows.videos.length,
  };
}

export async function syncGovernmentPrep(
  master: PrismaClient,
  slave: PrismaClient,
) {
  await slave.$transaction(
    async (tx) => {
      await lockCatalogue(tx);
      const [tracks, subjects, topics, videos] = await master.$transaction(
        [
          master.governmentPrepTrack.findMany(),
          master.governmentPrepSubject.findMany(),
          master.governmentPrepTopic.findMany(),
          master.governmentPrepVideo.findMany(),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
      await replaceCatalogue(tx, { tracks, subjects, topics, videos });
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}
