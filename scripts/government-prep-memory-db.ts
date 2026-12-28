// An in-memory stand-in for the four course tables and the outbox.
import { Prisma } from '../generated/prisma/index.js';
import type {
  GovernmentPrepTrack,
  GovernmentPrepSubject,
  GovernmentPrepTopic,
  GovernmentPrepVideo,
  PrismaClient,
} from '../generated/prisma/index.js';

const event = { entityType: 'GOVERNMENT_PREP', entityId: 'catalogue' };

export function memoryDb() {
  const tracks: GovernmentPrepTrack[] = [];
  const subjects: GovernmentPrepSubject[] = [];
  const topics: GovernmentPrepTopic[] = [];
  const videos: GovernmentPrepVideo[] = [];
  const events: (typeof event)[] = [];
  const calls: string[] = [];
  const table = <T>(rows: T[]) => ({
    createMany: ({ data }: { data: T[] }) =>
      rows.push(
        // A real database stores Prisma's empty-JSON marker as null.
        ...data.map((row) =>
          (row as { notes?: unknown }).notes === Prisma.DbNull
            ? { ...row, notes: null }
            : row,
        ),
      ),
    findMany: () => rows.slice(),
  });
  const db = {
    $transaction: async (
      run: ((tx: unknown) => Promise<unknown>) | unknown[],
    ) => {
      if (Array.isArray(run)) return Promise.all(run);
      const result = await run(db);
      calls.push('commit');
      return result;
    },
    $executeRaw: () => calls.push('lock'),
    governmentPrepTrack: {
      ...table(tracks),
      deleteMany: () => {
        calls.push('clear');
        tracks.length = subjects.length = topics.length = videos.length = 0;
      },
    },
    governmentPrepSubject: table(subjects),
    governmentPrepTopic: table(topics),
    governmentPrepVideo: table(videos),
    syncOutbox: {
      create: ({ data }: { data: typeof event }) => {
        calls.push('outbox');
        events.push(data);
      },
      findMany: () => {
        calls.push('publish');
        return events;
      },
      count: () => events.length,
    },
  };
  return {
    database: db as unknown as PrismaClient,
    rows: { tracks, subjects, topics, videos },
    events,
    calls,
  };
}
