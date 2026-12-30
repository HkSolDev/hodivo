import {
  runOwnerTransition,
  type CampaignTransitionResult,
} from '../ad-campaign-state.js';
import { moveCampaignFunds } from './campaign-funds.js';

// Makes `budgetPaise` the campaign's new total budget, paid from or returned to
// the wallet. The ledger key remembers the request, so a retry changes nothing.
export function setOwnedCampaignBudget(
  authUserId: string,
  campaignId: string,
  budgetPaise: bigint,
  requestId: string,
): Promise<CampaignTransitionResult> {
  return runOwnerTransition(authUserId, campaignId, async (tx, locked) => {
    const idempotencyKey = `budget:${campaignId}:${requestId}`;
    const applied = await tx.adWalletEntry.findUnique({
      where: { idempotencyKey },
      select: { id: true },
    });
    if (applied) return { ok: true, data: {} };
    if (locked.deliveryState === 'rejected')
      return { ok: false, reason: 'conflict' };
    if (budgetPaise < locked.spentPaise)
      return { ok: false, reason: 'below_spent' };

    const shortfallPaise = await moveCampaignFunds(
      tx,
      campaignId,
      locked,
      budgetPaise,
      idempotencyKey,
    );
    if (shortfallPaise > 0n)
      return { ok: false, reason: 'insufficient', shortfallPaise };
    return { ok: true, data: { budgetPaise, fundedPaise: budgetPaise } };
  });
}
