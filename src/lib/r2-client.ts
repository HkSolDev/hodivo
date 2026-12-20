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

export interface UploadPdfToR2Result {
  key: string;
  publicUrl: string;
  sha256: string;
  sizeBytes: number;
  skipped: boolean;
}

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

  const res = await fetchImpl(url, { method: 'HEAD', headers });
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
      'content-type': 'application/pdf',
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
