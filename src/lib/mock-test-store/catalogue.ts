import type { PrismaClient } from '../../../generated/prisma/index.js';
import { PRACTICE_SLUG } from '../mock-practice.js';
import {
  summarizeMockQuestions,
  type MockTestSetSummary,
  type MockTestExamCatalogueItem,
  type MockTestExamPageData,
  type MockTestSourcePaperSummary,
} from '../mock-tests.js';
import {
  isFileExam,
  paperRecord,
  readExam,
  readExams,
} from './exam-records.js';
import {
  inSetOrder,
  questionMetadata,
  resolveQuestionPool,
  uniqueQuestionIds,
} from './questions.js';
import {
  formatRuleMarkingLabel,
  formatRulePreviewNote,
  latestPaceSeconds,
  readSetRule,
  coveringRule,
} from './rules.js';
import { practiceTitle } from './attempts.js';

export function catalogueQueries(database: PrismaClient) {
  return {
    async getCatalogue(): Promise<MockTestExamCatalogueItem[]> {
      const sets = await database.mockTestSet.findMany({
        include: { ruleVersion: { select: { config: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (sets.length === 0) return [];

      const byExam = new Map<string, typeof sets>();
      for (const s of sets) {
        const list = byExam.get(s.examKey) ?? [];
        list.push(s);
        byExam.set(s.examKey, list);
      }

      const allUniqueIds = uniqueQuestionIds(sets);
      const existingRows =
        allUniqueIds.length > 0
          ? await database.mockQuestion.findMany({
              where: { id: { in: allUniqueIds } },
              select: { id: true, sourcePaperId: true },
            })
          : [];
      const rowById = new Map(existingRows.map((row) => [row.id, row]));

      const exams = await readExams(database, [...byExam.keys()]);
      const items: MockTestExamCatalogueItem[] = [];
      for (const [examKey, examSets] of byExam.entries()) {
        const meta = exams(examKey);
        const availableIds = new Set<string>();
        for (const s of examSets) {
          for (const id of s.questionIds as string[]) {
            if (rowById.has(id)) {
              availableIds.add(id);
            }
          }
        }
        const questionCount = availableIds.size;
        if (questionCount === 0) continue;
        const years = examSets.map((s) => paperRecord(s).examCycleYear);
        // An exam only the database knows has no floor, just its papers' years.
        const latestCycleYear = Math.max(
          ...(isFileExam(examKey) ? [meta.latestCycleYear] : []),
          ...years,
        );
        items.push({
          groupId: meta.groupId,
          groupLabel: meta.groupLabel,
          examKey,
          examName: meta.examName,
          examFullName: meta.examFullName,
          stageLabel: meta.stageLabel,
          paperTypeLabel: meta.paperTypeLabel,
          latestCycleYear,
          questionCount,
          setCount: examSets.length,
          verificationStatus: meta.verificationStatus,
          isTimed: examSets.some(
            (s) =>
              !s.isCountOnly &&
              coveringRule(
                s.ruleVersion,
                inSetOrder(s.questionIds as string[], existingRows),
              ) !== null,
          ),
        });
      }
      return items;
    },

    async getExamPage(examKey: string): Promise<MockTestExamPageData | null> {
      const sets = await database.mockTestSet.findMany({
        where: { examKey },
        include: { ruleVersion: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (sets.length === 0) return null;

      const meta = await readExam(database, examKey);

      const allIds = uniqueQuestionIds(sets);
      const orderedQuestions = await questionMetadata(database, {
        id: { in: allIds },
      });
      if (orderedQuestions.length === 0) return null;
      const sourcePapers: MockTestSourcePaperSummary[] = sets
        .map((s) => {
          const questions = inSetOrder(
            s.questionIds as string[],
            orderedQuestions,
          );
          const rule = !s.isCountOnly
            ? coveringRule(s.ruleVersion, questions)
            : null;
          return {
            id: s.id,
            setSlug: s.setSlug,
            title: s.title,
            seoTitle: s.seoTitle ?? null,
            ...paperRecord(s),
            questionCount: questions.length,
            isTimed: Boolean(rule),
            durationSeconds: rule?.overallDurationSeconds ?? null,
            ruleLabel: rule?.version ?? null,
            markingLabel: formatRuleMarkingLabel(rule),
          };
        })
        .filter((p) => p.questionCount > 0);

      return {
        exam: {
          groupId: meta.groupId,
          groupLabel: meta.groupLabel,
          examKey: meta.examKey,
          examName: meta.examName,
          examFullName: meta.examFullName,
        },
        sourcePapers,
        ...summarizeMockQuestions(orderedQuestions),
        totalQuestions: orderedQuestions.length,
      };
    },

    async getSetForClient(
      examKey: string,
      setSlug: string,
    ): Promise<MockTestSetSummary | null> {
      const resolved = await resolveQuestionPool(database, examKey, setSlug);
      if (!resolved) return null;
      const questions = await questionMetadata(database, resolved.where);
      if (!questions.length) return null;
      const { sections, topics } = summarizeMockQuestions(questions);

      const meta = await readExam(database, examKey);
      const { baseSet } = resolved;

      const ruleRow = resolved.isTimedSet
        ? await readSetRule(database, baseSet.ruleVersionId)
        : null;
      const rule = coveringRule(ruleRow, questions);

      let kind: MockTestSetSummary['kind'] = 'source-paper';
      let title = baseSet.title;
      if (setSlug !== baseSet.setSlug) {
        kind =
          setSlug === PRACTICE_SLUG
            ? 'practice'
            : setSlug.startsWith('section-')
              ? 'section'
              : 'topic';
        title = practiceTitle(examKey, setSlug, questions, meta.examName);
      }

      const timedGroups = rule?.timedGroups?.map((g) => ({
        groupId: g.groupId,
        label: g.label,
        order: g.order,
        durationSeconds: g.durationSeconds,
        sectionIds: [...g.sectionIds],
      }));

      return {
        examKey,
        examName: meta.examName,
        setSlug,
        kind,
        title,
        seoTitle: kind === 'source-paper' ? (baseSet.seoTitle ?? null) : null,
        ...paperRecord(baseSet),
        previewNote: formatRulePreviewNote(rule),
        questionCount: questions.length,
        paceSeconds: await latestPaceSeconds(database, examKey),
        sections,
        topicLabels: [...new Set(topics.map((topic) => topic.label))].slice(
          0,
          12,
        ),
        isTimed: Boolean(rule),
        ruleVersionId: rule?.id ?? null,
        ruleLabel: rule?.version ?? null,
        markingLabel: formatRuleMarkingLabel(rule),
        overallDurationSeconds: rule?.overallDurationSeconds ?? null,
        timedGroups,
      };
    },
  };
}
