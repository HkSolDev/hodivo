import { createHash } from 'node:crypto';
import type {
  GovernmentPrepTrack,
  GovernmentPrepSubject,
  GovernmentPrepTopic,
  GovernmentPrepVideo,
  PrismaClient,
} from '../../generated/prisma/index.js';
import { Prisma } from '../../generated/prisma/index.js';
import { coursePath } from '../../lib/prep/progress.js';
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
export type GovernmentCourseUpload = {
  names: Record<string, string>;
  course: Track;
  version?: string;
};

// Changes whenever the stored course does, so an old copy cannot overwrite it.
const versionOf = (upload: GovernmentCourseUpload) =>
  createHash('sha256').update(JSON.stringify(upload)).digest('hex');

// Row ids are built from keys, never positions, so a student's done mark and
// reports still point at the same topic after a reorder or re-import.
function courseRows(
  { names, course }: GovernmentCourseUpload,
  position: number,
) {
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

  const { syllabus, subjects: items, ...track } = course;
  for (const [position, subject] of items.entries()) {
    const { topics: children, videos: clips, ...fields } = subject;
    const subjectId = `${track.id}/${fields.key}`;
    subjects.push({ ...fields, id: subjectId, trackId: track.id, position });
    addVideos(clips, subjectId, null);
    for (const [position, { videos, ...topic }] of children.entries()) {
      const id = `${subjectId}/${topic.key}`;
      topics.push({ ...topic, id, subjectId, position });
      addVideos(videos, null, id);
    }
  }
  const row: GovernmentPrepTrack = {
    ...track,
    position,
    names,
    syllabusYear: syllabus.year,
    syllabusUrl: syllabus.url,
    checkedOn: new Date(syllabus.checkedOn),
  };
  return { tracks: [row], subjects, topics, videos };
}

// Lock the replica before reading the primary so an older snapshot cannot win.
async function lockCatalogue(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('government-prep'))`;
}

async function insertRows(
  tx: Prisma.TransactionClient,
  rows: ReturnType<typeof courseRows>,
) {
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

// Writes one course and no other: its old rows go (subjects, topics and videos
// cascade) and the new ones take the same place in the list. Returns `refused`
// instead of writing when the save would clash or lose a newer change.
export async function saveGovernmentCourse(
  database: PrismaClient,
  upload: GovernmentCourseUpload,
) {
  return database.$transaction(
    async (tx) => {
      await lockCatalogue(tx);
      const courses = await tx.governmentPrepTrack.findMany();
      const { id } = upload.course;
      const address = `${coursePath(upload.course)}/`;
      // A course cannot share an address, or also be a menu for another.
      const taken = courses.some((other) => {
        const path = `${coursePath(other)}/`;
        return (
          other.id !== id &&
          (path.startsWith(address) || address.startsWith(path))
        );
      });
      if (taken)
        return { refused: 'Another course already uses this address.' };
      // Courses under one family or exam show one heading, so labels must match.
      const { family, exam, branch } = upload.course;
      for (const key of [family, exam, branch])
        if (
          key &&
          courses.some((other) => {
            const label = (other.names as Record<string, string>)[key];
            return other.id !== id && label && label !== upload.names[key];
          })
        )
          return {
            refused: `Another course has a different name for "${key}".`,
          };
      const stored = await readGovernmentUpload(tx, id);
      if (stored && stored.version !== upload.version)
        return {
          refused:
            'This course changed since you read it. GET it again, then save.',
        };
      const position =
        courses.find((course) => course.id === id)?.position ??
        Math.max(-1, ...courses.map((course) => course.position)) + 1;
      const rows = courseRows(upload, position);
      await tx.governmentPrepTrack.deleteMany({ where: { id } });
      await insertRows(tx, rows);
      await recordSyncOutbox(tx, 'GOVERNMENT_PREP', 'catalogue');
      return {
        id,
        subjects: rows.subjects.length,
        topics: rows.topics.length,
        videos: rows.videos.length,
      };
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

// The stored course in the shape the save accepts, to edit and send back.
export async function readGovernmentUpload(
  database: Prisma.TransactionClient,
  id: string,
): Promise<GovernmentCourseUpload | null> {
  const ordered = { orderBy: { position: 'asc' } } as const;
  const track = await database.governmentPrepTrack.findUnique({
    where: { id },
    include: {
      subjects: {
        ...ordered,
        include: {
          videos: ordered,
          topics: { ...ordered, include: { videos: ordered } },
        },
      },
    },
  });
  if (!track) return null;
  const clip = ({
    youtubeId,
    title,
    language,
    minutes,
    kind,
  }: GovernmentPrepVideo) => ({ youtubeId, title, language, minutes, kind });
  const {
    position: _position,
    names,
    syllabusYear,
    syllabusUrl,
    checkedOn,
    subjects,
    ...course
  } = track;
  const upload = {
    names: names as Record<string, string>,
    course: {
      ...course,
      syllabus: {
        year: syllabusYear,
        url: syllabusUrl,
        checkedOn: checkedOn.toISOString().slice(0, 10),
      },
      subjects: subjects.map(
        ({ id, trackId, position, topics, videos, ...subject }) => ({
          ...subject,
          videos: videos.map(clip),
          topics: topics.map(
            ({ id, subjectId, position, videos, ...topic }) => ({
              ...topic,
              videos: videos.map(clip),
            }),
          ),
        }),
      ),
    },
  };
  return { ...upload, version: versionOf(upload) };
}

// The replica is a copy, so it is simply rewritten from the primary.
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
      await tx.governmentPrepTrack.deleteMany();
      await insertRows(tx, { tracks, subjects, topics, videos });
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}
