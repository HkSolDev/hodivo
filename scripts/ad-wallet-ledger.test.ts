import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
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
    const { database } = await authDatabase(t, databaseUrl);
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

    const spends = await Promise.all([
      post(entry('ALLOCATE', -70n)),
      post(entry('ALLOCATE', -70n)),
    ]);
    assert.deepEqual(spends.map((result) => result.outcome).sort(), [
      'insufficient',
      'posted',
    ]);
    assert.equal(await balance(), 30n);
    const same = entry('TOPUP', 20n);
    const duplicates = await Promise.all([post(same), post(same)]);
    assert.deepEqual(duplicates.map((result) => result.outcome).sort(), [
      'duplicate',
      'posted',
    ]);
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
    const firstUse = await Promise.all([
      post(forOther(entry('TOPUP', 5n))),
      post(forOther(entry('TOPUP', 5n))),
    ]);
    assert.deepEqual(
      firstUse.map((result) => result.outcome),
      ['posted', 'posted'],
    );
    const shared = entry('ADJUSTMENT', 1n);
    const crossUser = await Promise.all([post(shared), post(forOther(shared))]);
    assert.deepEqual(crossUser.map((result) => result.outcome).sort(), [
      'conflict',
      'posted',
    ]);
    if (crossUser[0].outcome === 'posted') await post(entry('ADJUSTMENT', -1n));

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
