import { randomUUID } from 'node:crypto';
import type {
  AdCampaignPaymentMode,
  Prisma,
} from '../../../generated/prisma/index.js';
import type { LockedCampaignRow } from '../ad-campaign-reservation.js';
import { isLocalAdvertiserEnabled } from '../ad-artwork.js';
import { postWalletEntry } from './wallet-ledger.js';

export function isAdWalletEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.HODIVO_AD_WALLET_ENABLED === '1';
}

// Test payments may only become balance on a developer's machine, where live
// payments are impossible. Everywhere else the wallet holds live money only.
export function isSpendableMode(mode: AdCampaignPaymentMode) {
  return mode === 'LIVE' || isLocalAdvertiserEnabled();
}

// True once the wallet has funded this campaign or taken money back from it.
export async function hasWalletHistory(
  db: Prisma.TransactionClient,
  authUserId: string,
  campaignId: string,
) {
  const request = await db.adCampaignBudgetRequest.findFirst({
    where: { campaignId },
    select: { campaignId: true },
  });
  if (request) return true;
  const entry = await db.adWalletEntry.findFirst({
    where: { authUserId, campaignId },
    select: { id: true },
  });
  return entry !== null;
}

// Money in a campaign may move to the wallet only if it came from there or from
// a spendable payment. A test-funded or hand-seeded campaign keeps the rules it
// had before the wallet.
export async function campaignUsesWallet(
  tx: Prisma.TransactionClient,
  campaignId: string,
  campaign: Pick<LockedCampaignRow, 'authUserId' | 'fundedPaise'>,
) {
  if (!isAdWalletEnabled()) return false;
  if (campaign.fundedPaise === 0n || isLocalAdvertiserEnabled()) return true;
  const order = await tx.adCampaignPaymentOrder.findUnique({
    where: { campaignId },
    select: { mode: true, acceptedPaymentId: true },
  });
  if (order?.acceptedPaymentId) return isSpendableMode(order.mode);
  return hasWalletHistory(tx, campaign.authUserId, campaignId);
}

// Moves money between the wallet and a campaign so the campaign would hold
// `targetPaise`, and returns the shortfall (0 when the money moved). The caller
// must already hold the campaign lock and save `fundedPaise` in this transaction.
export async function moveCampaignFunds(
  tx: Prisma.TransactionClient,
  campaignId: string,
  campaign: LockedCampaignRow,
  targetPaise: bigint,
): Promise<bigint> {
  const amountPaise = campaign.fundedPaise - targetPaise;
  if (amountPaise === 0n) return 0n;
  const result = await postWalletEntry(tx, {
    authUserId: campaign.authUserId,
    kind: amountPaise > 0n ? 'RELEASE' : 'ALLOCATE',
    amountPaise,
    // The campaign lock and its state already stop a repeat.
    idempotencyKey: randomUUID(),
    campaignId,
  });
  if (result.outcome === 'insufficient')
    return -amountPaise - result.balancePaise;
  // Anything else would change the campaign without its money: roll back.
  if (result.outcome !== 'posted')
    throw new Error(`Unexpected wallet outcome: ${result.outcome}`);
  return 0n;
}
