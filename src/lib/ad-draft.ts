import {
  AD_IMAGE_LIMIT_KB,
  AD_SIZES,
  validateBusinessName,
  validateDescription,
  validateDestinationUrl,
  validateHeadline,
} from '../../lib/advertise/ad-sizes.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const sizeIds = new Set<string>(AD_SIZES.map(({ id }) => id));
const draftKeys = new Set([
  'format',
  'headline',
  'destinationUrl',
  'description',
  'businessName',
  'sizes',
  'artwork',
]);
const jpegDataUrl = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;

// Validates a base64 JPEG data URL against the size limit, round-trip base64
// encoding, and JPEG SOI/EOI magic bytes so untrusted artwork cannot smuggle
// non-JPEG payloads or oversized buffers into storage or image responses.
export function decodeJpegDataUrl(value: unknown): Buffer | null {
  if (typeof value !== 'string') return null;
  const encoded = jpegDataUrl.exec(value)?.[1];
  if (
    !encoded ||
    encoded.length > Math.ceil((AD_IMAGE_LIMIT_KB * 1000) / 3) * 4
  )
    return null;
  const bytes = Buffer.from(encoded, 'base64');
  if (
    bytes.toString('base64') !== encoded ||
    bytes.length > AD_IMAGE_LIMIT_KB * 1000 ||
    bytes.length < 5 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff ||
    bytes.at(-2) !== 0xff ||
    bytes.at(-1) !== 0xd9
  )
    return null;
  return bytes;
}

export function parseAdDraft(body: unknown) {
  if (!isRecord(body) || Object.keys(body).some((key) => !draftKeys.has(key)))
    return null;
  const {
    format,
    headline,
    destinationUrl,
    description,
    businessName,
    sizes,
    artwork,
  } = body;
  if (format !== 'image' && format !== 'text') return null;
  if (typeof headline !== 'string' || validateHeadline(headline)) return null;
  if (
    typeof destinationUrl !== 'string' ||
    destinationUrl.length > 2048 ||
    validateDestinationUrl(destinationUrl)
  )
    return null;
  const url = new URL(destinationUrl.trim());
  if (url.username || url.password) return null;
  if (typeof description !== 'string' || validateDescription(description))
    return null;
  if (typeof businessName !== 'string' || validateBusinessName(businessName))
    return null;
  if (
    !Array.isArray(sizes) ||
    sizes.length === 0 ||
    sizes.length > sizeIds.size ||
    new Set(sizes).size !== sizes.length ||
    !sizes.every(
      (size): size is string => typeof size === 'string' && sizeIds.has(size),
    )
  )
    return null;
  if (!isRecord(artwork)) return null;
  const images = Object.entries(artwork);
  if (format === 'text' ? images.length > 0 : images.length === 0) return null;
  const validatedArtwork: Record<string, string> = {};
  for (const [size, value] of images) {
    if (!sizeIds.has(size) || typeof value !== 'string') return null;
    if (!decodeJpegDataUrl(value)) return null;
    validatedArtwork[size] = value;
  }
  return {
    format,
    headline: headline.trim(),
    destinationUrl: destinationUrl.trim(),
    description: description.trim(),
    businessName: businessName.trim(),
    sizes,
    artwork: validatedArtwork,
  };
}
