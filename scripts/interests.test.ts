import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import type { AccountTag, PrismaClient } from '../generated/prisma/index.js';
import type { AppAuth } from '../src/auth/auth.js';
import { listDigestUsers } from '../src/email-digest/digest-users.js';
import {
  addInterest,
  readSectionTag,
  receivesGovernmentEmail,
  type InterestDb,
} from '../src/lib/interests.js';
import { registerInterestsRoutes } from '../src/routes/interests.js';

interface TestUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  accountTags: AccountTag[];
  savedJobs: Array<{ postId: string }>;
  appliedJobs: Array<{ postId: string }>;
}

function matchesTagFilter(
  tags: AccountTag[],
  cond: Record<string, unknown>,
): boolean {
  if (typeof cond.has === 'string') {
    return tags.includes(cond.has as AccountTag);
  }
  if (Array.isArray(cond.hasSome)) {
    return (cond.hasSome as AccountTag[]).some((tag) => tags.includes(tag));
  }
  return true;
}

function matchesWhere(user: TestUser, where: Record<string, unknown>): boolean {
  if (where.emailVerified === true && !user.emailVerified) return false;
  if (
    where.accountTags &&
    typeof where.accountTags === 'object' &&
    !matchesTagFilter(
      user.accountTags,
      where.accountTags as Record<string, unknown>,
    )
  ) {
    return false;
  }
  if (Array.isArray(where.AND)) {
    const every = where.AND.every((clause) =>
      matchesWhere(user, clause as Record<string, unknown>),
    );
    if (!every) return false;
  }
  if (Array.isArray(where.OR)) {
    const anyMatch = where.OR.some((clause) =>
      matchesWhere(user, clause as Record<string, unknown>),
    );
    if (!anyMatch) return false;
  }
  if (where.NOT && typeof where.NOT === 'object') {
    if (matchesWhere(user, where.NOT as Record<string, unknown>)) return false;
  }
  if (where.id && typeof where.id === 'object') {
    const idFilter = where.id as { gt?: string };
    if (typeof idFilter.gt === 'string' && !(user.id > idFilter.gt)) {
      return false;
    }
  }
  return true;
}

function createFakeDigestDb(users: TestUser[]): PrismaClient {
  const db = {
    authUser: {
      findMany: (args: { where: Record<string, unknown>; take?: number }) => {
        const matched = users
          .filter((user) => matchesWhere(user, args.where))
          .sort((a, b) => a.id.localeCompare(b.id));
        return Promise.resolve(
          args.take ? matched.slice(0, args.take) : matched,
        );
      },
    },
  };
  return db as unknown as PrismaClient;
}

function createFakeInterestDb(initial: Map<string, AccountTag[]>): {
  db: InterestDb;
  users: Map<string, AccountTag[]>;
  writes: string[];
} {
  const users = new Map(
    [...initial.entries()].map(([id, tags]) => [id, [...tags]]),
  );
  const writes: string[] = [];
  const db = {
    authUser: {
      findUniqueOrThrow: (args: { where: { id: string } }) => {
        const tags = users.get(args.where.id);
        if (!tags) return Promise.reject(new Error('not found'));
        return Promise.resolve({ accountTags: [...tags] });
      },
    },
    $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join('?');
      writes.push(sql);
      if (!sql.includes('array_remove')) {
        const [keep, tag, userId] = values as [boolean, AccountTag, string];
        const tags = users.get(userId);
        if (tags && !tags.includes(tag)) {
          const gov: AccountTag[] =
            keep && !tags.includes('CORPORATE') && !tags.includes('GOVERNMENT')
              ? ['GOVERNMENT']
              : [];
          users.set(userId, [...tags, ...gov, tag]);
          return Promise.resolve(1);
        }
        return Promise.resolve(0);
      }
      if (sql.includes('array_remove')) {
        const wantGov = values[0] === true;
        const wantCorp = values[1] === true;
        const userId = values[2] as string;
        const tags = users.get(userId);
        if (!tags) return Promise.resolve(0);
        const kept: AccountTag[] = tags.filter(
          (tag) =>
            tag !== 'GOVERNMENT' &&
            tag !== 'CORPORATE' &&
            tag !== 'EMAIL_CHOSEN',
        );
        kept.push('EMAIL_CHOSEN');
        if (wantGov) kept.push('GOVERNMENT');
        if (wantCorp) kept.push('CORPORATE');
        users.set(userId, kept);
        return Promise.resolve(1);
      }
      return Promise.resolve(0);
    },
  };
  return { db: db as unknown as InterestDb, users, writes };
}

function createFakeAuth(
  origin: string,
  signedInUserId: string | null,
): AppAuth {
  const auth = {
    options: { baseURL: origin },
    api: {
      getSession: () =>
        Promise.resolve(
          signedInUserId
            ? {
                user: { id: signedInUserId },
                session: { expiresAt: new Date(Date.now() + 60_000) },
              }
            : null,
        ),
    },
  };
  return auth as unknown as AppAuth;
}

await test('digest excludes corporate-only, opted-out and advertiser accounts', async () => {
  const makeUser = (
    id: string,
    accountTags: AccountTag[],
    emailVerified = true,
  ): TestUser => ({
    id,
    email: `${id}@example.test`,
    name: id,
    emailVerified,
    accountTags,
    savedJobs: [],
    appliedJobs: [],
  });
  const db = createFakeDigestDb([
    makeUser('u-corp', ['CORPORATE']),
    makeUser('u-empty', []),
    makeUser('u-opted-out', ['EMAIL_CHOSEN']),
    makeUser('u-student-no-gov', ['STUDENT']),
    makeUser('u-adv-only', ['ADVERTISER']),
    makeUser('u-adv-gov', ['ADVERTISER', 'GOVERNMENT']),
    makeUser('u-unverified-gov', ['GOVERNMENT'], false),
    makeUser('u-gov', ['GOVERNMENT']),
    makeUser('u-both', ['GOVERNMENT', 'CORPORATE']),
    makeUser('u-student-adv-gov', ['STUDENT', 'ADVERTISER', 'GOVERNMENT']),
  ]);

  const result = await listDigestUsers(db, null);
  assert.deepEqual(
    result.users.map((user) => user.userId),
    ['u-both', 'u-empty', 'u-gov', 'u-student-adv-gov', 'u-student-no-gov'],
  );
  assert.equal(result.nextCursor, null);
});

await test('addInterest keeps an untagged account on government email', async () => {
  const store = createFakeInterestDb(
    new Map<string, AccountTag[]>([
      ['old', []],
      ['new', []],
    ]),
  );

  await addInterest(store.db, 'old', 'CORPORATE');
  await addInterest(store.db, 'old', 'CORPORATE');
  await addInterest(store.db, 'new', 'CORPORATE', true);

  assert.deepEqual(store.users.get('old'), ['GOVERNMENT', 'CORPORATE']);
  assert.deepEqual(store.users.get('new'), ['CORPORATE']);
});

await test('readSectionTag reads only government and corporate values', () => {
  assert.equal(readSectionTag(undefined), null);
  assert.equal(readSectionTag('a=1; hodivo_section=corporate'), 'CORPORATE');
  assert.equal(readSectionTag('hodivo_section=government; a=1'), 'GOVERNMENT');
  assert.equal(readSectionTag('hodivo_section=other'), null);
});

await test('/api/interests rejects another origin and bad bodies', async () => {
  const origin = 'https://hodivo.app';
  const store = createFakeInterestDb(
    new Map([['u1', ['ADVERTISER', 'GOVERNMENT']]]),
  );
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
  registerInterestsRoutes(app, createFakeAuth(origin, 'u1'), store.db);

  const getRes = await app.inject({ method: 'GET', url: '/api/interests' });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.headers['cache-control'], 'no-store');
  // An advertiser who never ticked the box is not mailed, so it shows unticked.
  assert.deepEqual(getRes.json(), { government: false, corporate: false });

  const badOrigin = await app.inject({
    method: 'PUT',
    url: '/api/interests',
    headers: { origin: 'https://evil.example' },
    payload: { government: false, corporate: true },
  });
  assert.equal(badOrigin.statusCode, 403);
  assert.equal(badOrigin.headers['cache-control'], 'no-store');

  const missingOrigin = await app.inject({
    method: 'PUT',
    url: '/api/interests',
    payload: { government: false, corporate: true },
  });
  assert.equal(missingOrigin.statusCode, 403);

  for (const payload of [
    {},
    { government: true },
    { government: 'yes', corporate: false },
    { government: true, corporate: false, extra: true },
    ['government'],
  ]) {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/interests',
      headers: { origin },
      payload,
    });
    assert.equal(res.statusCode, 400, JSON.stringify(payload));
  }
  assert.equal(store.writes.length, 0);

  const okRes = await app.inject({
    method: 'PUT',
    url: '/api/interests',
    headers: { origin },
    payload: { government: false, corporate: true },
  });
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.headers['cache-control'], 'no-store');
  assert.deepEqual(okRes.json(), { government: false, corporate: true });
  assert.deepEqual(store.users.get('u1'), [
    'ADVERTISER',
    'EMAIL_CHOSEN',
    'CORPORATE',
  ]);

  await app.close();
});

await test('/api/interests rejects unauthenticated requests', async () => {
  const store = createFakeInterestDb(new Map([['u1', ['GOVERNMENT']]]));
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
  registerInterestsRoutes(
    app,
    createFakeAuth('https://hodivo.app', null),
    store.db,
  );

  const res = await app.inject({ method: 'GET', url: '/api/interests' });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test('who gets the government email', () => {
  const cases: [AccountTag[], boolean][] = [
    [[], true],
    [['GOVERNMENT'], true],
    [['CORPORATE'], false],
    [['CORPORATE', 'GOVERNMENT'], true],
    [['EMAIL_CHOSEN'], false],
    [['ADVERTISER'], false],
    [['ADVERTISER', 'GOVERNMENT'], false],
    [['ADVERTISER', 'GOVERNMENT', 'EMAIL_CHOSEN'], true],
  ];
  for (const [tags, expected] of cases)
    assert.equal(receivesGovernmentEmail(tags), expected, tags.join(','));
});
