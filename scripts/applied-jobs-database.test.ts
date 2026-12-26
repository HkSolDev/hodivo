import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { mockGoogle } from './helpers/google-fixture.js';
import { authDatabase } from './helpers/auth-database.js';
import { prisma } from '../src/db.js';
import { createAuth } from '../src/auth/auth.js';
import { buildApp } from '../src/app.js';

const connection = process.env.TEST_DATABASE_URL;

test(
  'isolated database: applied jobs transition, idempotency, concurrency, isolation, and cascade delete',
  { skip: !connection },
  async (t) => {
    const { database } = await authDatabase(t, connection!);
    for (const key of [
      'user',
      'education',
      'savedJob',
      'appliedJob',
      'post',
      'source',
      '$transaction',
    ] as const) {
      const original = Reflect.get(prisma, key);
      const value =
        key === '$transaction'
          ? database.$transaction.bind(database)
          : database[key];
      Object.defineProperty(prisma, key, { configurable: true, value });
      t.after(() =>
        Object.defineProperty(prisma, key, {
          configurable: true,
          value: original,
        }),
      );
    }

    for (const id of ['fixture-a', 'fixture-b', 'fixture-cascade']) {
      await database.authUser.create({
        data: { id, name: 'Fixture', email: `${id}@example.test` },
      });
    }

    const source = await database.source.create({
      data: {
        name: 'Fixture source',
        url: 'https://example.test/applied-notice',
      },
    });

    const [post1, post2, post3, postCascade] = await Promise.all([
      database.post.create({
        data: { sourceId: source.id, postName: 'Applied Test Job 1' },
      }),
      database.post.create({
        data: { sourceId: source.id, postName: 'Applied Test Job 2' },
      }),
      database.post.create({
        data: { sourceId: source.id, postName: 'Applied Test Job 3' },
      }),
      database.post.create({
        data: { sourceId: source.id, postName: 'Applied Cascade Job' },
      }),
    ]);

    const config = {
      origin: 'https://aptus.example',
      secret: 'fictional-test-only-secret-not-for-production-0123456789',
      googleClientId: 'example.apps.googleusercontent.com',
      googleClientSecret: 'fictional-client-secret',
    };
    mockGoogle(t, config.googleClientId);
    const auth = createAuth(config, database);

    const cookies = new Map<string, string>();
    for (const id of ['fixture-a', 'fixture-b']) {
      const token = randomUUID();
      await database.authSession.create({
        data: { userId: id, token, expiresAt: new Date(Date.now() + 60000) },
      });
      const signature = createHmac('sha256', config.secret)
        .update(token)
        .digest('base64');
      cookies.set(
        id,
        '__Secure-aptus.session_token=' +
          encodeURIComponent(`${token}.${signature}`),
      );
    }

    let identity: string | null = 'fixture-a';
    const app = buildApp(auth);
    t.after(() => app.close());

    const request = (
      method: 'GET' | 'PUT' | 'POST' | 'DELETE',
      url: string,
      origin = 'https://aptus.example',
    ) =>
      app.inject({
        method,
        url,
        headers: {
          origin,
          cookie: identity ? (cookies.get(identity) ?? '') : '',
        },
      });

    // 1. Save Job 1, then Apply -> 1 Applied entry, 0 Saved entries.
    assert.equal(
      (await request('PUT', `/api/saved-jobs/${post1.id}`)).statusCode,
      200,
    );
    assert.equal(
      await database.savedJob.count({
        where: { authUserId: 'fixture-a', postId: post1.id },
      }),
      1,
    );

    const firstApply = await request('PUT', `/api/applied-jobs/${post1.id}`);
    assert.equal(firstApply.statusCode, 200);
    const firstBody = firstApply.json();
    assert.equal(firstBody.applied, true);
    assert.equal(typeof firstBody.appliedAt, 'string');

    assert.equal(
      await database.appliedJob.count({
        where: { authUserId: 'fixture-a', postId: post1.id },
      }),
      1,
    );
    assert.equal(
      await database.savedJob.count({
        where: { authUserId: 'fixture-a', postId: post1.id },
      }),
      0,
    );

    // 2. Repeat Apply preserves the original appliedAt.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const repeatApply = await request('PUT', `/api/applied-jobs/${post1.id}`);
    assert.equal(repeatApply.statusCode, 200);
    assert.equal(repeatApply.json().appliedAt, firstBody.appliedAt);
    assert.equal(
      await database.appliedJob.count({
        where: { authUserId: 'fixture-a', postId: post1.id },
      }),
      1,
    );

    // 3. Save after Apply cannot re-add to SavedJob.
    const saveAfterApply = await request('PUT', `/api/saved-jobs/${post1.id}`);
    assert.equal(saveAfterApply.statusCode, 409);
    assert.equal(
      await database.savedJob.count({
        where: { authUserId: 'fixture-a', postId: post1.id },
      }),
      0,
    );

    // 4. Apply directly without saving first.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const directApply = await request('PUT', `/api/applied-jobs/${post2.id}`);
    assert.equal(directApply.statusCode, 200);
    assert.equal(
      await database.appliedJob.count({
        where: { authUserId: 'fixture-a', postId: post2.id },
      }),
      1,
    );
    assert.equal(
      await database.savedJob.count({
        where: { authUserId: 'fixture-a', postId: post2.id },
      }),
      0,
    );

    // 4b. GET /api/applied-jobs returns newest first with pagination.
    const listA = await request('GET', '/api/applied-jobs?page=1');
    assert.equal(listA.statusCode, 200);
    const listABody = listA.json();
    assert.equal(listABody.pagination.totalItems, 2);
    assert.deepEqual(
      listABody.data.map((item: { id: string }) => item.id),
      [post2.id, post1.id],
    );
    assert.equal(
      (await request('GET', '/api/applied-jobs?page=0')).statusCode,
      400,
    );

    // 5. Concurrent Save and Apply requests never leave job in both lists.
    await Promise.all([
      ...Array.from({ length: 4 }, () =>
        request('PUT', `/api/saved-jobs/${post3.id}`),
      ),
      ...Array.from({ length: 4 }, () =>
        request('PUT', `/api/applied-jobs/${post3.id}`),
      ),
    ]);
    assert.equal(
      await database.appliedJob.count({
        where: { authUserId: 'fixture-a', postId: post3.id },
      }),
      1,
    );
    assert.equal(
      await database.savedJob.count({
        where: { authUserId: 'fixture-a', postId: post3.id },
      }),
      0,
    );

    // 6. Validation & security checks.
    assert.equal(
      (await request('PUT', '/api/applied-jobs/invalid!id')).statusCode,
      400,
    );
    assert.equal(
      (await request('PUT', '/api/applied-jobs/missing_job_id')).statusCode,
      404,
    );
    assert.equal(
      (
        await request(
          'PUT',
          `/api/applied-jobs/${post1.id}`,
          'https://evil.example',
        )
      ).statusCode,
      403,
    );

    // 7. Signed-out requests rejected.
    identity = null;
    assert.equal(
      (await request('PUT', `/api/applied-jobs/${post1.id}`)).statusCode,
      401,
    );
    assert.equal((await request('GET', '/api/applied-jobs')).statusCode, 401);

    // 8. User isolation: fixture-b has independent saved/applied state.
    identity = 'fixture-b';
    assert.equal(
      (await request('GET', '/api/applied-jobs')).json().pagination.totalItems,
      0,
    );
    assert.equal(
      (await request('PUT', `/api/saved-jobs/${post1.id}`)).statusCode,
      200,
    );
    assert.equal(
      await database.savedJob.count({
        where: { authUserId: 'fixture-b', postId: post1.id },
      }),
      1,
    );
    assert.equal(
      await database.appliedJob.count({
        where: { authUserId: 'fixture-a', postId: post1.id },
      }),
      1,
    );

    // 9. Cascade deletion on Post and AuthUser.
    await database.appliedJob.create({
      data: { authUserId: 'fixture-cascade', postId: postCascade.id },
    });
    await database.appliedJob.create({
      data: { authUserId: 'fixture-cascade', postId: post1.id },
    });
    await database.post.delete({ where: { id: postCascade.id } });
    assert.equal(
      await database.appliedJob.count({ where: { postId: postCascade.id } }),
      0,
    );
    await database.authUser.delete({ where: { id: 'fixture-cascade' } });
    assert.equal(
      await database.appliedJob.count({
        where: { authUserId: 'fixture-cascade' },
      }),
      0,
    );
  },
);
