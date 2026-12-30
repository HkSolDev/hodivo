export const MIN_CAMPAIGN_BUDGET_PAISE = 100;
// ₹1,00,000 per payment: limits a typing mistake or a disputed payment.
export const MAX_TOPUP_PAISE = 10_000_000;
export const VIEW_COST_PAISE = 1;
export const CLICK_COST_PAISE = 50;

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
});

// Rounds fractional paise to an integer and splits the sign before BigInt conversion
// so negative amounts format as '-₹1.50' (never '-₹0.00') and BigInt() never throws on floats or NaN.
export function formatCampaignMoney(paise: number): string {
  const normalized = Number.isFinite(paise) ? Math.round(paise) : 0;
  if (normalized === 0) return rupees.format(0);
  const sign = normalized < 0 ? '-' : '';
  const amount = BigInt(Math.abs(normalized));
  const fraction = (amount % 100n).toString().padStart(2, '0');
  return `${sign}${rupees.format(amount / 100n).replace(/00$/, fraction)}`;
}

// The same amount as plain text for an input, such as '1000.00'.
export function campaignMoneyInput(paise: number): string {
  return formatCampaignMoney(paise).replace(/[₹,]/g, '');
}

export function getCampaignBudget(input: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;

  const paise = Number(match[1] + (match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < MIN_CAMPAIGN_BUDGET_PAISE)
    return null;

  return getCampaignDelivery(paise);
}

// Computes estimated views and clicks from an integer paise budget. Below one
// click's cost (50 paise), all delivery estimates clamp to zero so the UI never
// shows negative or misleading counts.
export function getCampaignDelivery(paise: number) {
  const safePaise = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  if (safePaise < CLICK_COST_PAISE) {
    return {
      paise: safePaise,
      views: 0,
      clicks: 0,
      viewsWithOneClick: 0,
    };
  }
  return {
    paise: safePaise,
    views: Math.floor(safePaise / VIEW_COST_PAISE),
    clicks: Math.floor(safePaise / CLICK_COST_PAISE),
    // The click price already includes its billed view.
    viewsWithOneClick:
      1 + Math.floor((safePaise - CLICK_COST_PAISE) / VIEW_COST_PAISE),
  };
}
