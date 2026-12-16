import fs from 'node:fs';
import path from 'node:path';
import type { Prisma, PrismaClient } from '../../generated/prisma/index.js';
import { getStoredQuestionsForSet } from './mock-tests.js';

export interface MockTestImportSummary {
  ruleId: string;
  questionIds: string[];
  setId: string;
}

interface RawExamRuleJson {
  id: string;
  examKey: string;
  stageId: string;
  paperTypeId: string;
  version: string;
  coveredCycles: number[];
  verificationStatus: string;
  sources?: unknown[];
  sections?: unknown[];
  [key: string]: unknown;
}

function loadVerifiedSscRuleFromDisk(): RawExamRuleJson {
  const rulePath = path.join(
    process.cwd(),
    'content/mock-tests/rules/ssc-cgl-tier-2-paper-1-2024-v1.json',
  );
  const raw = JSON.parse(fs.readFileSync(rulePath, 'utf8')) as RawExamRuleJson;
  if (
    !raw.id ||
    !raw.examKey ||
    !raw.stageId ||
    !raw.paperTypeId ||
    !raw.version ||
    !Array.isArray(raw.sections) ||
    raw.sections.length === 0
  ) {
    throw new Error(`Invalid exam rule configuration at ${rulePath}`);
  }
  return raw;
}

/**
 * Idempotently imports the verified SSC CGL rule, the 7 draft preview questions,
 * and the count-only practice set into PostgreSQL.
 */
export async function importMockTestsV0(
  database: PrismaClient,
): Promise<MockTestImportSummary> {
  const rule = loadVerifiedSscRuleFromDisk();
  const examKey = 'ssc-cgl';
  const setSlug = '2024-tier-2-paper-1';
  const fixture = getStoredQuestionsForSet(examKey, setSlug);
  if (!fixture) {
    throw new Error(`Preview fixture not found for ${examKey}/${setSlug}.`);
  }

  const questionIds = fixture.questions.map((question) => question.id);
  const uniqueQuestionIds = new Set(questionIds);
  if (uniqueQuestionIds.size !== questionIds.length) {
    throw new Error('Duplicate question IDs found in preview fixture.');
  }

  for (const question of fixture.questions) {
    const optionIds = new Set(question.options.map((opt) => opt.id));
    if (optionIds.size !== question.options.length) {
      throw new Error(`Duplicate option IDs on question ${question.id}.`);
    }
    if (!optionIds.has(question.correctOptionId)) {
      throw new Error(
        `Question ${question.id} correctOptionId "${question.correctOptionId}" not found in options.`,
      );
    }
  }

  await database.$transaction(async (tx) => {
    const existingRule = await tx.examRuleVersion.findUnique({
      where: { id: rule.id },
      select: { id: true, isPublished: true },
    });

    if (!existingRule) {
      await tx.examRuleVersion.create({
        data: {
          id: rule.id,
          examKey: rule.examKey,
          tierSlug: rule.stageId,
          paperSlug: rule.paperTypeId,
          version: 1,
          coveredCycles: rule.coveredCycles,
          verificationStatus: rule.verificationStatus,
          officialSources: (rule.sources ?? []) as Prisma.InputJsonValue,
          config: rule as unknown as Prisma.InputJsonValue,
          isPublished: rule.verificationStatus === 'verified',
        },
      });
    }

    for (const question of fixture.questions) {
      await tx.mockQuestion.upsert({
        where: { id: question.id },
        create: {
          id: question.id,
          sourcePaperId: question.sourcePaperId,
          examPaperId: null,
          sourceQuestionNumber: question.sourceQuestionNumber,
          section: question.sectionId,
          topic: question.topicId ?? 'unknown',
          language: question.language,
          prompt: question.prompt,
          options: question.options as unknown as Prisma.InputJsonValue,
          correctOptionId: question.correctOptionId,
          explanation: question.explanation ?? '',
          answerSource: question.answerSource,
          revision: 1,
        },
        update: {
          sourcePaperId: question.sourcePaperId,
          sourceQuestionNumber: question.sourceQuestionNumber,
          section: question.sectionId,
          topic: question.topicId ?? 'unknown',
          language: question.language,
          prompt: question.prompt,
          options: question.options as unknown as Prisma.InputJsonValue,
          correctOptionId: question.correctOptionId,
          explanation: question.explanation ?? '',
          answerSource: question.answerSource,
        },
      });
    }

    const setId = `${examKey}:${setSlug}`;
    await tx.mockTestSet.upsert({
      where: { id: setId },
      create: {
        id: setId,
        examKey,
        setSlug,
        title: fixture.title,
        questionIds,
        ruleVersionId: null,
        isCountOnly: true,
      },
      update: {
        examKey,
        setSlug,
        title: fixture.title,
        questionIds,
        ruleVersionId: null,
        isCountOnly: true,
      },
    });
  });

  return {
    ruleId: rule.id,
    questionIds,
    setId: `${examKey}:${setSlug}`,
  };
}
