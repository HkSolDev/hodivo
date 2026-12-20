import { CLICK_COST_PAISE, VIEW_COST_PAISE } from './campaign-budget.js';

export function decideAdDeliveryCharge(
  event: 'view' | 'click',
  delivery: { viewCounted: boolean; clickCounted: boolean },
  remainingPaise: bigint,
) {
  const counted =
    event === 'view' ? delivery.viewCounted : delivery.clickCounted;
  if (counted) return { outcome: 'duplicate', chargePaise: 0n } as const;

  // A queued view can arrive after its click. Count both events while charging only the click price in total.
  const viewCost = BigInt(VIEW_COST_PAISE);
  const chargePaise =
    event === 'view'
      ? delivery.clickCounted
        ? 0n
        : viewCost
      : BigInt(CLICK_COST_PAISE) - (delivery.viewCounted ? viewCost : 0n);

  if (chargePaise > remainingPaise)
    return { outcome: 'insufficient-balance', chargePaise: 0n } as const;

  return { outcome: 'counted', chargePaise } as const;
}
