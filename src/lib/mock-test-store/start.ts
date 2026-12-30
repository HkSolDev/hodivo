import type { Prisma, PrismaClient } from '../../../generated/prisma/index.js';
import { recordSyncOutbox } from '../sync-outbox.js';
import { defaultMockTestRuleRegistry } from '../mock-test-rules.js';
import {
  MISTAKES_SLUG,
  PRACTICE_SLUG,
  practiceDurationSeconds,
  practicePace,
  PracticeValidationError,
  type MistakeSetup,
  type PracticeSetup,
} from '../mock-practice.js';
import { resolveMistakeQuestions } from './mistakes.js';
import {
  MockTestValidationError,
  type MockTestGradeResult,
} from '../mock-tests.js';
import { attemptSet, getAttemptForOwner, publishAttempts } from './attempts.js';
import { inSetOrder, resolveDbSetQuestions } from './questions.js';
import {
  toSanitizedQuestion,
  type DbMockTestStoredQuestion,
} from './snapshots.js';
import { attemptTiming, parseExamRule, readSetRule } from './rules.js';
import { ruleCoversPaper } from '../mock-practice-marks.js';

export function attemptStarts(
  database: PrismaClient,
  now: () => number,
  readDatabase: PrismaClient,
) {
  async function createAttempt(
    data: Prisma.MockTestAttemptUncheckedCreateInput,
  ) {
    const created = await database.$transaction(async (tx) => {
      const attempt = await tx.mockTestAttempt.create({ data });
      await recordSyncOutbox(tx, 'MOCK_TEST_ATTEMPT', attempt.id);
      return attempt;
    });
    await publishAttempts(database);
    return created;
  }
  return {
    async startAttempt(input: {
      examKey: string;
      setSlug: string;
      ownerToken: string;
      setup?: PracticeSetup | MistakeSetup;
    }) {
      const { examKey, setSlug, ownerToken } = input;
      const mistakes =
        input.setup && 'mistakes' in input.setup ? input.setup : undefined;
      const setup =
        input.setup && 'sections' in input.setup ? input.setup : undefined;
      if (Boolean(mistakes) !== (setSlug === MISTAKES_SLUG))
        throw new PracticeValidationError('Choose practice settings.');
      const topic = setSlug.startsWith('topic-');
      if (
        setup &&
        !topic &&
        !setSlug.startsWith('section-') &&
        setSlug !== PRACTICE_SLUG
      ) {
        throw new PracticeValidationError(
          'Choose a section or topic for practice.',
        );
      }
      if (!setup && setSlug === PRACTICE_SLUG)
        throw new PracticeValidationError('Choose practice settings.');
      // A practice pool is the whole exam, so it is read from the replica.
      const resolved = mistakes
        ? await resolveMistakeQuestions(readDatabase, examKey, {
            setup: mistakes,
            ownerToken,
          })
        : await resolveDbSetQuestions(
            setup ? readDatabase : database,
            examKey,
            setup && !topic ? PRACTICE_SLUG : setSlug,
            setup ? { setup, ownerToken } : undefined,
          );
      if (!resolved) return null;

      const orderedQuestions = resolved.questions;
      const paceRule = defaultMockTestRuleRegistry.latestVerified(examKey);
      const durationSeconds = setup
        ? practiceDurationSeconds(
            setup.time,
            orderedQuestions.length,
            practicePace(paceRule),
          )
        : null;

      const targetQuestionIds = orderedQuestions.map((q) => q.id);
      const setRule =
        !setup && resolved.isTimedSet
          ? await readSetRule(database, resolved.baseSet.ruleVersionId)
          : null;
      const parsed = parseExamRule(setRule);
      const ruleRow =
        parsed && ruleCoversPaper(parsed, orderedQuestions) ? setRule : null;
      const startedAtMs = now();
      const { rule, groupWindows, deadlineAtMs, overallDurationSeconds } =
        attemptTiming({
          createdAt: new Date(startedAtMs),
          ruleVersion: ruleRow,
          priorAttemptId: null,
          durationSeconds,
        });
      const created = await createAttempt({
        setId: resolved.baseSet.id,
        // A topic keeps its own slug so history and titles keep the topic.
        practiceSlug:
          setup && !topic
            ? PRACTICE_SLUG
            : setSlug === resolved.baseSet.setSlug
              ? null
              : setSlug,
        durationSeconds,
        ownerToken: input.ownerToken,
        questionIds: targetQuestionIds,
        questionSnapshots: orderedQuestions as unknown as Prisma.InputJsonValue,
        ruleVersionId: rule?.id ?? null,
        selections: {},
        status: 'in_progress',
        createdAt: new Date(startedAtMs),
      });

      return {
        attemptId: created.id,
        ...attemptSet({ ...created, set: resolved.baseSet }),
        questionCount: targetQuestionIds.length,
        durationSeconds: overallDurationSeconds,
        paceAvailable: practicePace(paceRule) !== null,
        questionIds: targetQuestionIds,
        questions: orderedQuestions.map(toSanitizedQuestion),
        groupWindows,
        deadlineAtMs,
        serverNowMs: startedAtMs,
        ruleLabel: rule?.version ?? null,
        overallDurationSeconds,
      };
    },
    async startRetryFromAttempt(input: {
      priorAttemptId: string;
      ownerToken: string;
      examKey: string;
      setSlug: string;
    }): Promise<{
      attemptId: string;
      title: string;
      questionIds: string[];
    } | null> {
      const prior = await getAttemptForOwner(
        database,
        input.priorAttemptId,
        input.ownerToken,
      );
      if (!prior || prior.set.examKey !== input.examKey) return null;
      if (prior.status !== 'finalized' || !prior.result) {
        throw new MockTestValidationError(
          'Prior attempt must be finalized before starting a retry.',
        );
      }

      const priorResult = prior.result as unknown as MockTestGradeResult;
      const retryQuestionIds = priorResult.review
        .filter((item) => item.status === 'incorrect')
        .map((item) => item.id);

      if (retryQuestionIds.length === 0) {
        throw new MockTestValidationError('No wrong answers to retry.');
      }

      const priorSnapshots =
        prior.questionSnapshots as unknown as DbMockTestStoredQuestion[];
      const retrySnapshots = inSetOrder(retryQuestionIds, priorSnapshots);

      const created = await createAttempt({
        setId: prior.setId,
        practiceSlug: prior.practiceSlug,
        ownerToken: input.ownerToken,
        questionIds: retryQuestionIds,
        questionSnapshots: retrySnapshots as unknown as Prisma.InputJsonValue,
        ruleVersionId: prior.ruleVersionId,
        selections: {},
        status: 'in_progress',
        priorAttemptId: prior.id,
      });

      return {
        attemptId: created.id,
        title: attemptSet({ ...created, set: prior.set }).title,
        questionIds: retryQuestionIds,
      };
    },
  };
}
