import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCampaignRequest } from '../src/lib/ad-campaign.js';

test('campaign input requires a UUID and integer INR paise at or above ₹1', () => {
  const draftId = '30cef531-fe26-4efd-b061-c4cd77d900af';
  assert.deepEqual(parseCampaignRequest({ draftId, budgetPaise: 150 }), {
    draftId,
    budgetPaise: 150,
  });

  for (const budgetPaise of [
    99,
    100.5,
    '100',
    null,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.equal(parseCampaignRequest({ draftId, budgetPaise }), null);
  }
  assert.equal(
    parseCampaignRequest({ draftId: 'missing', budgetPaise: 100 }),
    null,
  );
  assert.equal(
    parseCampaignRequest({
      draftId,
      budgetPaise: 100,
      authUserId: 'someone-else',
    }),
    null,
  );
});
