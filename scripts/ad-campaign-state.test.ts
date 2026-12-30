import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { PrismaClient } from '../generated/prisma/index.js';
import { prisma } from '../src/db.js';
import {
  deleteOwnedCampaign,
  MAX_REJECTED_REASON_LENGTH,
  normalizeRejectedReason,
  pauseOwnedCampaign,
  rejectCampaign,
  restoreCampaign,
  resumeOwnedCampaign,
} from '../src/lib/ad-campaign-state.js';
import { syncAdvertiser } from '../src/lib/ad-replica.js';
import type { LockedCampaignRow } from '../src/lib/ad-campaign-reservation.js';

function mockPrismaTransaction(
  t: test.TestContext,
  lockedRow: LockedCampaignRow | undefined,
  options: { paymentOrderExists?: boolean } = {},
) {
  const updates: Array<Record<string, unknown>> = [];
  const outboxWrites: Array<Record<string, unknown>> = [];

  const fakeTx = {
    $queryRaw: async () => (lockedRow ? [lockedRow] : []),
    adCampaignPaymentOrder: {
      findUnique: async () =>
        options.paymentOrderExists ? { id: randomUUID() } : null,
    },
    adCampaign: {
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        updates.push(data);
        const row = lockedRow ?? {
          authUserId: 'owner-1',
          budgetPaise: 10000n,
          fundedPaise: 0n,
          spentPaise: 0n,
          razorpayOrderId: null,
          deliveryState: 'active',
          pausedAt: null,
          deletedAt: null,
        };
        return {
          id: where.id,
          draftId: randomUUID(),
          creative: { headline: 'State test ad' },
          budgetPaise: row.budgetPaise,
          fundedPaise: row.fundedPaise,
          spentPaise: row.spentPaise,
          qualifiedViews: 0,
          qualifiedClicks: 0,
          razorpayOrderId: row.razorpayOrderId,
          paymentOrder: null,
          deliveryState:
            (data.deliveryState as string | undefined) ?? row.deliveryState,
          pausedAt:
            'pausedAt' in data ? (data.pausedAt as Date | null) : row.pausedAt,
          rejectedReason:
            'rejectedReason' in data
              ? (data.rejectedReason as string | null)
              : null,
        };
      },
    },
    syncOutbox: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        outboxWrites.push(data);
        return data;
      },
    },
  };

  const prevDesc = Object.getOwnPropertyDescriptor(prisma, '$transaction');
  Object.defineProperty(prisma, '$transaction', {
    value: async (fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx),
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (prevDesc) Object.defineProperty(prisma, '$transaction', prevDesc);
    else Reflect.deleteProperty(prisma, '$transaction');
  });

  return { updates, outboxWrites };
}

function makeLockedRow(
  overrides: Partial<LockedCampaignRow> = {},
): LockedCampaignRow {
  return {
    authUserId: 'owner-1',
    budgetPaise: 10000n,
    fundedPaise: 0n,
    spentPaise: 0n,
    razorpayOrderId: null,
    deliveryState: 'active',
    pausedAt: null,
    deletedAt: null,
    imageRemoved: false,
    ...overrides,
  };
}

test('normalizeRejectedReason handles null, blank, valid trimmed, >300 chars, and non-strings', () => {
  assert.equal(normalizeRejectedReason(undefined), null);
  assert.equal(normalizeRejectedReason(null), null);
  assert.equal(normalizeRejectedReason('   \t\n  '), null);
  assert.equal(
    normalizeRejectedReason('  Misleading medical claim  '),
    'Misleading medical claim',
  );
  assert.equal(
    normalizeRejectedReason('a'.repeat(MAX_REJECTED_REASON_LENGTH)),
    'a'.repeat(MAX_REJECTED_REASON_LENGTH),
  );
  assert.equal(
    normalizeRejectedReason('a'.repeat(MAX_REJECTED_REASON_LENGTH + 1)),
    undefined,
  );
  for (const invalid of [123, true, {}, ['bad']]) {
    assert.equal(normalizeRejectedReason(invalid), undefined);
  }
});

test('pauseOwnedCampaign transitions active -> paused and refuses paused, rejected, or deleted', async (t) => {
  const campaignId = randomUUID();
  {
    const { updates, outboxWrites } = mockPrismaTransaction(t, makeLockedRow());
    const result = await pauseOwnedCampaign('owner-1', campaignId);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.campaign.deliveryState, 'paused');
      assert.ok(result.campaign.pausedAt !== null);
    }
    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.deliveryState, 'paused');
    assert.ok(updates[0]?.pausedAt instanceof Date);
    assert.equal(outboxWrites.length, 1);
    assert.equal(outboxWrites[0]?.entityType, 'ADVERTISER');
    assert.equal(outboxWrites[0]?.entityId, 'owner-1');
  }

  for (const state of ['paused', 'rejected']) {
    mockPrismaTransaction(t, makeLockedRow({ deliveryState: state }));
    assert.deepEqual(await pauseOwnedCampaign('owner-1', campaignId), {
      ok: false,
      reason: 'conflict',
    });
  }

  mockPrismaTransaction(t, makeLockedRow({ deletedAt: new Date() }));
  assert.deepEqual(await pauseOwnedCampaign('owner-1', campaignId), {
    ok: false,
    reason: 'not_found',
  });
});

test('resumeOwnedCampaign transitions paused -> active and refuses active, rejected, or deleted', async (t) => {
  const campaignId = randomUUID();
  {
    const { updates, outboxWrites } = mockPrismaTransaction(
      t,
      makeLockedRow({ deliveryState: 'paused', pausedAt: new Date() }),
    );
    const result = await resumeOwnedCampaign('owner-1', campaignId);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.campaign.deliveryState, 'active');
      assert.equal(result.campaign.pausedAt, null);
    }
    assert.equal(updates[0]?.deliveryState, 'active');
    assert.equal(updates[0]?.pausedAt, null);
    assert.equal(outboxWrites.length, 1);
  }

  for (const state of ['active', 'rejected']) {
    mockPrismaTransaction(t, makeLockedRow({ deliveryState: state }));
    assert.deepEqual(await resumeOwnedCampaign('owner-1', campaignId), {
      ok: false,
      reason: 'conflict',
    });
  }

  mockPrismaTransaction(t, makeLockedRow({ deletedAt: new Date() }));
  assert.deepEqual(await resumeOwnedCampaign('owner-1', campaignId), {
    ok: false,
    reason: 'not_found',
  });
});

test('deleteOwnedCampaign blocks funded/reserved campaigns and soft-deletes unpaid or fully-spent campaigns', async (t) => {
  const campaignId = randomUUID();

  mockPrismaTransaction(
    t,
    makeLockedRow({ fundedPaise: 500n, spentPaise: 200n }),
  );
  assert.deepEqual(await deleteOwnedCampaign('owner-1', campaignId), {
    ok: false,
    reason: 'funded_delete_blocked',
  });

  mockPrismaTransaction(t, makeLockedRow({ razorpayOrderId: 'order_123' }));
  assert.deepEqual(await deleteOwnedCampaign('owner-1', campaignId), {
    ok: false,
    reason: 'funded_delete_blocked',
  });

  mockPrismaTransaction(t, makeLockedRow(), { paymentOrderExists: true });
  assert.deepEqual(await deleteOwnedCampaign('owner-1', campaignId), {
    ok: false,
    reason: 'funded_delete_blocked',
  });

  {
    const { updates, outboxWrites } = mockPrismaTransaction(t, makeLockedRow());
    const result = await deleteOwnedCampaign('owner-1', campaignId);
    assert.equal(result.ok, true);
    assert.equal(updates.length, 1);
    assert.ok(updates[0]?.deletedAt instanceof Date);
    assert.equal(updates[0]?.deliveryState, 'paused');
    assert.ok(updates[0]?.pausedAt instanceof Date);
    assert.equal(updates[0]?.unspentOnDeletePaise, null);
    assert.equal(outboxWrites.length, 1);
  }

  {
    const { updates } = mockPrismaTransaction(
      t,
      makeLockedRow({ fundedPaise: 1000n, spentPaise: 1000n }),
    );
    const result = await deleteOwnedCampaign('owner-1', campaignId);
    assert.equal(result.ok, true);
    assert.equal(updates[0]?.unspentOnDeletePaise, 0n);
  }
});

test('rejectCampaign and restoreCampaign enforce moderation transitions and reason validation', async (t) => {
  const campaignId = randomUUID();

  assert.deepEqual(await rejectCampaign(campaignId, 'x'.repeat(301)), {
    ok: false,
    reason: 'invalid_reason',
  });

  {
    const { updates, outboxWrites } = mockPrismaTransaction(t, makeLockedRow());
    const result = await rejectCampaign(campaignId, '  Policy violation  ');
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.campaign.deliveryState, 'rejected');
      assert.equal(result.campaign.rejectedReason, 'Policy violation');
      assert.equal(result.campaign.pausedAt, null);
    }
    assert.equal(updates[0]?.deliveryState, 'rejected');
    assert.ok(updates[0]?.rejectedAt instanceof Date);
    assert.equal(updates[0]?.rejectedReason, 'Policy violation');
    assert.equal(updates[0]?.pausedAt, null);
    assert.equal(outboxWrites.length, 1);
  }

  mockPrismaTransaction(t, makeLockedRow({ deliveryState: 'rejected' }));
  assert.deepEqual(await rejectCampaign(campaignId, null), {
    ok: false,
    reason: 'conflict',
  });

  {
    const { updates, outboxWrites } = mockPrismaTransaction(
      t,
      makeLockedRow({ deliveryState: 'rejected' }),
    );
    const result = await restoreCampaign(campaignId);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.campaign.deliveryState, 'paused');
      assert.equal(result.campaign.rejectedReason, null);
      assert.ok(result.campaign.pausedAt !== null);
    }
    assert.equal(updates[0]?.deliveryState, 'paused');
    assert.ok(updates[0]?.pausedAt instanceof Date);
    assert.equal(updates[0]?.rejectedAt, null);
    assert.equal(updates[0]?.rejectedReason, null);
    assert.equal(outboxWrites.length, 1);
  }

  for (const state of ['active', 'paused']) {
    mockPrismaTransaction(t, makeLockedRow({ deliveryState: state }));
    assert.deepEqual(await restoreCampaign(campaignId), {
      ok: false,
      reason: 'conflict',
    });
  }
});

test('syncAdvertiser copies all 6 delivery state and soft-delete columns to replica upsert', async () => {
  const authUserId = randomUUID();
  const campaignId = randomUUID();
  const pausedAt = new Date('2026-12-24T10:00:00.000Z');
  const rejectedAt = new Date('2026-12-24T11:00:00.000Z');
  const deletedAt = new Date('2026-12-24T12:00:00.000Z');
  const upserts: Array<{
    create: Record<string, unknown>;
    update: Record<string, unknown>;
  }> = [];

  const primary = {
    $transaction: async (
      fn: (source: {
        authUser: { findUnique: () => Promise<unknown> };
      }) => Promise<unknown>,
    ) =>
      fn({
        authUser: {
          findUnique: async () => ({
            id: authUserId,
            name: 'Owner',
            email: 'owner@example.test',
            accountTags: [],
            adDrafts: [],
            adCampaigns: [
              {
                id: campaignId,
                authUserId,
                draftId: randomUUID(),
                creative: { headline: 'Synced ad' },
                budgetPaise: 10000n,
                razorpayOrderId: null,
                razorpayPaymentId: null,
                fundedPaise: 0n,
                spentPaise: 0n,
                qualifiedViews: 0,
                qualifiedClicks: 0,
                deliveryState: 'rejected',
                pausedAt,
                rejectedAt,
                rejectedReason: 'Policy check',
                deletedAt,
                unspentOnDeletePaise: 0n,
                createdAt: new Date(),
                updatedAt: new Date(),
                paymentOrder: null,
              },
            ],
          }),
        },
      }),
  } as unknown as PrismaClient;

  const replica = {
    $transaction: async (
      fn: (tx: {
        $executeRaw: () => Promise<number>;
        authUser: { upsert: () => Promise<void> };
        adDraft: {
          deleteMany: () => Promise<void>;
          upsert: () => Promise<void>;
        };
        adCampaign: {
          deleteMany: () => Promise<void>;
          upsert: (args: {
            create: Record<string, unknown>;
            update: Record<string, unknown>;
          }) => Promise<void>;
        };
        adCampaignPaymentOrder: {
          deleteMany: () => Promise<void>;
          upsert: () => Promise<void>;
        };
      }) => Promise<unknown>,
    ) =>
      fn({
        $executeRaw: async () => 1,
        authUser: { upsert: async () => {} },
        adDraft: { deleteMany: async () => {}, upsert: async () => {} },
        adCampaign: {
          deleteMany: async () => {},
          upsert: async (args) => {
            upserts.push(args);
          },
        },
        adCampaignPaymentOrder: {
          deleteMany: async () => {},
          upsert: async () => {},
        },
      }),
  } as unknown as PrismaClient;

  await syncAdvertiser(authUserId, primary, replica);

  assert.equal(upserts.length, 1);
  for (const payload of [upserts[0]!.create, upserts[0]!.update]) {
    assert.equal(payload.deliveryState, 'rejected');
    assert.equal(payload.pausedAt, pausedAt);
    assert.equal(payload.rejectedAt, rejectedAt);
    assert.equal(payload.rejectedReason, 'Policy check');
    assert.equal(payload.deletedAt, deletedAt);
    assert.equal(payload.unspentOnDeletePaise, 0n);
  }
});
