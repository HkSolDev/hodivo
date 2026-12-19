import { paintImage } from '@/lib/prepare-file/canvas';
import {
  AD_IMAGE_LIMIT_KB,
  AD_SIZES,
  type AdFormat,
  type AdSizeId,
  type AdUploadSummary,
} from './ad-sizes';

export type SavedAd = {
  format: AdFormat;
  headline: string;
  destinationUrl: string;
  description: string;
  businessName: string;
  sizes: AdSizeId[];
  artwork: Partial<Record<AdSizeId, string>>;
};

import { ADVERTISER_STATUS_CHANGED } from './use-advertiser-status';

export type AdSummary = {
  draftId: string;
  headline: string;
} & (
  | { status: 'draft'; expiresAt: string }
  | { status: 'in-review'; expiresAt: null }
);

export async function readAdDraftResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      typeof body?.error === 'string' && body.error
        ? body.error
        : 'Could not complete the request. Try again.',
    );
  return body as T;
}

export async function deleteAdDraft(draftId: string) {
  await readAdDraftResponse(
    await fetch(`/api/ad-drafts/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    }),
  );
}

export async function persistAdDraft(
  id: string,
  creative: Omit<SavedAd, 'artwork'>,
  uploads: Record<AdSizeId, AdUploadSummary | null>,
) {
  const artwork: SavedAd['artwork'] = {};
  if (creative.format === 'image') {
    for (const { id } of AD_SIZES) {
      const upload = uploads[id];
      if (!upload) continue;
      if (upload.url.startsWith('data:image/jpeg;base64,')) {
        artwork[id] = upload.url;
        continue;
      }
      const response = await fetch(upload.url);
      const bitmap = await createImageBitmap(await response.blob());
      try {
        const scale = Math.min(1, 700 / Math.max(bitmap.width, bitmap.height));
        const { canvas } = paintImage(
          bitmap,
          Math.max(1, Math.round(bitmap.width * scale)),
          Math.max(1, Math.round(bitmap.height * scale)),
        );
        const jpeg = canvas.toDataURL('image/jpeg', 0.72);
        const prefix = 'data:image/jpeg;base64,';
        if (!jpeg.startsWith(prefix))
          throw new Error('Could not encode a JPEG.');
        if (atob(jpeg.slice(prefix.length)).length > AD_IMAGE_LIMIT_KB * 1000)
          throw new Error('Choose a smaller image.');
        artwork[id] = jpeg;
      } finally {
        bitmap.close();
      }
    }
  }

  const response = await fetch(`/api/ad-drafts/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...creative, artwork }),
  });
  await readAdDraftResponse(response);
  window.dispatchEvent(new Event(ADVERTISER_STATUS_CHANGED));
}
