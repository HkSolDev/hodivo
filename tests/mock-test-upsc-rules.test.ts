import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canEnableTimedMock,
  defaultMockTestRuleRegistry,
  resolveGeneratedMock,
  scoreQuestionsWithRule,
} from '../src/lib/mock-test-rules.js';
import { practicePace } from '../src/lib/mock-practice.js';
import {
  examMetadata,
  paperMetadata,
} from '../src/lib/mock-test-store/metadata.js';

const papers = [
  {
    examKey: 'upsc-cse',
    ruleId: 'upsc-cse-prelims-gs1-2025-v1',
    setSlug: 'upsc-cse-2025-prelims-gs1',
    cycle: 2025,
    sittingDate: '2025-05-25',
    questions: 100,
    maxMarks: 200,
    pace: 72,
  },
  {
    examKey: 'upsc-ese-ee',
    ruleId: 'upsc-ese-ee-prelims-paper-2-2026-v1',
    setSlug: 'upsc-ese-2026-prelims-ee',
    cycle: 2026,
    sittingDate: '2026-02-08',
    questions: 150,
    maxMarks: 300,
    pace: 72,
  },
];

for (const paper of papers) {
  test(`${paper.examKey} has official marking, timing and metadata`, () => {
    const rule = defaultMockTestRuleRegistry.getById(paper.ruleId);
    assert.ok(rule);
    assert.equal(rule.verificationStatus, 'verified');
    assert.deepEqual(rule.coveredCycles, [paper.cycle]);
    assert.equal(rule.totalQuestions, paper.questions);
    assert.equal(practicePace(rule), paper.pace);

    const sectionId = rule.sections[0]!.sectionId;
    const questions = Array.from({ length: paper.questions }, (_, index) => ({
      id: `q${index + 1}`,
      sourcePaperId: paper.setSlug,
      sourceQuestionNumber: index + 1,
      sectionId,
      topicId: null,
      language: 'en',
      prompt: 'Prompt',
      options: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
      ],
      correctOptionId: 'a',
      answerSource: 'official_final' as const,
      explanation: null,
    }));
    const { markingScale } = rule;
    const all = scoreQuestionsWithRule(
      questions,
      Object.fromEntries(questions.map((q) => [q.id, 'a'])),
      rule,
    );
    assert.equal(all.overallMarksScaled, paper.maxMarks * markingScale);
    // One wrong answer costs a third of the two marks.
    const wrong = scoreQuestionsWithRule(questions, { q1: 'b' }, rule);
    assert.equal(wrong.overallMarksScaled! * 3, -2 * markingScale);

    assert.equal(
      rule.sections.reduce((sum, section) => sum + section.questionQuota, 0),
      rule.totalQuestions,
    );
    // An empty or lopsided bank cannot fill the section quotas.
    assert.equal(canEnableTimedMock(rule, {}), false);
    const generated = resolveGeneratedMock(
      defaultMockTestRuleRegistry,
      {
        examKey: paper.examKey,
        stageId: 'prelims',
        paperTypeId: 'official-pyq',
        patternSelection: paper.ruleId,
      },
      questions,
    );
    assert.equal(generated.available, false);

    assert.equal(examMetadata(paper.examKey).groupId, 'upsc');
    const meta = paperMetadata(paper.examKey, paper.setSlug);
    assert.equal(meta.sittingDate, paper.sittingDate);
    assert.equal(meta.examCycleYear, paper.cycle);
    assert.equal(meta.stageLabel, 'Prelims');
  });
}
