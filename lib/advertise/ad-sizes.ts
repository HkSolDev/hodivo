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
  exportWidthPx: number;
  exportHeightPx: number;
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
    specLabel: '6:5 (600×500)',
    placementNote: 'Job detail sidebar',
    aspectRatio: '6 / 5',
    artworkHeightPx: null,
    exportWidthPx: 600,
    exportHeightPx: 500,
    previewMaxWidthPx: 304,
  },
  {
    id: 'compact',
    label: 'Compact banner',
    shortLabel: 'Compact',
    specLabel: '2:1 banner (640×320)',
    placementNote: 'Between exam results',
    aspectRatio: '2 / 1',
    artworkHeightPx: 96,
    exportWidthPx: 640,
    exportHeightPx: 320,
    previewMaxWidthPx: 384,
  },
  {
    id: 'wide',
    label: 'Wide banner',
    shortLabel: 'Wide',
    specLabel: '5:2 wide (600×240)',
    placementNote: 'Below Papers catalogue',
    aspectRatio: '5 / 2',
    artworkHeightPx: 96,
    exportWidthPx: 600,
    exportHeightPx: 240,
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

// Computes a centered object-fit: cover crop rectangle so every exported banner
// fills its target aspect ratio cleanly without stretching or letterboxing.
export function computeCoverCrop(
  srcWidth: number,
  srcHeight: number,
  targetWidth: number,
  targetHeight: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const validInputs =
    Number.isFinite(srcWidth) &&
    srcWidth > 0 &&
    Number.isFinite(srcHeight) &&
    srcHeight > 0 &&
    Number.isFinite(targetWidth) &&
    targetWidth > 0 &&
    Number.isFinite(targetHeight) &&
    targetHeight > 0;
  const safeSrcW = Number.isFinite(srcWidth) && srcWidth > 0 ? srcWidth : 1;
  const safeSrcH = Number.isFinite(srcHeight) && srcHeight > 0 ? srcHeight : 1;
  if (!validInputs) {
    return { sx: 0, sy: 0, sw: safeSrcW, sh: safeSrcH };
  }

  const srcRatio = safeSrcW / safeSrcH;
  const targetRatio = targetWidth / targetHeight;

  if (srcRatio > targetRatio) {
    const sw = Math.min(safeSrcW, Math.max(1, safeSrcH * targetRatio));
    const sx = Math.max(0, (safeSrcW - sw) / 2);
    return { sx, sy: 0, sw, sh: safeSrcH };
  }

  if (srcRatio < targetRatio) {
    const sh = Math.min(safeSrcH, Math.max(1, safeSrcW / targetRatio));
    const sy = Math.max(0, (safeSrcH - sh) / 2);
    return { sx: 0, sy, sw: safeSrcW, sh };
  }

  return { sx: 0, sy: 0, sw: safeSrcW, sh: safeSrcH };
}

export const AD_IMAGE_LIMIT_KB = 200;

export interface AdImagePromptDetails {
  headline: string;
  description?: string;
  businessName?: string;
  destinationUrl?: string;
}

/**
 * Builds a high-converting, copy-ready image-generation prompt tailored to a
 * banner's exact export dimensions, placement context, and advertiser copy so
 * advertisers with no designer can produce sharp, legible ad artwork in any
 * external AI tool (ChatGPT, Gemini, Canva, Ideogram, etc.) at ₹0 API cost.
 */
export function buildAdImagePrompt(
  sizeId: AdSizeId,
  details: AdImagePromptDetails,
): string {
  const size = getAdSizeById(sizeId);
  const ratio = size.specLabel.split(' ')[0];
  const headline = details.headline.trim() || '[Your headline here]';
  const business = details.businessName?.trim();
  const description = details.description?.trim();
  const domain = extractHostname(details.destinationUrl ?? '');

  const isWide = sizeId === 'wide';
  const isCompact = sizeId === 'compact';
  const layoutGuidance = isWide
    ? 'Horizontal split composition: primary headline and brand cue on the left 65%, clean relevant visual motif on the right 35%.'
    : isCompact
      ? 'Scroll-stopping feed card composition: bold headline in the upper-left focal area with a crisp supporting visual accent on the right, optimized for quick mobile thumb-scroll reading.'
      : 'Vertical card composition: brand cue at top, bold 2–3 line headline in the upper-middle third, supporting visual in the lower third, clear breathing room on all sides.';

  const lines = [
    `Role: You are a senior performance-marketing art director designing a high-CTR digital display ad.`,
    `Deliverable: One finished, ready-to-publish PNG/JPEG ad creative.`,
    `Exact Canvas: ${size.exportWidthPx}×${size.exportHeightPx} px (strict ${ratio} aspect ratio).`,
    `Placement Context: ${size.placementNote} on Hodivo (an Indian government exam, jobs, and mock-test platform viewed mostly on mobile in bright light).`,
    '',
    'Exact Text to Render (spell verbatim, zero typos, zero extra invented copy):',
    `- Primary headline (dominant, highest contrast, readable at thumbnail size): "${headline}"`,
  ];
  if (description) {
    lines.push(
      `- Supporting line (secondary size, concise, crisp): "${description}"`,
    );
  }
  if (business) {
    lines.push(`- Brand name (clean subtle label): ${business}`);
  }
  if (domain) {
    lines.push(`- Destination domain (small trust cue): ${domain}`);
  }
  lines.push(
    '',
    `Composition: ${layoutGuidance}`,
    'Safe Zone: Keep all text and logos at least 10% inside every edge so nothing clips under responsive object-fit: cover cropping.',
    'Visual Direction: Clean modern editorial aesthetic, strong foreground/background contrast (WCAG AA+ legibility), single clear focal point, restrained 2–3 color palette that stands out cleanly against both white and dark UI surfaces, crisp geometric sans-serif typography.',
    'Do NOT include: watermarks, stock-photo badges, fake UI buttons or fake play icons, blurry gradients, cluttered collages, tiny unreadable footnotes, distorted letters, or any unrequested claims/discounts.',
  );
  return lines.join('\n');
}
