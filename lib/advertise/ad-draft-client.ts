import { fitImage } from '@/lib/prepare-file/image';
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

const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,';
const AD_IMAGE_TARGET_KB = 120;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode a JPEG.'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Could not encode a JPEG.'));
    };
    reader.readAsDataURL(blob);
  });
}

async function loadImageBlob(
  source: File | string,
  signal?: AbortSignal,
): Promise<Blob> {
  if (typeof source === 'string') {
    const response = await fetch(source, signal ? { signal } : undefined);
    if (!response.ok) throw new Error('Could not read the selected image.');
    return response.blob();
  }
  return source;
}

export async function compressAdImage(
  source: File | string,
  signal?: AbortSignal,
): Promise<string> {
  const blob = await loadImageBlob(source, signal);
  signal?.throwIfAborted();
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: 'from-image',
  });
  try {
    const result = await fitImage(
      bitmap,
      AD_IMAGE_TARGET_KB,
      signal ?? new AbortController().signal,
      undefined,
      700,
    );
    if (result.blob.size > AD_IMAGE_LIMIT_KB * 1000) {
      throw new Error('Choose a smaller image.');
    }
    const dataUrl = await blobToDataUrl(result.blob);
    if (!dataUrl.startsWith(JPEG_DATA_URL_PREFIX)) {
      throw new Error('Could not encode a JPEG.');
    }
    return dataUrl;
  } finally {
    bitmap.close();
  }
}

// Saves artwork for the selected sizes only (each size's own upload, or the first
// uploaded image reused) to avoid orphan keys. Images are never cropped.
export async function persistAdDraft(
  id: string,
  creative: Omit<SavedAd, 'artwork'>,
  uploads: Record<AdSizeId, AdUploadSummary | null>,
) {
  const artwork: SavedAd['artwork'] = {};
  if (creative.format === 'image') {
    const fallbackUpload =
      AD_SIZES.map((size) => uploads[size.id]).find(
        (upload) => upload !== null,
      ) ?? null;
    for (const sizeId of creative.sizes) {
      const source = uploads[sizeId] ?? fallbackUpload;
      if (!source) continue;
      artwork[sizeId] = source.url.startsWith(JPEG_DATA_URL_PREFIX)
        ? source.url
        : await compressAdImage(source.url);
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
