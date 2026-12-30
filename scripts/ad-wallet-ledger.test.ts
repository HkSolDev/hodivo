import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { authDatabase } from './helpers/auth-database.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

test(
  'wallet ledger preserves balances, idempotency and transaction boundaries',
  { skip: !databaseUrl && 'Requires a local TEST_DATABASE_URL' },
  async (t) => {
    if (!databaseUrl) throw new Error('Missing test database.');
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(
        new URL(databaseUrl).hostname,
      ),
    );
    const { database, client } = await authDatabase(t, databaseUrl);
    const { postWalletEntry } = await import('../src/lib/ads/wallet-ledger.js');
    const user = randomUUID();
    const other = randomUUID();
    await database.authUser.createMany({
      data: [user, other].map((id) => ({
        id,
        name: 'Test',
        email: `${id}@example.test`,
      })),
    });
    type Input = Parameters<typeof postWalletEntry>[1];
    const post = (input: Input) =>
      database.$transaction((tx) => postWalletEntry(tx, input));
    const entry = (
      kind: Input['kind'],
      amountPaise: bigint,
      key: string = randomUUID(),
    ): Input => ({
      authUserId: user,
      kind,
      amountPaise,
      idempotencyKey: key,
    });
    const balance = async () =>
      (
        await database.adWallet.findUniqueOrThrow({
          where: { authUserId: user },
        })
      ).balancePaise;
    const entries = () =>
      database.adWalletEntry.findMany({ where: { authUserId: user } });

    // Holds `first` open until PostgreSQL reports that `second` is blocked by it.
    const contend = async (first: Input, second: Input) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let announce: (pid: number) => void = () => {};
      const posted = new Promise<number>((resolve) => (announce = resolve));
      const holder = database.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<
          [{ pid: number }]
        >`SELECT pg_backend_pid() AS pid`;
        const result = await postWalletEntry(tx, first);
        announce(pid);
        await held;
        return result;
      });
      const pid = await Promise.race([posted, holder.then(() => 0)]);
      const waiter = post(second);
      const both = Promise.all([holder, waiter]);
      let blocked = false;
      for (let tries = 0; !blocked && tries < 100; tries++) {
        await setTimeout(20);
        const { rows } = await client.query(
          'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
          [pid],
        );
        blocked = rows.length > 0;
      }
      release();
      const results = await both;
      assert.ok(blocked, 'The second post never waited for the first');
      return results.map((result) => result.outcome);
    };

    const topup = entry('TOPUP', 100n);
    assert.deepEqual(await post(topup), {
      outcome: 'posted',
      balancePaise: 100n,
    });
    assert.equal((await entries())[0].balanceAfterPaise, 100n);
    assert.deepEqual(await post(entry('RELEASE', 10n)), {
      outcome: 'posted',
      balancePaise: 110n,
    });
    assert.deepEqual(await post(topup), {
      outcome: 'duplicate',
      balancePaise: 110n,
    });
    for (const changed of [
      { authUserId: other },
      { kind: 'RELEASE' as const },
      { amountPaise: 101n },
      { campaignId: randomUUID() },
    ]) {
      assert.deepEqual(await post({ ...topup, ...changed }), {
        outcome: 'conflict',
      });
    }
    const count = (await entries()).length;
    for (const input of [
      entry('TOPUP', -1n),
      entry('RELEASE', -1n),
      entry('ALLOCATE', 1n),
      entry('REFUND', 1n),
      entry('ADJUSTMENT', 0n),
      entry('TOPUP', 0n),
      entry('RELEASE', 0n),
      entry('ALLOCATE', 0n),
      entry('REFUND', 0n),
      entry('TOPUP', 1n, ''),
    ])
      assert.deepEqual(await post(input), { outcome: 'invalid' });
    assert.equal((await entries()).length, count);
    assert.equal(await balance(), 110n);

    assert.deepEqual(await post(entry('ALLOCATE', -111n)), {
      outcome: 'insufficient',
      balancePaise: 110n,
    });
    assert.deepEqual(await post(entry('REFUND', -111n)), {
      outcome: 'insufficient',
      balancePaise: 110n,
    });
    assert.equal((await entries()).length, count);
    assert.equal(await balance(), 110n);
    assert.deepEqual(await post(entry('REFUND', -10n)), {
      outcome: 'posted',
      balancePaise: 100n,
    });
    assert.deepEqual(await post(entry('ADJUSTMENT', 1n)), {
      outcome: 'posted',
      balancePaise: 101n,
    });
    assert.deepEqual(await post(entry('ADJUSTMENT', -1n)), {
      outcome: 'posted',
      balancePaise: 100n,
    });

    assert.deepEqual(
      await contend(entry('ALLOCATE', -70n), entry('ALLOCATE', -70n)),
      ['posted', 'insufficient'],
    );
    assert.equal(await balance(), 30n);
    const same = entry('TOPUP', 20n);
    assert.deepEqual(await contend(same, same), ['posted', 'duplicate']);
    assert.equal(
      await database.adWalletEntry.count({
        where: { idempotencyKey: same.idempotencyKey },
      }),
      1,
    );
    assert.equal(await balance(), 50n);

    // `other` has no wallet yet: refusals must not create one, and first use can race.
    const forOther = (input: Input): Input => ({ ...input, authUserId: other });
    assert.deepEqual(await post(forOther(entry('ALLOCATE', -1n))), {
      outcome: 'insufficient',
      balancePaise: 0n,
    });
    assert.equal(
      await database.adWallet.count({ where: { authUserId: other } }),
      0,
    );
    assert.deepEqual(
      await contend(forOther(entry('TOPUP', 5n)), forOther(entry('TOPUP', 5n))),
      ['posted', 'posted'],
    );
    const shared = forOther(entry('ADJUSTMENT', 1n));
    assert.deepEqual(await contend(shared, { ...shared, authUserId: user }), [
      'posted',
      'conflict',
    ]);

    const campaignId = randomUUID();
    const release = { ...entry('RELEASE', 5n), campaignId };
    assert.equal((await post(release)).outcome, 'posted');
    for (const replayId of [campaignId, campaignId.toUpperCase()])
      assert.deepEqual(await post({ ...release, campaignId: replayId }), {
        outcome: 'duplicate',
        balancePaise: 55n,
      });
    for (const changedId of [randomUUID(), undefined])
      assert.deepEqual(await post({ ...release, campaignId: changedId }), {
        outcome: 'conflict',
      });
    const allocate = {
      ...entry('ALLOCATE', -5n),
      campaignId: campaignId.toUpperCase(),
    };
    assert.equal((await post(allocate)).outcome, 'posted');
    assert.equal(
      (await post({ ...allocate, campaignId })).outcome,
      'duplicate',
    );

    const large = BigInt(Number.MAX_SAFE_INTEGER) + 2n;
    const largeTopup = entry('TOPUP', large);
    assert.deepEqual(await post(largeTopup), {
      outcome: 'posted',
      balancePaise: large + 50n,
    });
    assert.deepEqual(await post(largeTopup), {
      outcome: 'duplicate',
      balancePaise: large + 50n,
    });
    const maxPaise = 2n ** 63n - 1n;
    const beforeOverflow = (await entries()).length;
    for (const amount of [maxPaise - large - 49n, maxPaise + 1n])
      assert.deepEqual(await post(entry('TOPUP', amount)), {
        outcome: 'invalid',
      });
    assert.equal((await entries()).length, beforeOverflow);
    assert.deepEqual(await post(entry('TOPUP', maxPaise - large - 50n)), {
      outcome: 'posted',
      balancePaise: maxPaise,
    });
    assert.deepEqual(await post(entry('REFUND', 50n - maxPaise)), {
      outcome: 'posted',
      balancePaise: 50n,
    });

    for (const isolationLevel of ['RepeatableRead', 'Serializable'] as const) {
      const strict = entry('TOPUP', 1n);
      await assert.rejects(
        database.$transaction((tx) => postWalletEntry(tx, strict), {
          isolationLevel,
        }),
        /READ COMMITTED/,
      );
      assert.equal(
        await database.adWalletEntry.count({
          where: { idempotencyKey: strict.idempotencyKey },
        }),
        0,
      );
    }

    const rolledBack = entry('TOPUP', 25n);
    await assert.rejects(
      database.$transaction(async (tx) => {
        assert.deepEqual(await postWalletEntry(tx, rolledBack), {
          outcome: 'posted',
          balancePaise: 75n,
        });
        throw new Error('caller rollback');
      }),
      /caller rollback/,
    );
    assert.equal(
      await database.adWalletEntry.count({
        where: { idempotencyKey: rolledBack.idempotencyKey },
      }),
      0,
    );
    assert.equal(await balance(), 50n);
    await assert.rejects(
      database.adWallet.update({
        where: { authUserId: user },
        data: { balancePaise: -1n },
      }),
    );
    assert.equal(await balance(), 50n);
    assert.equal(
      (await entries()).reduce((sum, item) => sum + item.amountPaise, 0n),
      await balance(),
    );
  },
);
