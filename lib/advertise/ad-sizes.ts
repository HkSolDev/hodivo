export type AdSizeId = 'tall' | 'compact' | 'wide';

export type AdFormat = 'image' | 'text';

export interface AdSizeConfig {
  id: AdSizeId;
  label: string;
  shortLabel: string;
  specLabel: string;
  placementNote: string;
  aspectRatio: string | null;
  artworkHeightPx: number | null;
  previewMaxWidthPx: number;
}

export interface AdUploadSummary {
  url: string;
  name: string;
}

export interface ResolvedArtwork {
  url: string;
  sourceSizeId: AdSizeId;
  sourceLabel: string;
  isCroppedFallback: boolean;
}

export const HEADLINE_MAX_LENGTH = 70;
export const DESCRIPTION_MAX_LENGTH = 140;
export const BUSINESS_NAME_MAX_LENGTH = 40;

export const ACCEPTED_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const ACCEPTED_IMAGE_ACCEPT = ACCEPTED_IMAGE_TYPES.join(',');

export const AD_SIZES: readonly AdSizeConfig[] = [
  {
    id: 'tall',
    label: 'Tall card',
    shortLabel: 'Tall',
    specLabel: '6:5 (600×500 example)',
    placementNote: 'Job detail sidebar',
    aspectRatio: '6 / 5',
    artworkHeightPx: null,
    previewMaxWidthPx: 304,
  },
  {
    id: 'compact',
    label: 'Compact banner',
    shortLabel: 'Compact',
    specLabel: '96px artwork height',
    placementNote: 'Between exam results',
    aspectRatio: null,
    artworkHeightPx: 96,
    previewMaxWidthPx: 384,
  },
  {
    id: 'wide',
    label: 'Wide banner',
    shortLabel: 'Wide',
    specLabel: '96px artwork height, wide',
    placementNote: 'Below Papers catalogue',
    aspectRatio: null,
    artworkHeightPx: 96,
    previewMaxWidthPx: 640,
  },
];

export function getAdSizeById(sizeId: AdSizeId): AdSizeConfig {
  return AD_SIZES.find((size) => size.id === sizeId) ?? AD_SIZES[0];
}

export function validateHeadline(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter a headline for your ad.';
  if (value.length > HEADLINE_MAX_LENGTH) {
    return `Headline must be ${HEADLINE_MAX_LENGTH} characters or fewer.`;
  }
  return '';
}

export function extractHostname(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return '';
    return parsed.hostname;
  } catch {
    return '';
  }
}

export function validateDestinationUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter an HTTPS destination link.';
  if (!extractHostname(trimmed)) {
    return 'Enter a valid HTTPS URL (for example, https://example.com).';
  }
  return '';
}

export function validateDescription(value: string): string {
  if (value.length > DESCRIPTION_MAX_LENGTH) {
    return `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer.`;
  }
  return '';
}

export function validateBusinessName(value: string): string {
  if (value.length > BUSINESS_NAME_MAX_LENGTH) {
    return `Business name must be ${BUSINESS_NAME_MAX_LENGTH} characters or fewer.`;
  }
  return '';
}

export function validateImageFile(file: { type: string }): string {
  if (
    !ACCEPTED_IMAGE_TYPES.includes(
      file.type as (typeof ACCEPTED_IMAGE_TYPES)[number],
    )
  ) {
    return 'Choose a PNG, JPEG, or WebP image.';
  }
  return '';
}

export function resolvePreviewArtwork(
  targetSizeId: AdSizeId,
  uploads: Record<AdSizeId, AdUploadSummary | null>,
): ResolvedArtwork | null {
  const exact = uploads[targetSizeId];
  if (exact) {
    const exactConfig = getAdSizeById(targetSizeId);
    return {
      url: exact.url,
      sourceSizeId: targetSizeId,
      sourceLabel: exactConfig.label,
      isCroppedFallback: false,
    };
  }

  for (const candidate of AD_SIZES) {
    const upload = uploads[candidate.id];
    if (upload) {
      return {
        url: upload.url,
        sourceSizeId: candidate.id,
        sourceLabel: candidate.label,
        isCroppedFallback: true,
      };
    }
  }

  return null;
}

export const AD_IMAGE_LIMIT_KB = 200;
