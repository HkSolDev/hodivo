import { isNatQuestion } from '../mock-tests.js';
import { isNatAnswerInRange, parseNatAnswer } from '../mock-test-nat.js';
import type { DbMockTestStoredQuestion } from '../mock-test-store/snapshots.js';

// Pure: the prompt, the shape of the reply, and the check against the key.

export const PROMPT_VERSION = 3;

/** The student's "My language" choice. Each is saved and rated on its own. */
export type Language = 'en' | 'hi';

export type ExplanationContent = {
  idea: string;
  /** Absent on cards written before prompt 2, or when a picture would confuse. */
  analogy?: string;
  steps: string[];
  options: { id: string; correct: boolean; why: string }[];
  finalAnswer: string;
  remember: string;
};

export function questionText(q: DbMockTestStoredQuestion): string {
  return [
    q.prompt,
    ...q.options.map((o) => `(${o.id}) ${o.text}`),
    isNatQuestion(q) ? 'The answer is a number.' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// The key is deliberately absent, so a wrong key is caught instead of defended.
export function explanationPrompt(
  q: DbMockTestStoredQuestion,
  another: boolean,
  language: Language = 'en',
): string {
  return `You are a patient exam tutor who teaches the way CS50 is taught at Harvard: make the idea visible first, then build it up one small level at a time. Many students read in their second language.
Solve the question yourself, check your answer, then teach it so a student who got it wrong understands why.
- idea: the one thing to notice, in one sentence.
- analogy: one concrete everyday picture, ideally something you could act out in front of a class, that anyone in the world knows (tearing a phone book in half, a queue, stairs, sharing a pizza) and that works the same way as the idea, in at most two sentences; say where it stops working if it could mislead. Use "" when a picture would only confuse, such as a plain fact or a grammar rule.
- steps: 2 to 6 short steps, one move each. Start with the smallest version of the problem when that helps, then use the real numbers. Say why before how, and explain a hard word the first time.
- options: for each wrong one, name the mistake that leads a student to it. If there is no clear mistake, say why it does not fit.
- remember: one rule or shortcut to use in the exam.
Use short sentences. Never state a fact you are not sure of.
${
  language === 'hi'
    ? 'Write all explanation text in simple Hindi (Devanagari).'
    : 'Plain, simple English. If the question is written in Hindi, write in simple Hindi instead.'
}
Keep option ids, formulas and any quoted words exactly as they are. Write maths as LaTeX between single dollar signs.
${another ? 'Use a different approach and a different everyday picture from the obvious textbook one.\n' : ''}If information needed to answer is missing, reply {"missing": true}.
Reply with only this JSON:
{"idea": "one sentence", "analogy": "everyday picture or empty", "steps": ["one step each"], "options": [{"id": "option id", "correct": true, "why": "why right or wrong"}], "finalAnswer": "the number for a numerical question, else the correct option ids", "remember": "one rule or shortcut"}
For a numerical question use "options": [].

QUESTION
${questionText(q)}`;
}

const text = (value: unknown, max = 1500) =>
  typeof value === 'string' && value.trim() && value.length <= max
    ? value.trim()
    : null;

type Option = ExplanationContent['options'][number];

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

function parseOptions(value: unknown): Option[] | null {
  if (!Array.isArray(value)) return null;
  const options: Option[] = [];
  for (const item of value) {
    const { id, correct, why } = object(item);
    // The prompt lists options as "(b)", and some replies copy the brackets.
    const name = text(id)
      ?.replace(/^\(|\)$/g, '')
      .trim();
    const reason = text(why);
    if (!name || !reason || typeof correct !== 'boolean') return null;
    options.push({ id: name, correct, why: reason });
  }
  const unique = new Set(options.map((o) => o.id)).size === options.length;
  return unique ? options : null;
}

/** Null when the reply is not a usable explanation. */
export function parseExplanation(raw: string): ExplanationContent | null {
  let data: Record<string, unknown>;
  try {
    data = object(JSON.parse(raw));
  } catch {
    return null;
  }
  const idea = text(data.idea);
  const remember = text(data.remember);
  const options = parseOptions(data.options);
  if (!idea || !remember || !options) return null;
  const list: unknown[] = Array.isArray(data.steps) ? data.steps : [];
  const steps = list.flatMap((step) => text(step) ?? []);
  if (!list.length || list.length > 12 || steps.length !== list.length)
    return null;
  // For choices the answer comes from the ticks, so the two cannot disagree.
  const number =
    typeof data.finalAnswer === 'number'
      ? String(data.finalAnswer)
      : data.finalAnswer;
  const finalAnswer = options.length
    ? options
        .filter((o) => o.correct)
        .map((o) => o.id)
        .join(', ')
    : text(number, 200);
  if (!finalAnswer) return null;
  const analogy = text(data.analogy);
  return {
    idea,
    ...(analogy ? { analogy } : {}),
    steps,
    options,
    finalAnswer,
    remember,
  };
}

export function agreesWithKey(
  q: DbMockTestStoredQuestion,
  content: ExplanationContent,
): boolean {
  if (isNatQuestion(q)) {
    const answer = parseNatAnswer(content.finalAnswer);
    return (
      answer !== null &&
      typeof q.natMin === 'number' &&
      typeof q.natMax === 'number' &&
      isNatAnswerInRange(answer, q.natMin, q.natMax)
    );
  }
  const ids = content.options.map((o) => o.id);
  // Exactly the question's options: none missing, none invented.
  if (ids.length !== q.options.length) return false;
  if (q.options.some((o) => !ids.includes(o.id))) return false;
  const chosen = content.options.filter((o) => o.correct).map((o) => o.id);
  const key = q.correctOptionIds?.length
    ? q.correctOptionIds
    : [q.correctOptionId];
  // "Any of these" questions accept whichever listed answers the AI found.
  if (q.answerMatchMode === 'any')
    return chosen.length > 0 && chosen.every((id) => key.includes(id));
  return chosen.length === key.length && chosen.every((id) => key.includes(id));
}
