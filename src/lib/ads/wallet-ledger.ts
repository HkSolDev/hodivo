import type {
  AdWalletEntryKind,
  Prisma,
} from '../../../generated/prisma/index.js';

type WalletEntryInput = {
  authUserId: string;
  kind: AdWalletEntryKind;
  amountPaise: bigint;
  idempotencyKey: string;
  campaignId?: string;
};

type WalletEntryResult =
  | { outcome: 'posted' | 'duplicate' | 'insufficient'; balancePaise: bigint }
  | { outcome: 'invalid' | 'conflict' };

const isAllowedAmount: Record<AdWalletEntryKind, (paise: bigint) => boolean> = {
  TOPUP: (paise) => paise > 0n,
  RELEASE: (paise) => paise > 0n,
  ALLOCATE: (paise) => paise < 0n,
  REFUND: (paise) => paise < 0n,
  ADJUSTMENT: (paise) => paise !== 0n,
};

const MAX_BIGINT_PAISE = 2n ** 63n - 1n;

// The caller owns the transaction so a campaign can change with the wallet.
export async function postWalletEntry(
  tx: Prisma.TransactionClient,
  input: WalletEntryInput,
): Promise<WalletEntryResult> {
  const { authUserId, kind, amountPaise, idempotencyKey } = input;
  const campaignId = input.campaignId?.toLowerCase() ?? null;
  if (!idempotencyKey || !isAllowedAmount[kind](amountPaise))
    return { outcome: 'invalid' };

  // Advisory locks also cover a wallet or key that has no row to lock yet.
  // Always user before key, so two posts for one user cannot deadlock.
  const [{ isolation }] = await tx.$queryRaw<[{ isolation: string }]>`
    SELECT current_setting('transaction_isolation') AS "isolation",
      pg_advisory_xact_lock(hashtextextended(${'ad-wallet:' + authUserId}, 0))::text
  `;
  // Stricter levels keep the snapshot taken before the wait and would read a stale balance.
  if (isolation !== 'read committed')
    throw new Error('postWalletEntry requires a READ COMMITTED transaction.');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'ad-wallet-key:' + idempotencyKey}, 0))`;

  const existing = await tx.adWalletEntry.findUnique({
    where: { idempotencyKey },
  });
  if (
    existing &&
    (existing.authUserId !== authUserId ||
      existing.kind !== kind ||
      existing.amountPaise !== amountPaise ||
      existing.campaignId !== campaignId)
  )
    return { outcome: 'conflict' };

  const wallet = await tx.adWallet.findUnique({ where: { authUserId } });
  const currentPaise = wallet?.balancePaise ?? 0n;
  if (existing) return { outcome: 'duplicate', balancePaise: currentPaise };

  const balancePaise = currentPaise + amountPaise;
  if (balancePaise < 0n)
    return { outcome: 'insufficient', balancePaise: currentPaise };
  if (balancePaise > MAX_BIGINT_PAISE) return { outcome: 'invalid' };

  await tx.adWallet.upsert({
    where: { authUserId },
    create: { authUserId, balancePaise },
    update: { balancePaise },
  });
  await tx.adWalletEntry.create({
    data: {
      authUserId,
      kind,
      amountPaise,
      campaignId,
      idempotencyKey,
      balanceAfterPaise: balancePaise,
    },
  });
  return { outcome: 'posted', balancePaise };
}
