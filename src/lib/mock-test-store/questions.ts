import type { PrismaClient } from '../../../generated/prisma/index.js';
import {
  PRACTICE_SLUG,
  pickPracticeQuestions,
  PracticeValidationError,
  type PracticeSetup,
} from '../mock-practice.js';
import type { MockTestAnswer } from '../mock-tests.js';
import { toStoredQuestion } from './snapshots.js';

export function uniqueQuestionIds(sets: { questionIds: unknown }[]) {
  return Array.from(new Set(sets.flatMap((s) => s.questionIds as string[])));
}

export async function resolveQuestionPool(
  database: PrismaClient,
  examKey: string,
  setSlug: string,
) {
  const exactSet =
    setSlug === PRACTICE_SLUG
      ? null
      : await database.mockTestSet.findUnique({
          where: {
            examKey_setSlug: {
              examKey,
              setSlug,
            },
          },
        });

  if (exactSet) {
    return {
      baseSet: exactSet,
      where: { id: { in: exactSet.questionIds as string[] } },
      isTimedSet: Boolean(!exactSet.isCountOnly && exactSet.ruleVersionId),
    };
  }

  let filter: { section: string; topic?: string } | null = null;
  if (setSlug.startsWith('section-')) {
    const sectionId = setSlug.slice('section-'.length);
    if (!sectionId) return null;
    filter = { section: sectionId };
  } else if (setSlug.startsWith('topic-')) {
    const rest = setSlug.slice('topic-'.length);
    const sepIndex = rest.indexOf('--');
    if (sepIndex <= 0) return null;
    const sectionId = rest.slice(0, sepIndex);
    const topicId = rest.slice(sepIndex + 2);
    if (!topicId) return null;
    filter = { section: sectionId, topic: topicId };
  } else if (setSlug !== PRACTICE_SLUG) {
    return null;
  }

  const allSets = await database.mockTestSet.findMany({
    where: { examKey },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const baseSet = allSets[0];
  if (!baseSet) return null;

  // Aggregate across every set for this exam so section/topic counts and attempts stay 1:1.
  const allIds = uniqueQuestionIds(allSets);
  if (allIds.length === 0) return null;

  return {
    baseSet,
    where: { id: { in: allIds }, ...filter },
    isTimedSet: false,
  };
}

export function inSetOrder<T extends { id: string }>(ids: string[], rows: T[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is T => row !== undefined);
}

export async function resolveDbSetQuestions(
  database: PrismaClient,
  examKey: string,
  setSlug: string,
  practice?: { setup: PracticeSetup; ownerToken: string },
) {
  const pool = await resolveQuestionPool(database, examKey, setSlug);
  if (!pool) return null;
  const { baseSet, where, isTimedSet } = pool;
  let ids = where.id.in;
  let selected: { id: string; sectionId: string }[] | undefined;
  if (practice) {
    const { setup, ownerToken } = practice;
    const [candidates, previous] = await Promise.all([
      database.mockQuestion.findMany({
        where: { ...where, section: where.section ?? { in: setup.sections } },
        select: { id: true, section: true },
      }),
      database.mockTestAttempt.findMany({
        where: { ownerToken, set: { examKey } },
        select: { selections: true },
      }),
    ]);
    if (where.topic && !candidates.length) return null;
    const seen = new Set<string>();
    for (const attempt of previous) {
      for (const [id, value] of Object.entries(
        attempt.selections as Record<string, MockTestAnswer>,
      )) {
        if (value?.length) seen.add(id);
      }
    }
    selected = pickPracticeQuestions(
      inSetOrder(ids, candidates).map((q) => ({
        id: q.id,
        sectionId: q.section,
      })),
      setup,
      seen,
    );
    ids = selected.map((q) => q.id);
  }
  const rows = await database.mockQuestion.findMany({
    where: { ...where, id: { in: ids } },
  });
  const questions = inSetOrder(ids, rows).map(toStoredQuestion);
  // The replica may refresh between selection and taking the snapshot.
  if (
    selected?.some(
      (q, i) =>
        questions[i]?.id !== q.id || questions[i]?.sectionId !== q.sectionId,
    )
  ) {
    throw new PracticeValidationError(
      'Questions changed. Please choose practice settings again.',
    );
  }
  if (!questions.length) return null;
  return { baseSet, questions, isTimedSet };
}

export async function questionMetadata(
  database: PrismaClient,
  where: { id: { in: string[] }; section?: string; topic?: string },
) {
  const rows = await database.mockQuestion.findMany({
    where,
    select: { id: true, sourcePaperId: true, section: true, topic: true },
  });
  return inSetOrder(where.id.in, rows).map((row) => ({
    id: row.id,
    sourcePaperId: row.sourcePaperId,
    sectionId: row.section,
    topicId: row.topic,
  }));
}
