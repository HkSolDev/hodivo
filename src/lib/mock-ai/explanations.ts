import {
  Prisma,
  type MockExplanation,
  type MockExplanationVote,
  type PrismaClient,
} from '../../../generated/prisma/index.js';
import { publishPendingOutbox, recordSyncOutbox } from '../sync-outbox.js';
import {
  PROMPT_VERSION,
  agreesWithKey,
  explanationPrompt,
  parseExplanation,
  type Language,
  type ExplanationContent,
} from './explanation.js';
import { aiModel, type Generate } from './gemini.js';
import type { MockAiLimits } from './limits.js';
import { hasDiagram, type ReviewedQuestion } from './question.js';

// Which saved explanation to show, when to write one, and what a vote does.
// Reads come from the replica. The primary is only written to.

export const MAX_SHOWN = 3;
export const MAX_WRITTEN = 5;
const HIDE_AT = -2;
const STALE_WRITING_MS = 60_000;

export type VoteReason = 'wrong' | 'hard' | 'long';

type Row = MockExplanation & { votes: MockExplanationVote[] };
type Key = { questionId: string; fingerprint: string; language: string };

const isStale = (row: { status: string; updatedAt: Date }, now: number) =>
  row.status === 'FAILED' ||
  (row.status === 'WRITING' &&
    now - row.updatedAt.getTime() > STALE_WRITING_MS);

/** Writes and promotions for one question take turns, so limits hold. */
const lockQuestion = (
  tx: Prisma.TransactionClient,
  key: Pick<Key, 'questionId' | 'fingerprint'>,
) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`mockai:${key.questionId}:${key.fingerprint}`}, 0))`;

export type ExplanationView = {
  id: string;
  content: ExplanationContent;
  upCount: number;
  downCount: number;
  myVote: boolean | null;
};

export type ExplainResult =
  | { status: 'ready'; explanation: ExplanationView; canAsk: boolean }
  | { status: 'writing' | 'checking' | 'unavailable' | 'diagram' | 'failed' };

const score = (row: { upCount: number; downCount: number }) =>
  row.upCount - row.downCount;

const byBest = (a: Row, b: Row) =>
  score(b) - score(a) || a.createdAt.getTime() - b.createdAt.getTime();

const view = (row: Row, userId: string): ExplanationView => ({
  id: row.id,
  content: row.content as unknown as ExplanationContent,
  upCount: row.upCount,
  downCount: row.downCount,
  myVote: row.votes.find((v) => v.authUserId === userId)?.helpful ?? null,
});

/** Shown rows plus the user's own private ones, best first. */
export function visibleRows(rows: Row[], userId: string) {
  return rows
    .filter(
      (row) =>
        row.status === 'SHOWN' ||
        (row.status === 'PRIVATE' && row.ownerUserId === userId),
    )
    .sort(byBest);
}

export function chooseExplanation(
  rows: Row[],
  userId: string,
  seen: readonly string[],
  now = Date.now(),
) {
  const visible = visibleRows(rows, userId);
  const liked = visible.filter((row) => view(row, userId).myVote !== false);
  const unseen = liked.find((row) => !seen.includes(row.id));
  const shown = rows.filter((row) => row.status === 'SHOWN');
  const dislikedAll =
    shown.length > 0 &&
    shown.every((row) => view(row, userId).myVote === false);
  const stale = rows.find((row) => isStale(row, now));
  const nextVariant = Math.max(0, ...rows.map((row) => row.variant)) + 1;
  const room = Boolean(stale) || nextVariant <= MAX_WRITTEN;
  // A fourth is only for someone who disliked everything on offer.
  const wanted = shown.length < MAX_SHOWN || dislikedAll;
  return {
    unseen,
    visible,
    dislikedAll,
    stale,
    nextVariant,
    canWrite: !unseen && wanted && room,
    canAsk: liked.length > 1 || (wanted && room),
  };
}

export function createExplanations(deps: {
  primary: PrismaClient;
  replica: PrismaClient;
  generate: Generate | null;
  limits: Pick<MockAiLimits, 'takeWrite'>;
  model?: string;
}) {
  const { primary, replica, generate, limits } = deps;
  const model = deps.model ?? aiModel();

  const publish = () =>
    publishPendingOutbox({
      database: primary,
      entityTypes: ['MOCK_EXPLANATION'],
    }).catch(() => undefined);

  async function save(
    id: string,
    key: Key,
    data: Prisma.MockExplanationUpdateInput | 'publish',
  ) {
    const row = await primary.$transaction(async (tx) => {
      await lockQuestion(tx, key);
      let update = data;
      if (update === 'publish') {
        const shown = await tx.mockExplanation.count({
          where: { ...key, status: 'SHOWN' },
        });
        update = { status: shown < MAX_SHOWN ? 'SHOWN' : 'PRIVATE' };
      }
      const updated = await tx.mockExplanation.update({
        where: { id },
        data: update,
      });
      await recordSyncOutbox(tx, 'MOCK_EXPLANATION', id);
      return updated;
    });
    await publish();
    return row;
  }

  /**
   * Reserves a row, one writer per question. The check runs inside the write,
   * because the replica may be behind. Null means no row for this request.
   */
  async function reserve(
    key: Key,
    userId: string,
    dislikedAll: boolean,
    seenByReader: ReadonlySet<string>,
  ) {
    const id = await primary.$transaction(async (tx) => {
      await lockQuestion(tx, key);
      const { questionId, fingerprint, language } = key;
      const all = await tx.mockExplanation.findMany({
        where: { questionId, fingerprint },
      });
      if (all.some((row) => row.status === 'DISPUTED')) return null;
      const rows = all.filter((row) => row.language === language);
      const now = Date.now();
      const busy = rows.some(
        (row) =>
          // One was just written that this request has not read yet.
          (row.status === 'SHOWN' && !seenByReader.has(row.id)) ||
          (row.status === 'WRITING' && !isStale(row, now)),
      );
      const shown = rows.filter((row) => row.status === 'SHOWN').length;
      if (busy || (!dislikedAll && shown >= MAX_SHOWN)) return null;
      const data = {
        status: 'WRITING' as const,
        ownerUserId: userId,
        model,
        promptVersion: PROMPT_VERSION,
      };
      const stale = rows.find((row) => isStale(row, now));
      const variant = Math.max(0, ...rows.map((row) => row.variant)) + 1;
      if (!stale && variant > MAX_WRITTEN) return null;
      const row = stale
        ? await tx.mockExplanation.update({ where: { id: stale.id }, data })
        : await tx.mockExplanation.create({
            data: { ...key, ...data, variant },
          });
      await recordSyncOutbox(tx, 'MOCK_EXPLANATION', row.id);
      return row.id;
    });
    if (id) await publish();
    return id;
  }

  return {
    async explain(
      { question, fingerprint }: ReviewedQuestion,
      userId: string,
      seen: readonly string[] = [],
      language: Language = 'en',
    ): Promise<ExplainResult> {
      if (hasDiagram(question)) return { status: 'diagram' };
      const key = { questionId: question.id, fingerprint, language };
      const all = await replica.mockExplanation.findMany({
        where: { questionId: question.id, fingerprint },
        include: { votes: { where: { authUserId: userId } } },
      });
      const rows = all.filter((row) => row.language === language);
      // One disagreement with the key stops further calls until it is checked.
      if (all.some((row) => row.status === 'DISPUTED'))
        return { status: 'checking' };
      const choice = chooseExplanation(rows, userId, seen);
      const ready = (row: Row): ExplainResult => ({
        status: 'ready',
        explanation: view(row, userId),
        canAsk: choice.canAsk,
      });
      if (choice.unseen) return ready(choice.unseen);
      // Nothing new to write: move on to the next saved one.
      const again = () => {
        const { visible } = choice;
        if (!visible.length) return null;
        const last = visible.findIndex((row) => row.id === seen.at(-1));
        return ready(visible[(last + 1) % visible.length]);
      };
      if (!choice.canWrite) return again() ?? { status: 'writing' };
      if (!generate) return again() ?? { status: 'unavailable' };
      const known = rows.filter((row) => row.status === 'SHOWN');
      const id = await reserve(
        key,
        userId,
        choice.dislikedAll,
        new Set(known.map((row) => row.id)),
      );
      if (!id) return { status: 'writing' };
      // Only the request that got the row uses up the daily allowance.
      if (!(await limits.takeWrite())) {
        await save(id, key, { status: 'FAILED' });
        return again() ?? { status: 'unavailable' };
      }

      let content: ExplanationContent | null = null;
      let missing = false;
      try {
        const reply = await generate({
          turns: [
            {
              role: 'user',
              text: explanationPrompt(question, rows.length > 0, language),
            },
          ],
          json: true,
        });
        missing = /"missing"\s*:\s*true/.test(reply);
        content = parseExplanation(reply);
      } catch {
        content = null;
      }
      if (!missing && !content) {
        await save(id, key, { status: 'FAILED' });
        return { status: 'failed' };
      }
      if (!content || !agreesWithKey(question, content)) {
        await save(id, key, {
          status: 'DISPUTED',
          content: content ?? Prisma.DbNull,
        });
        return { status: 'checking' };
      }
      await save(id, key, { content });
      const row = await save(id, key, 'publish');
      return {
        status: 'ready',
        explanation: view({ ...row, votes: [] }, userId),
        canAsk: row.variant < MAX_WRITTEN,
      };
    },

    /** Null when there is no such explanation for this user to rate. */
    async vote(
      { question, fingerprint }: ReviewedQuestion,
      userId: string,
      vote: {
        explanationId: string;
        helpful: boolean;
        reason?: VoteReason | null;
      },
    ) {
      const { explanationId: id, helpful } = vote;
      const reason = helpful ? null : (vote.reason ?? null);
      const key = { questionId: question.id, fingerprint };
      const changed = await primary.$transaction(async (tx) => {
        await lockQuestion(tx, key);
        const found = await tx.mockExplanation.updateMany({
          where: {
            ...key,
            id,
            OR: [
              { status: 'SHOWN' },
              { status: 'PRIVATE', ownerUserId: userId },
            ],
          },
          data: { updatedAt: new Date() },
        });
        if (!found.count) return null;
        await tx.mockExplanationVote.upsert({
          where: {
            explanationId_authUserId: { explanationId: id, authUserId: userId },
          },
          create: { explanationId: id, authUserId: userId, helpful, reason },
          update: { helpful, reason },
        });
        const count = (value: boolean) =>
          tx.mockExplanationVote.count({
            where: { explanationId: id, helpful: value },
          });
        const upCount = await count(true);
        const downCount = await count(false);
        const row = await tx.mockExplanation.update({
          where: { id },
          data: { upCount, downCount },
        });
        const touched = [id];
        if (score(row) <= HIDE_AT) {
          await tx.mockExplanation.update({
            where: { id },
            data: { status: 'HIDDEN' },
          });
        } else if (row.status === 'PRIVATE' && helpful) {
          // A liked extra one replaces the weakest of the three.
          const shown = await tx.mockExplanation.findMany({
            where: { ...key, language: row.language, status: 'SHOWN' },
          });
          if (shown.length >= MAX_SHOWN) {
            const weakest = shown.sort((a, b) => score(a) - score(b))[0];
            await tx.mockExplanation.update({
              where: { id: weakest.id },
              data: { status: 'HIDDEN' },
            });
            touched.push(weakest.id);
          }
          await tx.mockExplanation.update({
            where: { id },
            data: { status: 'SHOWN' },
          });
        }
        for (const entity of touched) {
          await recordSyncOutbox(tx, 'MOCK_EXPLANATION', entity);
        }
        return { upCount, downCount, myVote: helpful };
      });
      if (changed) await publish();
      return changed;
    },
  };
}
