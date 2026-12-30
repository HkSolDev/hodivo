import type { PrismaClient } from '../../../generated/prisma/index.js';
import {
  PRACTICE_SLUG,
  PracticeValidationError,
  type MistakeSetup,
} from '../mock-practice.js';
import { inSetOrder, resolveQuestionPool } from './questions.js';
import { toStoredQuestion } from './snapshots.js';

/**
 * A question is open when its latest answered result was wrong; a skip changes
 * nothing. Oldest mistake first. Worked out in SQL so only open ids are sent.
 */
export async function openMistakeIds(
  database: PrismaClient,
  examKey: string,
  ownerToken: string,
) {
  const rows = await database.$queryRaw<{ id: string }[]>`
    WITH answers AS (
      SELECT item->>'id' AS id, item->>'status' AS status,
        ROW_NUMBER() OVER (
          ORDER BY COALESCE(a."finalizedAt", a."updatedAt"), a.id, r.position
        ) AS n
      FROM "MockTestAttempt" a
      JOIN "MockTestSet" s ON s.id = a."setId"
      CROSS JOIN LATERAL jsonb_array_elements(a.result->'review')
        WITH ORDINALITY AS r(item, position)
      WHERE a."ownerToken" = ${ownerToken}
        AND s."examKey" = ${examKey}
        AND a.status = 'finalized'
        AND item->>'status' IN ('correct', 'incorrect')
    ), marked AS (
      SELECT id, status, n,
        MAX(n) FILTER (WHERE status = 'correct')
          OVER (PARTITION BY id) AS cleared
      FROM answers
    )
    SELECT id FROM marked
    WHERE status = 'incorrect' AND n > COALESCE(cleared, 0)
    GROUP BY id
    ORDER BY MIN(n)
  `;
  return rows.map((row) => row.id);
}

/** The student's open mistakes that the exam's bank still holds. */
export async function findMistakes(
  database: PrismaClient,
  examKey: string,
  ownerToken: string,
) {
  const pool = await resolveQuestionPool(database, examKey, PRACTICE_SLUG);
  if (!pool) return null;
  const inExam = new Set(pool.where.id.in);
  const open = (await openMistakeIds(database, examKey, ownerToken)).filter(
    (id) => inExam.has(id),
  );
  const rows = await database.mockQuestion.findMany({
    where: { id: { in: open } },
    select: { id: true },
  });
  const existing = new Set(rows.map((row) => row.id));
  return {
    baseSet: pool.baseSet,
    ids: open.filter((id) => existing.has(id)),
  };
}

export async function resolveMistakeQuestions(
  database: PrismaClient,
  examKey: string,
  { setup, ownerToken }: { setup: MistakeSetup; ownerToken: string },
) {
  const found = await findMistakes(database, examKey, ownerToken);
  if (!found) return null;
  const ids =
    setup.count === 'all' ? found.ids : found.ids.slice(0, setup.count);
  const rows = await database.mockQuestion.findMany({
    where: { id: { in: ids } },
  });
  // Also covers questions withdrawn since they were counted.
  if (!rows.length)
    throw new PracticeValidationError('No mistakes left to retry.');
  return {
    baseSet: found.baseSet,
    questions: inSetOrder(ids, rows).map(toStoredQuestion),
    isTimedSet: false,
  };
}
