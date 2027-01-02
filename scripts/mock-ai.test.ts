import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agreesWithKey,
  explanationPrompt,
  parseExplanation,
} from '../src/lib/mock-ai/explanation.js';
import { indiaDay } from '../src/lib/mock-ai/limits.js';
import { questionFingerprint } from '../src/lib/mock-ai/question.js';
import type { DbMockTestStoredQuestion } from '../src/lib/mock-test-store/snapshots.js';

process.env.DATABASE_URL ??= 'postgresql://unused@127.0.0.1:1/unused';
const { chooseExplanation } =
  await import('../src/lib/mock-ai/explanations.js');

const question = {
  id: 'q1',
  questionType: 'single-choice',
  prompt: 'Two plus two?',
  options: [
    { id: 'a', text: '3' },
    { id: 'b', text: '4' },
  ],
  correctOptionId: 'b',
} as unknown as DbMockTestStoredQuestion;

const reply = (correct: string) =>
  JSON.stringify({
    idea: 'Add.',
    steps: ['2 + 2 = 4'],
    options: ['a', 'b'].map((id) => ({
      id,
      correct: id === correct,
      why: 'x',
    })),
    finalAnswer: correct,
    remember: 'Count.',
  });

test('an explanation is accepted only when it matches the answer key', () => {
  assert.equal(agreesWithKey(question, parseExplanation(reply('b'))!), true);
  assert.equal(agreesWithKey(question, parseExplanation(reply('a'))!), false);
  const nat = {
    questionType: 'nat',
    natMin: 1.9,
    natMax: 2.1,
    options: [],
  } as unknown as DbMockTestStoredQuestion;
  const content = parseExplanation(reply('b'))!;
  assert.equal(agreesWithKey(nat, { ...content, finalAnswer: '2' }), true);
  assert.equal(agreesWithKey(nat, { ...content, finalAnswer: '3' }), false);
});

test('a broken reply is rejected', () => {
  assert.equal(parseExplanation('not json'), null);
  assert.equal(parseExplanation('{"idea":"only"}'), null);
});

test('the prompt does not give the AI the answer key', () => {
  const marked = { ...question, correctOptionId: 'SECRET' };
  assert.doesNotMatch(explanationPrompt(marked, false), /SECRET/);
});

test('correcting the answer changes the fingerprint', () => {
  assert.notEqual(
    questionFingerprint(question),
    questionFingerprint({ ...question, correctOptionId: 'a' }),
  );
});

test('daily limits reset at midnight in India', () => {
  assert.equal(indiaDay(Date.UTC(2027, 0, 1, 18, 29)), '2027-01-01');
  assert.equal(indiaDay(Date.UTC(2027, 0, 1, 18, 31)), '2027-01-02');
});

const now = Date.UTC(2027, 0, 2);
const row = (
  variant: number,
  extra: {
    status?: string;
    up?: number;
    mine?: boolean;
    owner?: string;
  } = {},
) =>
  ({
    id: `e${variant}`,
    variant,
    status: extra.status ?? 'SHOWN',
    ownerUserId: extra.owner ?? 'someone',
    upCount: extra.up ?? 0,
    downCount: 0,
    createdAt: new Date(now + variant),
    updatedAt: new Date(now),
    votes:
      extra.mine === undefined
        ? []
        : [{ authUserId: 'me', helpful: extra.mine }],
  }) as never;

const choose = (rows: never[], seen: string[] = []) =>
  chooseExplanation(rows, 'me', seen, now);

test('the first click writes row 1', () => {
  const choice = choose([]);
  assert.equal(choice.canWrite, true);
  assert.equal(choice.nextVariant, 1);
});

test('the best saved one is shown before anything is written', () => {
  const choice = choose([row(1), row(2, { up: 3 })]);
  assert.equal(choice.unseen?.id, 'e2');
  assert.equal(choice.canWrite, false);
});

test('a fourth is written only after disliking all three', () => {
  const three = [row(1), row(2), row(3)];
  assert.equal(choose(three, ['e1', 'e2', 'e3']).canWrite, false);
  const disliked = [1, 2, 3].map((v) => row(v, { mine: false }));
  assert.equal(choose(disliked).canWrite, true);
});

test('nothing is written past five', () => {
  const rows = [1, 2, 3, 4, 5].map((v) => row(v, { mine: false }));
  assert.equal(choose(rows).canWrite, false);
});

test("another user's private explanation stays hidden", () => {
  const choice = choose([row(4, { status: 'PRIVATE' })]);
  assert.equal(choice.unseen, undefined);
});

test('a failed row is retried instead of using up a new one', () => {
  assert.equal(choose([row(1, { status: 'FAILED' })]).stale?.id, 'e1');
});
