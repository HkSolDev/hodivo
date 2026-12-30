import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../../lib/advertise/campaign-budget.js';
import { adUuid } from '../ad-artwork.js';

export type MoneyRequest = { paise: bigint; requestId: string };

// Reads `{ <field>: <whole paise>, requestId: <uuid> }` and nothing else.
export function parseMoneyRequest(
  body: unknown,
  field: 'amountPaise' | 'budgetPaise',
  maxPaise: number = Number.MAX_SAFE_INTEGER,
): MoneyRequest | null {
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 2)
    return null;
  const { [field]: paise, requestId } = body as Record<string, unknown>;
  if (
    typeof paise !== 'number' ||
    !Number.isSafeInteger(paise) ||
    paise < MIN_CAMPAIGN_BUDGET_PAISE ||
    paise > maxPaise ||
    typeof requestId !== 'string' ||
    !adUuid.test(requestId)
  )
    return null;
  return { paise: BigInt(paise), requestId };
}
