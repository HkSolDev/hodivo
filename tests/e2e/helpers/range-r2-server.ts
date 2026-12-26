import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';

export interface StoredR2Object {
  key: string;
  body: Buffer;
  sha256: string;
  etag: string;
  contentType: string;
  cacheControl: string | null;
  headers: Record<string, string>;
}

export interface RecordedR2Call {
  method: string;
  path: string;
  key: string;
  status: number;
  rangeHeader: string | null;
  origin: string | null;
  authorization: string | null;
  contentType: string | null;
  cacheControl: string | null;
  amzDate: string | null;
  amzContentSha256: string | null;
  byteLength: number;
  timestamp: string;
}

export interface RangeR2ServerOptions {
  bucket?: string;
  allowedOrigins?: string[];
  allowLoopbackOrigins?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
  region?: string;
  service?: string;
}

export interface RangeR2ServerHandle {
  url: string;
  baseUrl: string;
  r2Endpoint: string;
  port: number;
  server: Server;
  putCalls: RecordedR2Call[];
  headCalls: RecordedR2Call[];
  getCalls: RecordedR2Call[];
  rangeCalls: RecordedR2Call[];
  optionsCalls: RecordedR2Call[];
  registerPdf: (
    key: string,
    buffer: Buffer,
    contentType?: string,
  ) => StoredR2Object;
  getPutCalls: () => RecordedR2Call[];
  getRangeCalls: () => RecordedR2Call[];
  clearCalls: () => void;
  seedObject: (
    key: string,
    body: Buffer,
    options?: { contentType?: string; cacheControl?: string | null },
  ) => StoredR2Object;
  getObject: (key: string) => StoredR2Object | undefined;
  hasObject: (key: string) => boolean;
  deleteObject: (key: string) => boolean;
  clearObjects: () => void;
  resetCalls: () => void;
  close: () => Promise<void>;
}

const DEFAULT_ALLOWED_ORIGINS = ['https://hodivo.app', 'http://localhost:3000'];

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function headerValue(
  headers: IncomingHttpHeaders,
  name: string,
): string | null {
  const value = headers[name.toLowerCase()];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(', ');
  return null;
}

function normalizeObjectKey(rawPathname: string, bucket?: string): string {
  const trimmed = decodeURIComponent(rawPathname).replace(/^\/+/, '');
  if (bucket && trimmed.startsWith(`${bucket}/`)) {
    return trimmed.slice(bucket.length + 1);
  }
  return trimmed;
}

function isOriginAllowed(
  origin: string | null,
  allowedOrigins: Set<string>,
  allowLoopbackOrigins: boolean,
): boolean {
  if (!origin) return false;
  if (allowedOrigins.has(origin)) return true;
  if (
    allowLoopbackOrigins &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return true;
  }
  return false;
}

function applyCorsHeaders(
  response: ServerResponse,
  origin: string | null,
  allowedOrigins: Set<string>,
  allowLoopbackOrigins: boolean,
): boolean {
  const allowed = isOriginAllowed(origin, allowedOrigins, allowLoopbackOrigins);
  if (origin && allowed) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD');
    response.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    response.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Range, Accept-Ranges, ETag',
    );
    response.setHeader('Vary', 'Origin');
  }
  return allowed;
}

function parseByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | 'unsatisfiable' | 'invalid' {
  if (rangeHeader.slice(0, 6).toLowerCase() !== 'bytes=') return 'invalid';
  const spec = rangeHeader.slice(6).trim();
  if (!spec || spec.includes(',')) return 'invalid';

  const dashIndex = spec.indexOf('-');
  if (dashIndex === -1) return 'invalid';

  const startStr = spec.slice(0, dashIndex).trim();
  const endStr = spec.slice(dashIndex + 1).trim();

  if (startStr === '' && endStr === '') return 'invalid';

  if (startStr === '') {
    if (!/^\d+$/.test(endStr)) return 'invalid';
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return 'unsatisfiable';
    }
    if (totalLength === 0) return 'unsatisfiable';
    const start = Math.max(0, totalLength - suffixLength);
    return { start, end: totalLength - 1 };
  }

  if (!/^\d+$/.test(startStr)) return 'invalid';
  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start >= totalLength) {
    return 'unsatisfiable';
  }

  if (endStr === '') {
    return { start, end: totalLength - 1 };
  }

  if (!/^\d+$/.test(endStr)) return 'invalid';
  const end = Number(endStr);
  if (!Number.isSafeInteger(end) || end < start) {
    return 'unsatisfiable';
  }

  return { start, end: Math.min(end, totalLength - 1) };
}

function verifySigV4Authorization(
  request: IncomingMessage,
  url: URL,
  body: Buffer,
  options: RangeR2ServerOptions,
):
  | { ok: true; amzDate: string; amzContentSha256: string }
  | { ok: false; status: number; code: string; message: string } {
  const auth = headerValue(request.headers, 'authorization');
  const amzDate = headerValue(request.headers, 'x-amz-date');
  const amzContentSha256 = headerValue(request.headers, 'x-amz-content-sha256');

  if (!auth || !auth.startsWith('AWS4-HMAC-SHA256 ')) {
    return {
      ok: false,
      status: 403,
      code: 'AccessDenied',
      message: 'Missing or invalid AWS4-HMAC-SHA256 Authorization header.',
    };
  }
  if (!amzDate || !/^\d{8}T\d{6}Z$/.test(amzDate)) {
    return {
      ok: false,
      status: 403,
      code: 'AccessDenied',
      message: 'Missing or invalid x-amz-date header.',
    };
  }
  if (!amzContentSha256) {
    return {
      ok: false,
      status: 400,
      code: 'InvalidRequest',
      message: 'Missing x-amz-content-sha256 header.',
    };
  }

  const bodySha = sha256Hex(body);
  if (
    amzContentSha256 !== 'UNSIGNED-PAYLOAD' &&
    amzContentSha256.toLowerCase() !== bodySha
  ) {
    return {
      ok: false,
      status: 400,
      code: 'XAmzContentSHA256Mismatch',
      message: 'x-amz-content-sha256 did not match uploaded payload digest.',
    };
  }

  const credentialMatch = /Credential=([^,\s]+)/.exec(auth);
  const signedHeadersMatch = /SignedHeaders=([^,\s]+)/.exec(auth);
  const signatureMatch = /Signature=([a-f0-9]{64})/i.exec(auth);
  if (!credentialMatch || !signedHeadersMatch || !signatureMatch) {
    return {
      ok: false,
      status: 403,
      code: 'AuthorizationHeaderMalformed',
      message:
        'Authorization header is missing Credential, SignedHeaders, or Signature.',
    };
  }

  if (options.accessKeyId || options.secretAccessKey) {
    const credentialParts = credentialMatch[1].split('/');
    const [keyId, dateStamp, region, service, term] = credentialParts;
    if (options.accessKeyId && keyId !== options.accessKeyId) {
      return {
        ok: false,
        status: 403,
        code: 'InvalidAccessKeyId',
        message: 'SigV4 Credential keyId mismatch.',
      };
    }
    if (!options.accessKeyId || !options.secretAccessKey) {
      return {
        ok: false,
        status: 403,
        code: 'InvalidAccessKeyId',
        message:
          'Incomplete SigV4 server configuration: both accessKeyId and secretAccessKey are required.',
      };
    }
    if (
      dateStamp !== amzDate.slice(0, 8) ||
      (options.region && region !== options.region) ||
      (options.service && service !== options.service) ||
      term !== 'aws4_request'
    ) {
      return {
        ok: false,
        status: 403,
        code: 'InvalidAccessKeyId',
        message: 'SigV4 Credential scope mismatch.',
      };
    }

    const signedHeaders = signedHeadersMatch[1]
      .split(';')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
      .sort();
    const canonicalHeaders = signedHeaders
      .map((name) => {
        const val = headerValue(request.headers, name) ?? '';
        return `${name}:${val.trim().replace(/\s+/g, ' ')}\n`;
      })
      .join('');
    const sortedParams = [...url.searchParams.entries()]
      .sort(([aKey, aVal], [bKey, bVal]) =>
        aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
      )
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const canonicalRequest = [
      request.method ?? 'PUT',
      url.pathname,
      sortedParams,
      canonicalHeaders,
      signedHeaders.join(';'),
      amzContentSha256,
    ].join('\n');
    const scope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      sha256Hex(canonicalRequest),
    ].join('\n');
    const kDate = hmacSha256(`AWS4${options.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, 'aws4_request');
    const expectedSig = hmacSha256(kSigning, stringToSign).toString('hex');
    if (expectedSig !== signatureMatch[1].toLowerCase()) {
      return {
        ok: false,
        status: 403,
        code: 'SignatureDoesNotMatch',
        message: 'SigV4 signature verification failed.',
      };
    }
  }

  return { ok: true, amzDate, amzContentSha256 };
}

async function readRequestBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(
      typeof chunk === 'string'
        ? Buffer.from(chunk, 'utf8')
        : Buffer.from(chunk),
    );
  }
  return Buffer.concat(chunks);
}

/**
 * Starts a local HTTP server simulating Cloudflare R2 (`files.hodivo.app`):
 * - S3-compatible SigV4 `PUT` uploads
 * - `GET` & `HEAD` with strict HTTP `206 Partial Content` Range support
 * - CORS preflight & response headers matching `deployment/r2-cors.json`
 */
export async function startRangeAndR2Server(
  options: RangeR2ServerOptions = {},
): Promise<RangeR2ServerHandle> {
  const objects = new Map<string, StoredR2Object>();
  const putCalls: RecordedR2Call[] = [];
  const headCalls: RecordedR2Call[] = [];
  const getCalls: RecordedR2Call[] = [];
  const rangeCalls: RecordedR2Call[] = [];
  const optionsCalls: RecordedR2Call[] = [];

  const allowedOrigins = new Set(
    options.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS,
  );
  const allowLoopbackOrigins = options.allowLoopbackOrigins ?? true;

  const storeObject = (
    key: string,
    body: Buffer,
    contentType: string,
    cacheControl: string | null,
    headers: Record<string, string> = {},
  ): StoredR2Object => {
    const sha256 = sha256Hex(body);
    const etag = `"${sha256.slice(0, 32)}"`;
    const stored: StoredR2Object = {
      key,
      body: Buffer.from(body),
      sha256,
      etag,
      contentType,
      cacheControl,
      headers,
    };
    objects.set(key, stored);
    return stored;
  };

  const server = createServer(async (request, response) => {
    const method = (request.method ?? 'GET').toUpperCase();
    const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
    const rawPath = requestUrl.pathname;
    const key = normalizeObjectKey(rawPath, options.bucket);
    const origin = headerValue(request.headers, 'origin');
    const rangeHeader = headerValue(request.headers, 'range');

    const record = (status: number, byteLength: number): RecordedR2Call => ({
      method,
      path: rawPath,
      key,
      status,
      rangeHeader,
      origin,
      authorization: headerValue(request.headers, 'authorization'),
      contentType: headerValue(request.headers, 'content-type'),
      cacheControl: headerValue(request.headers, 'cache-control'),
      amzDate: headerValue(request.headers, 'x-amz-date'),
      amzContentSha256: headerValue(request.headers, 'x-amz-content-sha256'),
      byteLength,
      timestamp: new Date().toISOString(),
    });

    if (method === 'OPTIONS') {
      const reqMethod = headerValue(
        request.headers,
        'access-control-request-method',
      )?.toUpperCase();
      const methodAllowed =
        !reqMethod || reqMethod === 'GET' || reqMethod === 'HEAD';
      const originAllowed = isOriginAllowed(
        origin,
        allowedOrigins,
        allowLoopbackOrigins,
      );
      const allowed = originAllowed && methodAllowed;
      if (allowed) {
        applyCorsHeaders(
          response,
          origin,
          allowedOrigins,
          allowLoopbackOrigins,
        );
      }
      const status = allowed ? 204 : 403;
      optionsCalls.push(record(status, 0));
      response.writeHead(status);
      response.end();
      return;
    }

    if (method === 'PUT') {
      const body = await readRequestBody(request);
      const verification = verifySigV4Authorization(
        request,
        requestUrl,
        body,
        options,
      );
      if (!verification.ok) {
        putCalls.push(record(verification.status, body.length));
        response.writeHead(verification.status, {
          'Content-Type': 'application/xml',
        });
        response.end(
          `<Error><Code>${verification.code}</Code><Message>${verification.message}</Message></Error>`,
        );
        return;
      }

      const contentType =
        headerValue(request.headers, 'content-type') ?? 'application/pdf';
      const cacheControl = headerValue(request.headers, 'cache-control');
      const flattenedHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(request.headers)) {
        if (typeof v === 'string') flattenedHeaders[k] = v;
        else if (Array.isArray(v)) flattenedHeaders[k] = v.join(', ');
      }
      const stored = storeObject(
        key,
        body,
        contentType,
        cacheControl,
        flattenedHeaders,
      );
      putCalls.push(record(200, body.length));
      response.writeHead(200, {
        ETag: stored.etag,
        'x-amz-checksum-sha256': stored.sha256,
      });
      response.end();
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD, PUT, OPTIONS' });
      response.end();
      return;
    }

    applyCorsHeaders(response, origin, allowedOrigins, allowLoopbackOrigins);

    const stored =
      objects.get(key) ??
      objects.get(decodeURIComponent(rawPath).replace(/^\/+/, ''));
    if (!stored) {
      const call = record(404, 0);
      if (method === 'HEAD') headCalls.push(call);
      else getCalls.push(call);
      response.writeHead(404, { 'Content-Type': 'text/plain' });
      response.end(method === 'HEAD' ? undefined : 'Not Found');
      return;
    }

    const commonHeaders: Record<string, string> = {
      'Accept-Ranges': 'bytes',
      ETag: stored.etag,
      'Content-Type': stored.contentType,
      ...(stored.cacheControl ? { 'Cache-Control': stored.cacheControl } : {}),
      ...Object.fromEntries(
        Object.entries(stored.headers).filter(([name]) =>
          name.startsWith('x-amz-meta-'),
        ),
      ),
    };

    if (rangeHeader) {
      const parsedRange = parseByteRange(rangeHeader, stored.body.length);
      if (parsedRange === 'unsatisfiable' || parsedRange === 'invalid') {
        const call = record(416, 0);
        if (method === 'HEAD') headCalls.push(call);
        else getCalls.push(call);
        rangeCalls.push(call);
        response.writeHead(416, {
          ...commonHeaders,
          'Content-Range': `bytes */${stored.body.length}`,
        });
        response.end();
        return;
      }

      const slice = stored.body.subarray(
        parsedRange.start,
        parsedRange.end + 1,
      );
      const call = record(206, slice.length);
      if (method === 'HEAD') headCalls.push(call);
      else getCalls.push(call);
      rangeCalls.push(call);
      response.writeHead(206, {
        ...commonHeaders,
        'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${stored.body.length}`,
        'Content-Length': String(slice.length),
      });
      response.end(method === 'HEAD' ? undefined : slice);
      return;
    }

    const call = record(200, stored.body.length);
    if (method === 'HEAD') headCalls.push(call);
    else getCalls.push(call);
    response.writeHead(200, {
      ...commonHeaders,
      'Content-Length': String(stored.body.length),
    });
    response.end(method === 'HEAD' ? undefined : stored.body);
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('RangeR2Server failed to bind an ephemeral port.');
  }

  const baseUrl = `http://127.0.0.1:${address.port}`;

  const seedObject: RangeR2ServerHandle['seedObject'] = (
    key,
    body,
    seedOpts = {},
  ) => {
    const normalized = normalizeObjectKey(key, options.bucket);
    return storeObject(
      normalized,
      body,
      seedOpts.contentType ?? 'application/pdf',
      seedOpts.cacheControl ?? 'public, max-age=31536000, immutable',
    );
  };

  const resetCalls = () => {
    putCalls.length = 0;
    headCalls.length = 0;
    getCalls.length = 0;
    rangeCalls.length = 0;
    optionsCalls.length = 0;
  };

  return {
    url: baseUrl,
    baseUrl,
    r2Endpoint: baseUrl,
    port: address.port,
    server,
    putCalls,
    headCalls,
    getCalls,
    rangeCalls,
    optionsCalls,
    registerPdf(key, buffer, contentType) {
      return seedObject(key, buffer, { contentType });
    },
    getPutCalls() {
      return [...putCalls];
    },
    getRangeCalls() {
      return [...rangeCalls];
    },
    clearCalls: resetCalls,
    seedObject,
    getObject(key) {
      return objects.get(normalizeObjectKey(key, options.bucket));
    },
    hasObject(key) {
      return objects.has(normalizeObjectKey(key, options.bucket));
    },
    deleteObject(key) {
      return objects.delete(normalizeObjectKey(key, options.bucket));
    },
    clearObjects() {
      objects.clear();
    },
    resetCalls,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

export const startRangeR2Server = startRangeAndR2Server;
