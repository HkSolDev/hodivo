import { createClient } from 'redis';

// Redis counts, because it is instant: fast clicking cannot slip past a limit.

export const CHAT_PER_DAY = 20;
const HISTORY_LENGTH = 10;
const KEEP_SECONDS = 90 * 24 * 60 * 60;
const DAY_KEY_SECONDS = 2 * 24 * 60 * 60;

// Check the student's and the site's day counters and add one to each, as a
// single step. The site counter never expires: public Redis evicts only keys
// with an expiry, and losing it would lift the ceiling on the bill.
const TAKE = `
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
if used >= tonumber(ARGV[1]) then return -1 end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[3]) then return -1 end
redis.call('INCR', KEYS[2])
redis.call('INCR', KEYS[1]); redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
return tonumber(ARGV[1]) - used - 1
`;

/** The date in India, where the daily limits reset. */
export const indiaDay = (now = Date.now()) =>
  new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function createMockAiLimits(
  url: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  const redis = createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 1000 },
  });
  redis.on('error', () => {});
  const connected = redis.connect().catch(() => {});
  const ready = async () => {
    await connected;
    return redis;
  };
  const chatKey = (userId: string) => `hodivo:mockai:d:${userId}:${indiaDay()}`;
  const historyKey = (userId: string, thread: string) =>
    `hodivo:mockai:h:${userId}:${thread}`;
  const writeCap = Number(env.MOCK_AI_DAILY_CAP) || 300;
  const chatCap = Number(env.MOCK_AI_CHAT_DAILY_CAP) || 1000;

  return {
    /**
     * Uses up one of the day's messages. Null when the limit is reached.
     * `refund` gives it back to the same day, even if the day changed.
     */
    async takeChat(userId: string) {
      const client = await ready();
      const key = chatKey(userId);
      const siteKey = `hodivo:mockai:chats:${indiaDay()}`;
      const left = Number(
        await client.eval(TAKE, {
          keys: [key, siteKey],
          arguments: [
            String(CHAT_PER_DAY),
            String(DAY_KEY_SECONDS),
            String(chatCap),
          ],
        }),
      );
      if (left < 0) return null;
      const refund = async () => {
        await client.decr(key);
        await client.decr(siteKey);
      };
      return { left, refund };
    },
    async chatLeft(userId: string) {
      const used = await (await ready()).get(chatKey(userId));
      return Math.max(0, CHAT_PER_DAY - Number(used ?? 0));
    },
    /** One site-wide cap on new explanations, so a bot cannot run up the bill. */
    async takeWrite() {
      const client = await ready();
      const key = `hodivo:mockai:writes:${indiaDay()}`;
      const count = await client.incr(key);
      // No expiry, for the same reason as the site's chat counter.
      return count <= writeCap;
    },
    async recentTurns(userId: string, thread: string) {
      const rows = await (
        await ready()
      ).lRange(historyKey(userId, thread), 0, -1);
      return rows.map(
        (row) => JSON.parse(row) as { role: string; text: string },
      );
    },
    async addTurns(
      userId: string,
      thread: string,
      turns: { role: string; text: string }[],
    ) {
      const client = await ready();
      const key = historyKey(userId, thread);
      await client.rPush(
        key,
        turns.map((turn) => JSON.stringify(turn)),
      );
      await client.lTrim(key, -HISTORY_LENGTH, -1);
      await client.expire(key, KEEP_SECONDS);
    },
    close() {
      if (redis.isOpen) redis.destroy();
    },
  };
}

export type MockAiLimits = ReturnType<typeof createMockAiLimits>;
