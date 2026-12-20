export const MIN_CAMPAIGN_BUDGET_PAISE = 100;
export const VIEW_COST_PAISE = 1;
export const CLICK_COST_PAISE = 50;

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
});

export function formatCampaignMoney(paise: number): string {
  const amount = BigInt(paise);
  const fraction = (amount % 100n).toString().padStart(2, '0');
  return rupees.format(amount / 100n).replace(/00$/, fraction);
}

export function getCampaignBudget(input: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;

  const paise = Number(match[1] + (match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < MIN_CAMPAIGN_BUDGET_PAISE)
    return null;

  return getCampaignDelivery(paise);
}

export function getCampaignDelivery(paise: number) {
  return {
    paise,
    views: Math.floor(paise / VIEW_COST_PAISE),
    clicks: Math.floor(paise / CLICK_COST_PAISE),
    // The click price already includes its billed view.
    viewsWithOneClick:
      1 + Math.floor((paise - CLICK_COST_PAISE) / VIEW_COST_PAISE),
  };
}
