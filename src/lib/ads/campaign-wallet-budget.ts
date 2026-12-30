import {
  runOwnerTransition,
  type CampaignTransitionResult,
} from '../ad-campaign-state.js';
import { campaignUsesWallet, moveCampaignFunds } from './campaign-funds.js';

// Makes `budgetPaise` the campaign's new total budget, paid from or returned to
// the wallet. Each success saves its request, even when no money moved, so a late
// retry cannot bring an old budget back.
export function setOwnedCampaignBudget(
  authUserId: string,
  campaignId: string,
  budgetPaise: bigint,
  requestId: string,
): Promise<CampaignTransitionResult> {
  return runOwnerTransition(authUserId, campaignId, async (tx, locked) => {
    const applied = await tx.adCampaignBudgetRequest.findUnique({
      where: { campaignId_requestId: { campaignId, requestId } },
    });
    if (applied)
      return applied.budgetPaise === budgetPaise
        ? { ok: true, data: {} }
        : { ok: false, reason: 'conflict' };
    if (
      locked.deliveryState === 'rejected' ||
      !(await campaignUsesWallet(tx, campaignId, locked))
    )
      return { ok: false, reason: 'conflict' };
    if (budgetPaise < locked.spentPaise)
      return { ok: false, reason: 'below_spent' };

    const shortfallPaise = await moveCampaignFunds(
      tx,
      campaignId,
      locked,
      budgetPaise,
    );
    if (shortfallPaise > 0n)
      return { ok: false, reason: 'insufficient', shortfallPaise };
    await tx.adCampaignBudgetRequest.create({
      data: { campaignId, requestId, budgetPaise },
    });
    return { ok: true, data: { budgetPaise, fundedPaise: budgetPaise } };
  });
}
