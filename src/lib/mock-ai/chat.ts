import type { PrismaClient } from '../../../generated/prisma/index.js';
import { publishPendingOutbox, recordSyncOutbox } from '../sync-outbox.js';
import { questionText, type ExplanationContent } from './explanation.js';
import type { Generate, Turn } from './gemini.js';
import type { MockAiLimits } from './limits.js';
import { hasDiagram, type ReviewedQuestion } from './question.js';

// The private "Ask a question" chat about one reviewed question.

export const MAX_MESSAGE_LENGTH = 500;

export type ChatResult =
  | { status: 'ready'; reply: string; left: number }
  | { status: 'limit' | 'unavailable' | 'diagram' | 'failed' };

/** The explanation card as the student sees it, with its steps numbered. */
function cardText(card: ExplanationContent): string {
  return [
    `Idea: ${card.idea}`,
    ...(card.analogy ? [`Analogy: ${card.analogy}`] : []),
    ...card.steps.map((step, index) => `Step ${index + 1}: ${step}`),
    ...card.options.map((option) => `Option ${option.id}: ${option.why}`),
    `Remember: ${card.remember}`,
    `Final answer: ${card.finalAnswer}`,
  ].join('\n');
}

export function chatInstructions(
  { question, picked }: ReviewedQuestion,
  card?: ExplanationContent,
): string {
  const key = question.correctOptionIds?.length
    ? question.correctOptionIds.join(', ')
    : question.correctOptionId || `${question.natMin} to ${question.natMax}`;
  return `You are a patient exam tutor. Answer only about the question below; politely refuse anything else.
Keep replies short and simple, at most about 120 words.
Answer the exact doubt first. When the student is confused or asks for simpler, use a small everyday example or analogy instead of repeating yourself.
If you cannot tell what the doubt is, ask one short question. Never state a fact you are not sure of. Write maths as LaTeX between single dollar signs.
Reply in the language and script of the student's latest message, even when earlier messages used another: English, Hindi in Devanagari, or Hinglish in Roman letters.
Write plain sentences with no Markdown: no asterisks, headings or bullet marks.
When a diagram helps or is asked for, draw it between two lines of \`\`\` with characters like │ ─ ● →, at most 32 characters wide, with short labels in Roman letters and no dollar signs inside.
The answer key says: ${key}. The student answered: ${[picked ?? 'nothing'].flat().join(', ')}.
If you think the key is wrong, say so plainly.
The written explanation the student can already see: ${question.explanation || 'none'}${card ? `\n\nAI EXPLANATION ON THE STUDENT'S SCREEN\n${cardText(card)}` : ''}

QUESTION
${questionText(question)}`;
}

export function createChat(deps: {
  primary: PrismaClient;
  replica: PrismaClient;
  generate: Generate | null;
  limits: MockAiLimits;
}) {
  const { primary, replica, generate, limits } = deps;

  return {
    async history({ question, fingerprint }: ReviewedQuestion, userId: string) {
      const [messages, left] = await Promise.all([
        replica.mockChatMessage.findMany({
          where: {
            authUserId: userId,
            questionId: question.id,
            fingerprint,
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { role: true, text: true },
        }),
        limits.chatLeft(userId),
      ]);
      return { messages, left };
    },

    async send(
      reviewed: ReviewedQuestion,
      userId: string,
      message: string,
      explanationId?: string,
    ): Promise<ChatResult> {
      const { question, fingerprint } = reviewed;
      if (hasDiagram(question)) return { status: 'diagram' };
      if (!generate) return { status: 'unavailable' };
      const taken = await limits.takeChat(userId);
      if (!taken) return { status: 'limit' };
      // A corrected question starts a new conversation.
      const thread = `${question.id}:${fingerprint}`;

      let reply: string;
      try {
        const earlier = await limits.recentTurns(userId, thread);
        // Only a card this student is allowed to see, for this question.
        const card = explanationId
          ? await replica.mockExplanation.findFirst({
              where: {
                id: explanationId,
                questionId: question.id,
                fingerprint,
                // Hidden ones too: a thumbs down does not clear the screen.
                OR: [
                  { status: { in: ['SHOWN', 'HIDDEN'] } },
                  { status: 'PRIVATE', ownerUserId: userId },
                ],
              },
              select: { content: true },
            })
          : null;
        // Not on the replica yet: better no charge than a blind answer.
        if (explanationId && !card) throw new Error('Card not found.');
        reply = await generate({
          system: chatInstructions(
            reviewed,
            card?.content as ExplanationContent | undefined,
          ),
          turns: [...(earlier as Turn[]), { role: 'user', text: message }],
        });
      } catch {
        await taken.refund();
        return { status: 'failed' };
      }
      const turns = [
        { role: 'user', text: message },
        { role: 'model', text: reply.slice(0, 4000) },
      ];
      const now = Date.now();
      try {
        await primary.$transaction(async (tx) => {
          for (const [index, turn] of turns.entries()) {
            const row = await tx.mockChatMessage.create({
              data: {
                ...turn,
                authUserId: userId,
                questionId: question.id,
                fingerprint,
                // One apart, so the question always sorts before its reply.
                createdAt: new Date(now + index),
              },
            });
            await recordSyncOutbox(tx, 'MOCK_CHAT', row.id);
          }
        });
      } catch (error) {
        // Nothing was saved, so the message does not count.
        await taken.refund();
        throw error;
      }
      // The reply is saved; a cache error must not hide it from the student.
      await limits.addTurns(userId, thread, turns).catch(() => undefined);
      await publishPendingOutbox({
        database: primary,
        entityTypes: ['MOCK_CHAT'],
      }).catch(() => undefined);
      return { status: 'ready', reply: turns[1].text, left: taken.left };
    },
  };
}
