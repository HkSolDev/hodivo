import { Prisma, type PrismaClient } from '../../../generated/prisma/index.js';
import {
  MISTAKES_SLUG,
  PRACTICE_SLUG,
  sectionAccuracy,
  type SectionAccuracy,
} from '../mock-practice.js';
import type {
  ExamProgress,
  HistoryAttempt,
  HistoryMarks,
  OpenSetFilter,
} from '../mock-history.js';
import { examMetadata } from './metadata.js';

type HistoryRow = HistoryAttempt['set'] &
  Pick<HistoryAttempt, 'id' | 'status' | 'score'> & {
    isRetry: boolean;
    updatedAt: Date;
    practiceSlug: string | null;
    sectionIds: string[];
  };

// Saved JSON may be old or odd: only whole JSON numbers reach a cast.
function int(json: string, pattern = '[0-9]{1,8}') {
  return Prisma.raw(
    `CASE WHEN (${json})::text ~ '^${pattern}$' THEN (${json})::text::int END`,
  );
}
const POSITIVE = '[1-9][0-9]{0,7}';
const SIGNED = '-?[0-9]{1,8}';

// Filtered in SQL, so an old open attempt is not lost behind the row limit.
// Retries are left out: they are not the paper the student started.
function openInSet({ examKey, setSlug }: OpenSetFilter) {
  // Section practice is saved under the shared practice slug.
  const sectionId = setSlug.startsWith('section-')
    ? setSlug.slice('section-'.length)
    : null;
  return Prisma.sql`
    AND a.status = 'in_progress' AND a."priorAttemptId" IS NULL
    AND s."examKey" = ${examKey}
    AND (COALESCE(a."practiceSlug", s."setSlug") = ${setSlug}
      OR (a."practiceSlug" = ${PRACTICE_SLUG} AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(a."questionSnapshots") q
        WHERE q->>'sectionId' IS DISTINCT FROM ${sectionId}
      )))`;
}

export function historyRows(
  database: PrismaClient,
  ownerToken: string,
  open?: OpenSetFilter,
) {
  return database.$queryRaw<HistoryRow[]>`
    SELECT a.id, a.status, a."updatedAt", s."examKey", s."setSlug", s.title, a."practiceSlug",
      a."priorAttemptId" IS NOT NULL AS "isRetry",
      CASE WHEN a."practiceSlug" IS NOT NULL THEN ARRAY(
        SELECT q->>'sectionId' FROM jsonb_array_elements(a."questionSnapshots") q
      ) ELSE ARRAY[]::text[] END AS "sectionIds",
      CASE WHEN a.status = 'finalized'
        AND ${int("a.result->'counts'->'correct'")} IS NOT NULL
        AND ${int("a.result->'counts'->'incorrect'")} IS NOT NULL
        AND ${int("a.result->'counts'->'skipped'")} IS NOT NULL
        THEN jsonb_build_object(
          'correct', ${int("a.result->'counts'->'correct'")},
          'total', ${int("a.result->'counts'->'correct'")} +
            ${int("a.result->'counts'->'incorrect'")} +
            ${int("a.result->'counts'->'skipped'")},
          -- LEAST ignores a missing limit. Retries are untimed unless they saved one.
          'elapsedSeconds', CASE WHEN a."finalizedAt" IS NOT NULL THEN LEAST(
            GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (a."finalizedAt" - a."createdAt")))),
            COALESCE(a."durationSeconds", CASE WHEN a."priorAttemptId" IS NULL
              THEN ${int("r.config->'overallDurationSeconds'", POSITIVE)} END)
          ) END,
          'overallMarksScaled', ${int("a.result->'overallMarksScaled'", SIGNED)},
          'maxMarksScaled', ${int("a.result->'maxMarksScaled'", POSITIVE)},
          'markingScale', ${int("a.result->'markingScale'", POSITIVE)}
        )
      END AS score
    FROM "MockTestAttempt" a JOIN "MockTestSet" s ON s.id = a."setId"
      LEFT JOIN "ExamRuleVersion" r ON r.id = a."ruleVersionId"
    WHERE a."ownerToken" = ${ownerToken} ${open ? openInSet(open) : Prisma.empty}
    ORDER BY a."updatedAt" DESC, a.id DESC
    LIMIT 50
  `;
}

interface ProgressRow {
  examKey: string;
  sections: SectionAccuracy[] | null;
  ruleVersionId: string | null;
  ruleLabel: string | null;
  marks: HistoryMarks | null;
}

export async function examProgress(
  database: PrismaClient,
  ownerToken: string,
): Promise<ExamProgress[]> {
  // Rank before reading review arrays. Full-paper trends have their own window.
  const rows = await database.$queryRaw<ProgressRow[]>`
    WITH eligible AS (
      SELECT a.id, s."examKey", a."ruleVersionId",
        COALESCE(a."finalizedAt", a."updatedAt") AS finished,
        CASE WHEN a."practiceSlug" IS NULL AND a."ruleVersionId" IS NOT NULL
          AND ${int("a.result->'overallMarksScaled'", SIGNED)} IS NOT NULL
          AND ${int("a.result->'maxMarksScaled'", POSITIVE)} IS NOT NULL
          AND ${int("a.result->'markingScale'", POSITIVE)} IS NOT NULL
          THEN jsonb_build_object(
            'overallMarksScaled', ${int("a.result->'overallMarksScaled'", SIGNED)},
            'maxMarksScaled', ${int("a.result->'maxMarksScaled'", POSITIVE)},
            'markingScale', ${int("a.result->'markingScale'", POSITIVE)}
          )
        END AS marks
      FROM "MockTestAttempt" a JOIN "MockTestSet" s ON s.id = a."setId"
      WHERE a."ownerToken" = ${ownerToken} AND a.status = 'finalized'
        AND a."priorAttemptId" IS NULL AND a."practiceSlug" IS DISTINCT FROM ${MISTAKES_SLUG}
    ), ranked AS (
      SELECT *,
        row_number() OVER (PARTITION BY "examKey"
          ORDER BY finished DESC, id DESC) AS n,
        row_number() OVER (PARTITION BY "examKey", "ruleVersionId", marks IS NULL
          ORDER BY finished DESC, id DESC) AS "trendN"
      FROM eligible
    )
    SELECT e."examKey", e."ruleVersionId", result->>'ruleLabel' AS "ruleLabel",
      CASE WHEN n <= 20 THEN (
        SELECT jsonb_agg(jsonb_build_object(
          'sectionId', section, 'label', label, 'correct', correct, 'total', total
        )) FROM (
          SELECT c->>'sectionId' AS section, c->>'label' AS label,
            ${int("c->'correct'")} AS correct, ${int("c->'total'", POSITIVE)} AS total
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(result->'sectionCounts') = 'array'
            THEN result->'sectionCounts' ELSE '[]' END) c
          UNION ALL
          SELECT q->>'sectionId', q->>'sectionLabel',
            COUNT(*) FILTER (WHERE q->>'status' = 'correct'), COUNT(*)
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(result->'sectionCounts') IS DISTINCT FROM 'array'
            AND jsonb_typeof(result->'review') = 'array'
            THEN result->'review' ELSE '[]' END) q
          WHERE jsonb_typeof(q) = 'object'
          GROUP BY 1, 2
        ) counted
        WHERE correct IS NOT NULL AND total IS NOT NULL
      ) END AS sections,
      CASE WHEN "trendN" <= 20 THEN marks END AS marks
    FROM ranked e JOIN "MockTestAttempt" a ON a.id = e.id
    WHERE n <= 20 OR (marks IS NOT NULL AND "trendN" <= 20)
    ORDER BY finished, e.id
  `;
  interface ExamRows {
    sections: SectionAccuracy[];
    trends: Map<string, ExamProgress['trends'][number]>;
  }
  const exams = new Map<string, ExamRows>();
  for (const { examKey, sections, ruleVersionId, ruleLabel, marks } of rows) {
    const exam: ExamRows = exams.get(examKey) ?? {
      sections: [],
      trends: new Map(),
    };
    if (sections) exam.sections.push(...sections);
    if (ruleVersionId && marks) {
      const { maxMarksScaled } = marks;
      const key = `${ruleVersionId}:${maxMarksScaled}`;
      const trend: ExamProgress['trends'][number] = exam.trends.get(key) ?? {
        ruleVersionId,
        maxMarksScaled,
        ruleLabel: ruleLabel || ruleVersionId,
        scores: [],
      };
      trend.scores.push(marks);
      exam.trends.set(key, trend);
    }
    exams.set(examKey, exam);
  }
  return [...exams].map(([examKey, { sections, trends }]) => ({
    examKey,
    examName: examMetadata(examKey).examName,
    sections: sectionAccuracy(sections),
    trends: [...trends.values()].filter((t) => t.scores.length >= 2),
  }));
}
