import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const adUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function adArtworkDirectory(
  kind: 'draft' | 'campaign',
  authUserId: string,
  id: string,
) {
  // Keep campaign snapshots outside draft expiry cleanup.
  const owner = createHash('sha256').update(authUserId).digest('hex');
  const root =
    kind === 'draft'
      ? 'hodivo-local-ad-artwork'
      : 'hodivo-local-campaign-artwork';
  return join(tmpdir(), root, owner, id);
}

export const AD_DRAFT_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function getAdDraftCutoff() {
  return new Date(Date.now() - AD_DRAFT_LIFETIME_MS);
}

export function isLocalAdvertiserEnabled() {
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.HODIVO_LOCAL_AUTH === '1'
  );
}
