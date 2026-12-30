import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../../generated/prisma/index.js';
import type { LockedCampaignRow } from '../ad-campaign-reservation.js';
import { postWalletEntry } from './wallet-ledger.js';

export function isAdWalletEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.HODIVO_AD_WALLET_ENABLED === '1';
}

// Moves money between the wallet and a campaign so the campaign would hold
// `targetPaise`, and returns the shortfall (0 when the money moved). The caller
// must already hold the campaign lock and save `fundedPaise` in this transaction.
export async function moveCampaignFunds(
  tx: Prisma.TransactionClient,
  campaignId: string,
  campaign: LockedCampaignRow,
  targetPaise: bigint,
  idempotencyKey: string = randomUUID(),
): Promise<bigint> {
  const amountPaise = campaign.fundedPaise - targetPaise;
  if (amountPaise === 0n) return 0n;
  const result = await postWalletEntry(tx, {
    authUserId: campaign.authUserId,
    kind: amountPaise > 0n ? 'RELEASE' : 'ALLOCATE',
    amountPaise,
    idempotencyKey,
    campaignId,
  });
  if (result.outcome === 'insufficient')
    return -amountPaise - result.balancePaise;
  // Anything else would change the campaign without its money: roll back.
  if (result.outcome !== 'posted')
    throw new Error(`Unexpected wallet outcome: ${result.outcome}`);
  return 0n;
}
