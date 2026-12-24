import { createHash, createHmac } from 'node:crypto';
import { slugifySegment } from './job-slug.js';
import {
  BLOCKED_AGGREGATOR_HOSTS,
  isBlockedAggregatorUrl,
  isRecord,
  sanitizeOfficialUrl,
} from './researched-jobs-validation.js';

export {
  BLOCKED_AGGREGATOR_HOSTS,
  isBlockedAggregatorUrl,
  sanitizeOfficialUrl,
};

export interface R2CorsRule {
  AllowedOrigins: string[];
  AllowedMethods: string[];
  AllowedHeaders: string[];
  ExposeHeaders: string[];
}

export interface R2Config {
  endpoint: string;
  bucket?: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  service?: string;
  publicBaseUrl?: string;
}

export interface R2HeadResult {
  exists: boolean;
  sha256: string | null;
  sourceSha256: string | null;
  etag: string | null;
  contentLength: number | null;
}

// Error thrown when an R2 CopyObject request fails via HTTP status or XML error body.
export class R2CopyError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'R2CopyError';
    this.status = status;
    this.code = code;
  }
}

export interface UploadPdfToR2Result {
  key: string;
  publicUrl: string;
  sha256: string;
  sizeBytes: number;
  skipped: boolean;
}

export type DiagramImageExtension = 'png' | 'webp' | 'jpg';

export interface DetectedDiagramImage {
  readonly ext: DiagramImageExtension;
  readonly contentType: 'image/png' | 'image/webp' | 'image/jpeg';
}

export interface UploadDiagramImageToR2Result extends UploadPdfToR2Result {
  contentType: 'image/png' | 'image/webp' | 'image/jpeg';
  ext: DiagramImageExtension;
}

export const MAX_DIAGRAM_IMAGE_BYTES = 2 * 1024 * 1024;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50] as const;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const ALLOWED_DIAGRAM_EXTENSIONS = new Set<string>(['png', 'webp', 'jpg']);

const DEFAULT_PUBLIC_BASE_URL = 'https://files.hodivo.app';
const REQUIRED_ORIGINS = ['https://hodivo.app', 'http://localhost:3000'];
const REQUIRED_METHODS = ['GET', 'HEAD'];
const FORBIDDEN_METHODS = new Set(['PUT', 'POST', 'DELETE', 'PATCH']);
const REQUIRED_ALLOWED_HEADERS = ['Range', 'Content-Type'];
const REQUIRED_EXPOSE_HEADERS = [
  'Content-Length',
  'Content-Range',
  'Accept-Ranges',
  'ETag',
];

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    throw new Error(`R2 CORS rule field '${field}' must be a string array.`);
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new Error(`R2 CORS rule field '${field}' must be a string array.`);
    }
    out.push(item);
  }
  return out;
}

export function validateR2CorsConfig(raw: unknown): R2CorsRule[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('R2 CORS config must be a non-empty JSON array.');
  }

  return raw.map((entry, idx) => {
    if (!isRecord(entry)) {
      throw new Error(`R2 CORS rule[${idx}] must be an object.`);
    }
    const AllowedOrigins = asStringArray(
      entry.AllowedOrigins,
      'AllowedOrigins',
    );
    const AllowedMethods = asStringArray(
      entry.AllowedMethods,
      'AllowedMethods',
    );
    const AllowedHeaders = asStringArray(
      entry.AllowedHeaders,
      'AllowedHeaders',
    );
    const ExposeHeaders = asStringArray(entry.ExposeHeaders, 'ExposeHeaders');

    if (AllowedOrigins.includes('*')) {
      throw new Error('R2 CORS AllowedOrigins must not contain wildcard "*".');
    }
    for (const origin of REQUIRED_ORIGINS) {
      if (!AllowedOrigins.includes(origin)) {
        throw new Error(
          `R2 CORS AllowedOrigins is missing required origin: ${origin}`,
        );
      }
    }
    for (const method of AllowedMethods) {
      if (FORBIDDEN_METHODS.has(method.toUpperCase())) {
        throw new Error(
          `R2 CORS AllowedMethods must not allow mutating method '${method}'.`,
        );
      }
    }
    for (const method of REQUIRED_METHODS) {
      if (!AllowedMethods.includes(method)) {
        throw new Error(
          `R2 CORS AllowedMethods is missing required method: ${method}`,
        );
      }
    }
    for (const header of REQUIRED_ALLOWED_HEADERS) {
      if (!AllowedHeaders.includes(header)) {
        throw new Error(
          `R2 CORS AllowedHeaders is missing required header: ${header}`,
        );
      }
    }
    for (const header of REQUIRED_EXPOSE_HEADERS) {
      if (!ExposeHeaders.includes(header)) {
        throw new Error(
          `R2 CORS ExposeHeaders is missing required header: ${header}`,
        );
      }
    }

    return {
      AllowedOrigins,
      AllowedMethods,
      AllowedHeaders,
      ExposeHeaders,
    };
  });
}

export function assertOfficialPdfUrl(
  rawUrl: unknown,
  label = 'officialUrl',
): string {
  const sanitized = sanitizeOfficialUrl(rawUrl);
  if (sanitized) return sanitized;

  if (isBlockedAggregatorUrl(rawUrl)) {
    throw new Error(`${label} points to a blocked third-party aggregator URL.`);
  }
  throw new Error(
    `${label} must be a valid HTTP(S) URL without embedded credentials.`,
  );
}

export function sha256Hex(data: Buffer | Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function md5Hex(data: Buffer | Uint8Array): string {
  return createHash('md5').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

export function resolveR2Config(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<R2Config> = {},
): R2Config {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const rawEndpoint =
    overrides.endpoint?.trim() ||
    env.R2_ENDPOINT?.trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

  if (!rawEndpoint) {
    throw new Error(
      'Missing R2_ENDPOINT or R2_ACCOUNT_ID for Cloudflare R2 access.',
    );
  }

  const accessKeyId =
    overrides.accessKeyId?.trim() || env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey =
    overrides.secretAccessKey?.trim() || env.R2_SECRET_ACCESS_KEY?.trim() || '';

  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      'Missing R2_ACCESS_KEY_ID or R2_SECRET_ACCESS_KEY for R2 SigV4 signing.',
    );
  }

  const bucket = overrides.bucket?.trim() || env.R2_BUCKET?.trim() || undefined;
  const region = overrides.region?.trim() || env.R2_REGION?.trim() || 'auto';
  const service = overrides.service?.trim() || 's3';
  const publicBaseUrl = (
    overrides.publicBaseUrl?.trim() ||
    env.R2_PUBLIC_BASE_URL?.trim() ||
    DEFAULT_PUBLIC_BASE_URL
  ).replace(/\/+$/, '');

  return {
    endpoint: rawEndpoint.replace(/\/+$/, ''),
    bucket,
    accessKeyId,
    secretAccessKey,
    region,
    service,
    publicBaseUrl,
  };
}

export function buildPaperR2Key(
  examKey: string,
  slug: string,
  kind: 'question-paper' | 'answer-key',
): string {
  const normExamKey = slugifySegment(examKey);
  const normSlug = slugifySegment(slug, { maxLength: 100 });
  if (!normExamKey || !normSlug) {
    throw new Error(
      'examKey and slug must contain alphanumeric characters to build an R2 key.',
    );
  }
  return `papers/${normExamKey}/${normSlug}-${kind}.pdf`;
}

function hasMagicBytes(
  data: Buffer | Uint8Array,
  magic: readonly number[],
  offset = 0,
): boolean {
  if (data.length < offset + magic.length) return false;
  for (let i = 0; i < magic.length; i += 1) {
    if (data[offset + i] !== magic[i]) return false;
  }
  return true;
}

export function detectDiagramImageFormat(
  data: Buffer | Uint8Array,
): DetectedDiagramImage {
  if (hasMagicBytes(data, PNG_MAGIC)) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (
    hasMagicBytes(data, RIFF_MAGIC, 0) &&
    hasMagicBytes(data, WEBP_MAGIC, 8)
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  if (hasMagicBytes(data, JPEG_MAGIC)) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  throw new Error(
    'Refusing R2 upload: payload is not a valid PNG, WebP, or JPEG image.',
  );
}

export function buildDiagramR2Key(
  examKey: string,
  sourcePaperId: string,
  sha256: string,
  ext: DiagramImageExtension,
): string {
  const normExamKey = slugifySegment(examKey);
  const normPaperId = slugifySegment(sourcePaperId, { maxLength: 100 });
  if (!normExamKey || !normPaperId) {
    throw new Error(
      'examKey and sourcePaperId must contain alphanumeric characters to build a diagram R2 key.',
    );
  }
  const normSha = sha256.trim().toLowerCase();
  if (!SHA256_HEX_RE.test(normSha)) {
    throw new Error(
      'sha256 must be a 64-character lowercase or uppercase hexadecimal digest.',
    );
  }
  if (!ALLOWED_DIAGRAM_EXTENSIONS.has(ext)) {
    throw new Error(
      `Diagram R2 key extension must be one of 'png', 'webp', or 'jpg' (got '${String(ext)}').`,
    );
  }
  return `mock-diagrams/${normExamKey}/${normPaperId}/${normSha}.${ext}`;
}

function validateRelativeKey(key: string): string[] {
  if (
    !key ||
    key.startsWith('/') ||
    key.includes('\\') ||
    /[\u0000-\u001f\u007f]/u.test(key)
  ) {
    throw new Error(`Invalid R2 object key: ${key}`);
  }
  const segments = key.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error(`Unsafe R2 object key path segment: ${key}`);
  }
  return segments;
}

export function buildR2PublicUrl(
  key: string,
  publicBaseUrl = DEFAULT_PUBLIC_BASE_URL,
): string {
  const segments = validateRelativeKey(key);
  const encodedKey = segments.map((s) => encodeURIComponent(s)).join('/');
  const base = publicBaseUrl.trim().replace(/\/+$/, '');
  return `${base}/${encodedKey}`;
}

function buildS3ObjectUrl(config: R2Config, key: string): URL {
  const segments = validateRelativeKey(key);
  const encodedKey = segments.map((s) => encodeURIComponent(s)).join('/');
  const endpoint = config.endpoint.replace(/\/+$/, '');
  const pathSuffix = config.bucket
    ? `${encodeURIComponent(config.bucket)}/${encodedKey}`
    : encodedKey;
  return new URL(`${endpoint}/${pathSuffix}`);
}

// Builds the URL-encoded x-amz-copy-source header value '/bucket/key' for same-bucket copies.
export function encodeR2CopySource(
  bucket: string | undefined,
  key: string,
): string {
  const trimmedBucket = bucket?.trim();
  if (!trimmedBucket) {
    throw new Error('Missing R2 bucket for CopyObject source.');
  }
  const encodedSegments = validateRelativeKey(key).map((seg) =>
    encodeURIComponent(seg),
  );
  return `/${encodeURIComponent(trimmedBucket)}/${encodedSegments.join('/')}`;
}

// Reads optional XML Code/Message fields from an error response without logging credentials.
function extractR2ErrorDetails(body: string): {
  code?: string;
  message?: string;
} {
  const code = body.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
  const message = body
    .match(/<Message>([^<]+)<\/Message>/i)?.[1]
    ?.replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return {
    ...(code ? { code } : {}),
    ...(message ? { message } : {}),
  };
}

// Formats a CopyObject error message from optional XML Code/Message details without logging credentials.
function buildCopyErrorMessage(
  destinationKey: string,
  status: number,
  details: { code?: string; message?: string },
  reason?: string,
): string {
  const parts = [
    details.code,
    details.message,
    !details.code && !details.message ? reason : undefined,
  ].filter(Boolean);
  const suffix = parts.length > 0 ? `: ${parts.join(' - ')}` : '';
  return `R2 CopyObject failed for ${destinationKey} (status ${status})${suffix}`;
}

// Copies one object inside R2 using a signed PUT, checking both HTTP status and embedded XML errors.
export async function copyR2Object(
  config: R2Config,
  sourceKey: string,
  destinationKey: string,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<void> {
  const url = buildS3ObjectUrl(config, destinationKey);
  const copySource = encodeR2CopySource(config.bucket, sourceKey);
  const headers = signS3Request({
    method: 'PUT',
    url,
    headers: { 'x-amz-copy-source': copySource },
    payloadSha256: sha256Hex(''),
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: config.service,
  });

  const fetchImpl = options?.fetchImpl ?? fetch;
  const res = await fetchImpl(url, {
    method: 'PUT',
    headers,
    redirect: 'error',
    signal: options?.signal ?? AbortSignal.timeout(5000),
  });
  const body = await res.text();

  if (!res.ok) {
    const details = extractR2ErrorDetails(body);
    throw new R2CopyError(
      buildCopyErrorMessage(destinationKey, res.status, details),
      res.status,
      details.code,
    );
  }

  if (/<Error\b/i.test(body) || !/<CopyObjectResult\b/i.test(body)) {
    const details = extractR2ErrorDetails(body);
    const fallbackReason = /<Error\b/i.test(body)
      ? 'CopyObject returned an XML Error payload'
      : 'CopyObject response missing CopyObjectResult';
    throw new R2CopyError(
      buildCopyErrorMessage(
        destinationKey,
        res.status,
        details,
        fallbackReason,
      ),
      res.status,
      details.code,
    );
  }
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  const dateStamp = iso.slice(0, 10).replaceAll('-', '');
  const timeStamp = iso.slice(11, 19).replaceAll(':', '');
  return {
    amzDate: `${dateStamp}T${timeStamp}Z`,
    dateStamp,
  };
}

export function signS3Request(input: {
  method: 'HEAD' | 'PUT' | 'GET' | 'DELETE';
  url: URL;
  headers?: Record<string, string>;
  payloadSha256: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  service?: string;
  now?: Date;
}): Record<string, string> {
  const region = input.region ?? 'auto';
  const service = input.service ?? 's3';
  const { amzDate, dateStamp } = formatAmzDate(input.now ?? new Date());

  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.headers ?? {})) {
    const lower = key.toLowerCase();
    if (lower === 'authorization') continue;
    normalized[lower] = value.trim().replace(/\s+/g, ' ');
  }
  normalized.host = input.url.host;
  normalized['x-amz-date'] = amzDate;
  normalized['x-amz-content-sha256'] = input.payloadSha256;

  const signedHeaderNames = Object.keys(normalized).sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${normalized[name]}\n`)
    .join('');
  const signedHeaders = signedHeaderNames.join(';');

  const sortedQuery = [...input.url.searchParams.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
    )
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalRequest = [
    input.method,
    input.url.pathname,
    sortedQuery,
    canonicalHeaders,
    signedHeaders,
    input.payloadSha256,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  return {
    ...normalized,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function normalizeEtag(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^W\//i, '')
    .replace(/^"|"$/g, '')
    .toLowerCase();
  return cleaned || null;
}

export async function requestR2Object(
  config: R2Config,
  method: 'GET' | 'PUT' | 'DELETE',
  key: string,
  body?: string,
  query?: URLSearchParams,
  signal = AbortSignal.timeout(5000),
): Promise<Response> {
  const url = key
    ? buildS3ObjectUrl(config, key)
    : new URL(`${config.endpoint}/${encodeURIComponent(config.bucket ?? '')}`);
  if (query) url.search = query.toString();
  const headers = signS3Request({
    ...config,
    method,
    url,
    headers:
      body === undefined ? undefined : { 'content-type': 'application/json' },
    payloadSha256: sha256Hex(body ?? ''),
  });
  return fetch(url, {
    method,
    headers,
    body,
    redirect: 'error',
    signal,
  });
}

export async function headR2Object(
  config: R2Config,
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<R2HeadResult> {
  const url = buildS3ObjectUrl(config, key);
  const headers = signS3Request({
    method: 'HEAD',
    url,
    payloadSha256: sha256Hex(''),
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: config.service,
  });

  const res = await fetchImpl(url, {
    method: 'HEAD',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) {
    return {
      exists: false,
      sha256: null,
      sourceSha256: null,
      etag: null,
      contentLength: null,
    };
  }
  if (!res.ok) {
    throw new Error(`R2 HEAD failed for ${key} (status ${res.status}).`);
  }

  const metaSha =
    res.headers.get('x-amz-meta-sha256') ??
    res.headers.get('x-amz-checksum-sha256');
  const sourceSha = res.headers.get('x-amz-meta-source-sha256');
  const rawLength = res.headers.get('content-length');
  const parsedLength = rawLength !== null ? Number(rawLength) : NaN;

  return {
    exists: true,
    sha256: metaSha ? metaSha.trim().toLowerCase() : null,
    sourceSha256: sourceSha ? sourceSha.trim().toLowerCase() : null,
    etag: normalizeEtag(res.headers.get('etag')),
    contentLength: Number.isFinite(parsedLength) ? parsedLength : null,
  };
}

export function matchesExistingR2Hash(
  headResult: R2HeadResult,
  payloadSha256: string,
  payloadMd5Hex: string,
  sourceSha256?: string,
): boolean {
  if (!headResult.exists) return false;
  const targetSha = payloadSha256.toLowerCase();
  if (headResult.sha256 && headResult.sha256 === targetSha) return true;
  if (
    sourceSha256 &&
    headResult.sourceSha256 &&
    headResult.sourceSha256 === sourceSha256.toLowerCase()
  ) {
    return true;
  }
  if (headResult.etag) {
    if (headResult.etag === payloadMd5Hex.toLowerCase()) return true;
    if (headResult.etag === targetSha.slice(0, 32)) return true;
  }
  return false;
}

async function uploadObjectToR2(input: {
  config: R2Config;
  key: string;
  body: Buffer;
  contentType: string;
  sha256?: string;
  sourceSha256?: string;
  force?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<UploadPdfToR2Result> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const sha256 = (input.sha256 ?? sha256Hex(input.body)).toLowerCase();
  const md5 = md5Hex(input.body);
  const publicUrl = buildR2PublicUrl(input.key, input.config.publicBaseUrl);

  if (!input.force) {
    const head = await headR2Object(input.config, input.key, fetchImpl);
    if (matchesExistingR2Hash(head, sha256, md5, input.sourceSha256)) {
      return {
        key: input.key,
        publicUrl,
        sha256,
        sizeBytes: input.body.length,
        skipped: true,
      };
    }
  }

  const url = buildS3ObjectUrl(input.config, input.key);
  const putHeaders = signS3Request({
    method: 'PUT',
    url,
    headers: {
      'content-type': input.contentType,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-amz-meta-sha256': sha256,
      ...(input.sourceSha256
        ? { 'x-amz-meta-source-sha256': input.sourceSha256.toLowerCase() }
        : {}),
    },
    payloadSha256: sha256,
    accessKeyId: input.config.accessKeyId,
    secretAccessKey: input.config.secretAccessKey,
    region: input.config.region,
    service: input.config.service,
  });

  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: putHeaders,
    body: new Uint8Array(input.body),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300).replace(/\s+/g, ' ').trim();
    throw new Error(
      `R2 PUT failed for ${input.key} (status ${res.status})${detail ? `: ${detail}` : ''}`,
    );
  }

  return {
    key: input.key,
    publicUrl,
    sha256,
    sizeBytes: input.body.length,
    skipped: false,
  };
}

export async function uploadPdfToR2(input: {
  config: R2Config;
  key: string;
  body: Buffer;
  sha256?: string;
  sourceSha256?: string;
  force?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<UploadPdfToR2Result> {
  if (
    input.body.length < 5 ||
    input.body.subarray(0, 5).toString('latin1') !== '%PDF-'
  ) {
    throw new Error('Refusing R2 upload: payload is not a valid PDF buffer.');
  }

  return uploadObjectToR2({
    ...input,
    contentType: 'application/pdf',
  });
}

export async function uploadDiagramImageToR2(input: {
  config: R2Config;
  key: string;
  body: Buffer;
  sha256?: string;
  sourceSha256?: string;
  force?: boolean;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
}): Promise<UploadDiagramImageToR2Result> {
  const maxBytes = input.maxBytes ?? MAX_DIAGRAM_IMAGE_BYTES;
  if (input.body.length === 0) {
    throw new Error('Refusing R2 upload: diagram image buffer is empty.');
  }
  if (input.body.length > maxBytes) {
    throw new Error(
      `Refusing R2 upload: diagram image (${input.body.length} bytes) exceeds limit of ${maxBytes} bytes.`,
    );
  }

  const detected = detectDiagramImageFormat(input.body);
  const lastSegment = input.key.split('/').at(-1) ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  const keyExt = dotIdx > 0 ? lastSegment.slice(dotIdx + 1).toLowerCase() : '';
  if (keyExt !== detected.ext) {
    throw new Error(
      `Refusing R2 upload: key extension '${keyExt ? `.${keyExt}` : '(none)'}' does not match detected image format '.${detected.ext}'.`,
    );
  }

  const actualSha256 = sha256Hex(input.body);
  if (input.sha256 !== undefined) {
    const expectedSha256 = input.sha256.trim().toLowerCase();
    if (expectedSha256 !== actualSha256) {
      throw new Error(
        `Refusing R2 upload: diagram image sha256 mismatch (expected ${expectedSha256}, got ${actualSha256}).`,
      );
    }
  }

  const result = await uploadObjectToR2({
    config: input.config,
    key: input.key,
    body: input.body,
    contentType: detected.contentType,
    sha256: actualSha256,
    sourceSha256: input.sourceSha256,
    force: input.force,
    fetchImpl: input.fetchImpl,
  });

  return {
    ...result,
    contentType: detected.contentType,
    ext: detected.ext,
  };
}
