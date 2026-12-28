import type { PrismaClient } from '../../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from './mock-test-db-attempts.js';
import { listPublicPapersForExamKey } from './public-papers.js';
import { matchingPrepJobs } from './government-prep-jobs.js';

// A set of one or two questions is not practice, so a topic needs five of its
// own; below that the student practises the whole subject.
function practiceFor(
  keys: string[],
  bank: Map<string, { questionCount: number; setSlug: string }>,
  minimum: number,
) {
  let questionCount = 0;
  const practiceSets = [];
  for (const key of new Set(keys)) {
    const set = bank.get(key);
    if (!set) continue;
    questionCount += set.questionCount;
    if (set.questionCount >= minimum)
      practiceSets.push({
        setSlug: set.setSlug,
        questionCount: set.questionCount,
      });
  }
  return { questionCount, practiceSets };
}

export async function readGovernmentCourse(
  database: PrismaClient,
  where: { id: string; published?: boolean },
) {
  const ordered = { orderBy: { position: 'asc' } } as const;
  const track = await database.governmentPrepTrack.findFirst({
    where,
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

  const [bank, papers, jobs] = await Promise.all([
    track.practiceExamKey
      ? createMockTestDbAttemptStore(database).getExamPage(
          track.practiceExamKey,
        )
      : null,
    listPublicPapersForExamKey(track.paperExamKey, database),
    matchingPrepJobs(database, track),
  ]);
  const sections = new Map(bank?.sections.map((s) => [s.sectionId, s]));
  const topics = new Map(
    bank?.topics.map((t) => [`${t.sectionId}--${t.topicId}`, t]),
  );
  const subjects = track.subjects.map(
    ({ practiceSections, topics: items, ...subject }) => ({
      ...subject,
      ...practiceFor(practiceSections, sections, 1),
      topics: items.map(({ practice, ...topic }) => ({
        ...topic,
        ...practiceFor(practice, topics, 5),
      })),
    }),
  );
  return { ...track, subjects, papers, jobs };
}
