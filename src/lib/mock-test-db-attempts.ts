import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import { prisma } from '../db.js';
import {
  formatMockTestLabel,
  gradeQuestionList,
  MockTestValidationError,
  type ClientMockTestSet,
  type MockTestExamCatalogueItem,
  type MockTestExamPageData,
  type MockTestGradeResult,
  type MockTestSectionSummary,
  type MockTestSourcePaperSummary,
  type MockTestTopicSummary,
} from './mock-tests.js';

interface DbMockTestOption {
  id: string;
  text: string;
}

interface DbMockTestStoredQuestion {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  officialQuestionId: string | null;
  questionType: 'single-choice';
  sectionId: string;
  topicId: string;
  language: string;
  prompt: string;
  options: DbMockTestOption[];
  correctOptionId: string;
  explanation: string;
  answerSource: 'derived' | 'official_provisional' | 'official_final';
}

const EXAM_CATALOGUE_METADATA: Readonly<
  Record<
    string,
    {
      groupId: string;
      groupLabel: string;
      examKey: string;
      examName: string;
      examFullName: string;
      stageLabel: string;
      paperTypeLabel: string;
      latestCycleYear: number;
      verificationStatus: 'pending' | 'verified';
    }
  >
> = {
  'ssc-cgl': {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    examFullName:
      'Staff Selection Commission Combined Graduate Level Examination',
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    latestCycleYear: 2024,
    verificationStatus: 'pending',
  },
};

const SET_SOURCE_METADATA: Readonly<
  Record<
    string,
    {
      examCycleYear: number;
      stageLabel: string;
      paperTypeLabel: string;
      sittingDate: string | null;
      shift: string | null;
      verificationStatus: 'pending' | 'verified';
    }
  >
> = {
  'ssc-cgl:2024-tier-2-paper-1': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-20',
    shift: null,
    verificationStatus: 'pending',
  },
};

export const MOCK_TEST_OWNER_COOKIE = 'hodivo_mock_owner';

export function readMockTestOwnerToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [rawName, ...rest] = part.trim().split('=');
    if (rawName === MOCK_TEST_OWNER_COOKIE) {
      const value = rest.join('=').trim();
      return value.length > 0 ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export function createMockTestOwnerToken(): string {
  return crypto.randomUUID();
}

function toStoredQuestion(row: {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  section: string;
  topic: string;
  language: string;
  prompt: string;
  options: unknown;
  correctOptionId: string;
  explanation: string;
  answerSource: string;
}): DbMockTestStoredQuestion {
  return {
    id: row.id,
    sourcePaperId: row.sourcePaperId,
    sourceQuestionNumber: row.sourceQuestionNumber,
    officialQuestionId: null,
    questionType: 'single-choice',
    sectionId: row.section,
    topicId: row.topic,
    language: row.language,
    prompt: row.prompt,
    options: row.options as DbMockTestOption[],
    correctOptionId: row.correctOptionId,
    explanation: row.explanation,
    answerSource: row.answerSource as DbMockTestStoredQuestion['answerSource'],
  };
}

export interface SanitizedMockQuestion {
  id: string;
  sourcePaperId: string;
  sourceQuestionNumber: number;
  sectionId: string;
  topicId: string;
  language: string;
  prompt: string;
  options: DbMockTestOption[];
  answerSource: 'derived' | 'official_provisional' | 'official_final';
}

function toSanitizedQuestion(
  q: DbMockTestStoredQuestion,
): SanitizedMockQuestion {
  return {
    id: q.id,
    sourcePaperId: q.sourcePaperId,
    sourceQuestionNumber: q.sourceQuestionNumber,
    sectionId: q.sectionId,
    topicId: q.topicId,
    language: q.language,
    prompt: q.prompt,
    options: q.options,
    answerSource: q.answerSource,
  };
}

export async function resolveDbSetQuestions(
  database: PrismaClient,
  examKey: string,
  setSlug: string,
) {
  const exactSet = await database.mockTestSet.findUnique({
    where: {
      examKey_setSlug: {
        examKey,
        setSlug,
      },
    },
  });

  const baseSet =
    exactSet ??
    (await database.mockTestSet.findFirst({
      where: { examKey },
      orderBy: { createdAt: 'asc' },
    }));

  if (!baseSet) return null;

  const baseQuestionIds = baseSet.questionIds as string[];
  const rows = await database.mockQuestion.findMany({
    where: { id: { in: baseQuestionIds } },
  });
  const byId = new Map(rows.map((row) => [row.id, toStoredQuestion(row)]));
  const orderedBaseQuestions = baseQuestionIds
    .map((id) => byId.get(id))
    .filter((q): q is DbMockTestStoredQuestion => Boolean(q));

  if (exactSet) {
    return orderedBaseQuestions.length > 0
      ? { baseSet, questions: orderedBaseQuestions }
      : null;
  }

  if (setSlug.startsWith('section-')) {
    const sectionId = setSlug.slice('section-'.length);
    const filtered = orderedBaseQuestions.filter(
      (q) => q.sectionId === sectionId,
    );
    return filtered.length > 0 ? { baseSet, questions: filtered } : null;
  }

  if (setSlug.startsWith('topic-')) {
    const rest = setSlug.slice('topic-'.length);
    const sepIndex = rest.indexOf('--');
    if (sepIndex <= 0) return null;
    const sectionId = rest.slice(0, sepIndex);
    const topicId = rest.slice(sepIndex + 2);
    if (!topicId) return null;
    const filtered = orderedBaseQuestions.filter(
      (q) => q.sectionId === sectionId && q.topicId === topicId,
    );
    return filtered.length > 0 ? { baseSet, questions: filtered } : null;
  }

  return null;
}

export function createMockTestDbAttemptStore(database: PrismaClient = prisma) {
  return {
    async startAttempt(input: {
      examKey: string;
      setSlug: string;
      ownerToken: string;
      questionIds?: string[];
    }): Promise<{
      attemptId: string;
      questionIds: string[];
      questions: SanitizedMockQuestion[];
    } | null> {
      const resolved = await resolveDbSetQuestions(
        database,
        input.examKey,
        input.setSlug,
      );
      if (!resolved) return null;

      let orderedQuestions = resolved.questions;
      if (input.questionIds && input.questionIds.length > 0) {
        const byId = new Map(resolved.questions.map((q) => [q.id, q]));
        orderedQuestions = [];
        for (const id of input.questionIds) {
          const question = byId.get(id);
          if (!question) {
            throw new MockTestValidationError(
              `Question "${id}" not found in database.`,
            );
          }
          orderedQuestions.push(question);
        }
      }

      const targetQuestionIds = orderedQuestions.map((q) => q.id);

      const created = await database.mockTestAttempt.create({
        data: {
          setId: resolved.baseSet.id,
          ownerToken: input.ownerToken,
          questionIds: targetQuestionIds,
          questionSnapshots:
            orderedQuestions as unknown as Prisma.InputJsonValue,
          ruleVersionId: resolved.baseSet.ruleVersionId,
          selections: {},
          status: 'in_progress',
        },
      });

      return {
        attemptId: created.id,
        questionIds: targetQuestionIds,
        questions: orderedQuestions.map(toSanitizedQuestion),
      };
    },

    async resumeAttempt(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
    }) {
      const attempt = await database.mockTestAttempt.findUnique({
        where: { id: input.attemptId },
        include: { set: true },
      });
      if (
        !attempt ||
        attempt.ownerToken !== input.ownerToken ||
        attempt.set.examKey !== input.examKey
      ) {
        return null;
      }
      const snapshots =
        attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      return {
        attemptId: attempt.id,
        questionIds: attempt.questionIds as string[],
        questions: snapshots.map(toSanitizedQuestion),
        selections: attempt.selections as Record<string, string | null>,
        status: attempt.status,
        result: attempt.result as MockTestGradeResult | null,
      };
    },

    async getAttemptForOwner(attemptId: string, ownerToken: string) {
      const attempt = await database.mockTestAttempt.findUnique({
        where: { id: attemptId },
        include: { set: true },
      });
      if (!attempt || attempt.ownerToken !== ownerToken) {
        return null;
      }
      return attempt;
    },

    async submitAttempt(input: {
      attemptId: string;
      ownerToken: string;
      examKey: string;
      setSlug: string;
      answers: Record<string, string | null>;
    }): Promise<MockTestGradeResult | null> {
      const attempt = await database.mockTestAttempt.findUnique({
        where: { id: input.attemptId },
        include: { set: true },
      });

      if (
        !attempt ||
        attempt.ownerToken !== input.ownerToken ||
        attempt.set.examKey !== input.examKey
      ) {
        return null;
      }

      if (attempt.status === 'finalized' && attempt.result) {
        return attempt.result as unknown as MockTestGradeResult;
      }

      const snapshots =
        attempt.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const graded = gradeQuestionList(snapshots, input.answers);
      const result: MockTestGradeResult = {
        examKey: attempt.set.examKey,
        setSlug: attempt.set.setSlug,
        title: attempt.set.title,
        ...graded,
      };

      const updated = await database.mockTestAttempt.updateMany({
        where: {
          id: attempt.id,
          status: 'in_progress',
        },
        data: {
          status: 'finalized',
          selections: input.answers,
          result: result as unknown as Prisma.InputJsonValue,
          finalizedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        const refetched = await database.mockTestAttempt.findUnique({
          where: { id: attempt.id },
        });
        if (refetched?.result) {
          return refetched.result as unknown as MockTestGradeResult;
        }
      }

      return result;
    },

    async startRetryFromAttempt(input: {
      priorAttemptId: string;
      ownerToken: string;
      examKey: string;
      setSlug: string;
    }): Promise<{ attemptId: string; questionIds: string[] } | null> {
      const prior = await database.mockTestAttempt.findUnique({
        where: { id: input.priorAttemptId },
        include: { set: true },
      });

      if (
        !prior ||
        prior.ownerToken !== input.ownerToken ||
        prior.set.examKey !== input.examKey
      ) {
        return null;
      }

      if (prior.status !== 'finalized' || !prior.result) {
        throw new MockTestValidationError(
          'Prior attempt must be finalized before starting a retry.',
        );
      }

      const priorResult = prior.result as unknown as MockTestGradeResult;
      const retryQuestionIds = priorResult.review
        .filter(
          (item) => item.status === 'incorrect' || item.status === 'skipped',
        )
        .map((item) => item.id);

      if (retryQuestionIds.length === 0) {
        throw new MockTestValidationError(
          'No missed or skipped questions to retry.',
        );
      }

      const priorSnapshots =
        prior.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const snapshotById = new Map(priorSnapshots.map((q) => [q.id, q]));
      const retrySnapshots = retryQuestionIds
        .map((id) => snapshotById.get(id))
        .filter((q): q is DbMockTestStoredQuestion => Boolean(q));

      const created = await database.mockTestAttempt.create({
        data: {
          setId: prior.setId,
          ownerToken: input.ownerToken,
          questionIds: retryQuestionIds,
          questionSnapshots: retrySnapshots as unknown as Prisma.InputJsonValue,
          ruleVersionId: prior.ruleVersionId,
          selections: {},
          status: 'in_progress',
          priorAttemptId: prior.id,
        },
      });

      return {
        attemptId: created.id,
        questionIds: retryQuestionIds,
      };
    },

    async getCatalogue(): Promise<MockTestExamCatalogueItem[]> {
      const sets = await database.mockTestSet.findMany({
        orderBy: { createdAt: 'asc' },
      });
      if (sets.length === 0) return [];

      const byExam = new Map<string, typeof sets>();
      for (const s of sets) {
        const list = byExam.get(s.examKey) ?? [];
        list.push(s);
        byExam.set(s.examKey, list);
      }

      const items: MockTestExamCatalogueItem[] = [];
      for (const [examKey, examSets] of byExam.entries()) {
        const meta = EXAM_CATALOGUE_METADATA[examKey] ?? {
          groupId: 'general',
          groupLabel: 'Exams',
          examKey,
          examName: formatMockTestLabel(examKey),
          examFullName: formatMockTestLabel(examKey),
          stageLabel: 'Tier II',
          paperTypeLabel: 'Paper 1',
          latestCycleYear: 2024,
          verificationStatus: 'pending' as const,
        };
        const uniqueQuestionIds = new Set<string>();
        for (const s of examSets) {
          for (const id of s.questionIds as string[]) {
            uniqueQuestionIds.add(id);
          }
        }
        const questionCount = await database.mockQuestion.count({
          where: { id: { in: Array.from(uniqueQuestionIds) } },
        });
        if (questionCount === 0) continue;
        items.push({
          groupId: meta.groupId,
          groupLabel: meta.groupLabel,
          examKey,
          examName: meta.examName,
          examFullName: meta.examFullName,
          stageLabel: meta.stageLabel,
          paperTypeLabel: meta.paperTypeLabel,
          latestCycleYear: meta.latestCycleYear,
          questionCount,
          setCount: examSets.length,
          verificationStatus: meta.verificationStatus,
        });
      }
      return items;
    },

    async getExamPage(examKey: string): Promise<MockTestExamPageData | null> {
      const sets = await database.mockTestSet.findMany({
        where: { examKey },
        orderBy: { createdAt: 'asc' },
      });
      if (sets.length === 0) return null;

      const meta = EXAM_CATALOGUE_METADATA[examKey] ?? {
        groupId: 'general',
        groupLabel: 'Exams',
        examKey,
        examName: formatMockTestLabel(examKey),
        examFullName: formatMockTestLabel(examKey),
        stageLabel: 'Tier II',
        paperTypeLabel: 'Paper 1',
        latestCycleYear: 2024,
        verificationStatus: 'pending' as const,
      };

      const allIds = Array.from(
        new Set(sets.flatMap((s) => s.questionIds as string[])),
      );
      const rows = await database.mockQuestion.findMany({
        where: { id: { in: allIds } },
      });
      const byId = new Map(rows.map((r) => [r.id, toStoredQuestion(r)]));
      const orderedQuestions = allIds
        .map((id) => byId.get(id))
        .filter((q): q is DbMockTestStoredQuestion => Boolean(q));

      if (orderedQuestions.length === 0) return null;

      const sectionCounts = new Map<string, number>();
      const topicCounts = new Map<
        string,
        { sectionId: string; topicId: string; count: number }
      >();

      for (const q of orderedQuestions) {
        sectionCounts.set(
          q.sectionId,
          (sectionCounts.get(q.sectionId) ?? 0) + 1,
        );
        if (q.topicId) {
          const key = `${q.sectionId}--${q.topicId}`;
          const prev = topicCounts.get(key);
          if (prev) {
            prev.count += 1;
          } else {
            topicCounts.set(key, {
              sectionId: q.sectionId,
              topicId: q.topicId,
              count: 1,
            });
          }
        }
      }

      const sourcePapers: MockTestSourcePaperSummary[] = sets
        .map((s) => {
          const ids = (s.questionIds as string[]).filter((id) => byId.has(id));
          const setMeta = SET_SOURCE_METADATA[`${s.examKey}:${s.setSlug}`];
          return {
            id: s.id,
            setSlug: s.setSlug,
            title: s.title,
            examCycleYear: setMeta?.examCycleYear ?? meta.latestCycleYear,
            stageLabel: setMeta?.stageLabel ?? meta.stageLabel,
            paperTypeLabel: setMeta?.paperTypeLabel ?? meta.paperTypeLabel,
            sittingDate: setMeta?.sittingDate ?? null,
            shift: setMeta?.shift ?? null,
            verificationStatus:
              setMeta?.verificationStatus ?? meta.verificationStatus,
            questionCount: ids.length,
          };
        })
        .filter((p) => p.questionCount > 0);

      const sections: MockTestSectionSummary[] = Array.from(
        sectionCounts.entries(),
      ).map(([sectionId, questionCount]) => ({
        sectionId,
        label: formatMockTestLabel(sectionId),
        setSlug: `section-${sectionId}`,
        questionCount,
      }));

      const topics: MockTestTopicSummary[] = Array.from(
        topicCounts.values(),
      ).map(({ sectionId, topicId, count }) => ({
        sectionId,
        sectionLabel: formatMockTestLabel(sectionId),
        topicId,
        label: formatMockTestLabel(topicId),
        setSlug: `topic-${sectionId}--${topicId}`,
        questionCount: count,
      }));

      return {
        exam: {
          groupId: meta.groupId,
          groupLabel: meta.groupLabel,
          examKey: meta.examKey,
          examName: meta.examName,
          examFullName: meta.examFullName,
        },
        sourcePapers,
        sections,
        topics,
        totalQuestions: orderedQuestions.length,
      };
    },

    async getSetForClient(
      examKey: string,
      setSlug: string,
    ): Promise<ClientMockTestSet | null> {
      const resolved = await resolveDbSetQuestions(database, examKey, setSlug);
      if (!resolved || resolved.questions.length === 0) return null;

      const meta = EXAM_CATALOGUE_METADATA[examKey] ?? {
        groupId: 'general',
        groupLabel: 'Exams',
        examKey,
        examName: formatMockTestLabel(examKey),
        examFullName: formatMockTestLabel(examKey),
        stageLabel: 'Tier II',
        paperTypeLabel: 'Paper 1',
        latestCycleYear: 2024,
        verificationStatus: 'pending' as const,
      };
      const setMeta =
        SET_SOURCE_METADATA[
          `${resolved.baseSet.examKey}:${resolved.baseSet.setSlug}`
        ];

      let kind: ClientMockTestSet['kind'] = 'source-paper';
      let title = resolved.baseSet.title;
      if (setSlug.startsWith('section-')) {
        kind = 'section';
        const sectionLabel = formatMockTestLabel(
          setSlug.slice('section-'.length),
        );
        title = `${meta.examName} · ${sectionLabel} (${resolved.questions.length} ${resolved.questions.length === 1 ? 'question' : 'questions'})`;
      } else if (setSlug.startsWith('topic-')) {
        kind = 'topic';
        const rest = setSlug.slice('topic-'.length);
        const sepIndex = rest.indexOf('--');
        const topicLabel = formatMockTestLabel(
          sepIndex >= 0 ? rest.slice(sepIndex + 2) : rest,
        );
        title = `${meta.examName} · ${topicLabel} (${resolved.questions.length} ${resolved.questions.length === 1 ? 'question' : 'questions'})`;
      }

      return {
        examKey,
        examName: meta.examName,
        setSlug,
        kind,
        title,
        stageLabel: setMeta?.stageLabel ?? meta.stageLabel,
        paperTypeLabel: setMeta?.paperTypeLabel ?? meta.paperTypeLabel,
        examCycleYear: setMeta?.examCycleYear ?? meta.latestCycleYear,
        sittingDate: setMeta?.sittingDate ?? null,
        shift: setMeta?.shift ?? null,
        verificationStatus:
          setMeta?.verificationStatus ?? meta.verificationStatus,
        previewNote:
          'Untimed practice with derived answers. Sitting date and paper attribution are draft metadata pending source verification.',
        questionCount: resolved.questions.length,
        questions: resolved.questions.map((q) => ({
          id: q.id,
          sourcePaperId: q.sourcePaperId,
          sourceQuestionNumber: q.sourceQuestionNumber,
          sectionId: q.sectionId,
          sectionLabel: formatMockTestLabel(q.sectionId),
          topicId: q.topicId,
          topicLabel: formatMockTestLabel(q.topicId),
          prompt: q.prompt,
          options: q.options,
        })),
      };
    },
  };
}

export const mockTestDbAttemptStore = createMockTestDbAttemptStore();
