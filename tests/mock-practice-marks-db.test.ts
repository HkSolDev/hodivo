import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/index.js';
import { createMockTestDbAttemptStore } from '../src/lib/mock-test-db-attempts';
import { importCuratedPaperPayload } from '../src/lib/mock-test-importer';

const skip = !process.env.DATABASE_URL && 'DATABASE_URL is required.';

// The paper is read back for its question numbers, so a fake database would
// not catch a wrong column name.
test(
  'practice on a paper with per-number weights submits and shows marks',
  { skip },
  async () => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    const config = JSON.parse(
      readFileSync('content/mock-tests/rules/gate-ee-latest-v1.json', 'utf8'),
    ) as object;
    const sourcePaperId = 'gate-ee-weights-test';
    const ruleId = `${sourcePaperId}-rule`;
    const owner = `${sourcePaperId}-owner`;
    try {
      await db.examRuleVersion.create({
        data: {
          id: ruleId,
          examKey: 'gate-ee',
          tierSlug: 'gate-ee',
          paperSlug: ruleId,
          version: 1,
          coveredCycles: [2020],
          verificationStatus: 'verified',
          officialSources: [],
          config: { ...config, id: ruleId },
          isPublished: true,
        },
      });
      const { setId } = await importCuratedPaperPayload(db, {
        mode: 'count-only',
        paper: {
          exam: {
            groupId: 'gate',
            groupLabel: 'GATE',
            examKey: 'gate-ee',
            examName: 'GATE EE',
          },
          sourcePaper: {
            sourcePaperId,
            setSlug: sourcePaperId,
            title: 'GATE EE weights test',
            examCycleYear: 2020,
            stageId: 'gate-ee',
            stageLabel: 'GATE EE',
            paperTypeId: 'official',
            paperTypeLabel: 'Official',
            sittingDate: '2020-02-01',
            shift: '09:00-12:00',
            verificationStatus: 'verified',
          },
          questionIds: [`${sourcePaperId}-q1`],
          questions: [
            {
              id: `${sourcePaperId}-q1`,
              sourcePaperId,
              sourceQuestionNumber: 1,
              sectionId: 'general-aptitude',
              topicId: 'verbal',
              language: 'en',
              prompt: 'Pick b.',
              options: [
                { id: 'a', text: 'a' },
                { id: 'b', text: 'b' },
              ],
              correctOptionId: 'b',
              answerSource: 'official_final',
              explanation: 'b.',
            },
          ],
        },
      });
      const store = createMockTestDbAttemptStore(db);
      const target = {
        ownerToken: owner,
        examKey: 'gate-ee',
        setSlug: sourcePaperId,
      };
      const started = await store.startAttempt(target);
      assert.ok(started, setId);
      const result = await store.submitAttempt({
        ...target,
        attemptId: started.attemptId,
        answers: { [`${sourcePaperId}-q1`]: 'b' },
      });
      assert.equal(result?.marksBasis, 'practice');
    } finally {
      await db.mockTestAttempt.deleteMany({ where: { ownerToken: owner } });
      await db.mockTestSet.deleteMany({
        where: { id: `gate-ee:${sourcePaperId}` },
      });
      await db.mockQuestion.deleteMany({ where: { sourcePaperId } });
      await db.examRuleVersion.deleteMany({ where: { id: ruleId } });
      await db.$disconnect();
    }
  },
);
