export const MAX_DIAGRAM_SVG_LENGTH = 32_768;

// Mirrors src/lib/researched-jobs-validation.ts to keep frontend free of Prisma imports.
const BLOCKED_AGGREGATOR_HOSTS = [
  'sarkariresult',
  'sarkariexam',
  'freejobalert',
  'rojgarresult',
  'bookofexams',
  'jagranjosh',
  'adda247',
  'testbook',
  'indgovtjobs',
  'fastjobsearchers',
  'fresherslive',
  'recruitment.guru',
  'careerpower',
  'shiksha',
  'collegedunia',
  'embibe',
] as const;

const UNSAFE_SVG_TAG_RE =
  /<\/?(?:[a-z0-9_.-]+:)?(?:script|foreignObject|iframe|object|embed|applet|meta|link|base|style|animate|set|animateTransform|animateMotion)\b/i;
const SVG_EVENT_ATTR_RE = /(?:^|[\s"'`/;])on[a-z]+\s*=/i;
const UNSAFE_URI_SCHEME_RE =
  /(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/i;
const SVG_REF_ATTR_RE =
  /(?:^|[\s"'`/;])((?:[a-z0-9_.-]+:)?(?:href|src|action|formaction|poster))\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const SVG_STYLE_ATTR_RE =
  /(?:^|[\s"'`/;])style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const SVG_OPEN_TAG_RE =
  /<[a-zA-Z][a-zA-Z0-9_.:-]*((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const CSS_URL_FUNC_RE = /url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi;
const LOCAL_FRAGMENT_REF_RE = /^#[A-Za-z0-9_.:-]+$/;

export interface MockDiagramFields {
  readonly diagramUrl?: string | null;
  readonly diagramSvg?: string | null;
  readonly diagramAlt?: string | null;
}

export interface SanitizedMockDiagramFields {
  readonly diagramUrl?: string;
  readonly diagramSvg?: string;
  readonly diagramAlt?: string;
}

function hasBlockedAggregatorHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return BLOCKED_AGGREGATOR_HOSTS.some((blocked) => lower.includes(blocked));
}

function isLocalhostHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

function hasParentTraversal(rawPath: string): boolean {
  const pathOnly = rawPath.split(/[?#]/, 1)[0] ?? '';
  if (pathOnly.split('/').includes('..')) {
    return true;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    return true;
  }
  return decoded.split('/').includes('..');
}

type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

function validateDiagramUrl(rawUrl: string): ValidationResult<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Diagram URL must be a non-empty string.' };
  }
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed) || /\s/.test(trimmed)) {
    return { ok: false, error: 'Diagram URL contains invalid characters.' };
  }
  if (trimmed.startsWith('//')) {
    return {
      ok: false,
      error: 'Protocol-relative diagram URLs are not allowed.',
    };
  }

  if (trimmed.startsWith('/')) {
    if (hasParentTraversal(trimmed)) {
      return {
        ok: false,
        error: 'Root-relative diagram URL cannot contain path traversal.',
      };
    }
    // Ensure root-relative path parses cleanly without changing host.
    const parsed = new URL(trimmed, 'https://hodivo.app');
    if (parsed.origin !== 'https://hodivo.app') {
      return { ok: false, error: 'Invalid root-relative diagram URL.' };
    }
    return { ok: true, value: trimmed };
  }

  if (/^[a-z]+:\/\/[^/?#]*@/i.test(trimmed)) {
    return { ok: false, error: 'Diagram URL must not contain credentials.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Diagram URL is not a valid URL.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Diagram URL must not contain credentials.' };
  }

  const isHttps = parsed.protocol === 'https:';
  const isNonProdEnv =
    process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
  const isLocalHttp =
    isNonProdEnv &&
    parsed.protocol === 'http:' &&
    isLocalhostHostname(parsed.hostname);
  if (!isHttps && !isLocalHttp) {
    return {
      ok: false,
      error:
        'Diagram URL must use https://, root-relative /, or http://localhost in development/test.',
    };
  }

  if (hasBlockedAggregatorHost(parsed.hostname)) {
    return { ok: false, error: 'Diagram URL host is not allowed.' };
  }

  return { ok: true, value: trimmed };
}

export function sanitizeDiagramUrl(rawUrl: string): string {
  const result = validateDiagramUrl(rawUrl);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function safeFromCodePoint(code: number, fallback: string): string {
  return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : fallback;
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (match, hex: string) =>
      safeFromCodePoint(Number.parseInt(hex, 16), match),
    )
    .replace(/&#([0-9]+);?/g, (match, dec: string) =>
      safeFromCodePoint(Number.parseInt(dec, 10), match),
    );
}

function hasUnsafeCssUrl(decodedValue: string): boolean {
  CSS_URL_FUNC_RE.lastIndex = 0;
  let urlInvalid = false;
  const withoutLocalUrls = decodedValue.replace(
    CSS_URL_FUNC_RE,
    (_full, _quote: string, target: string) => {
      if (!LOCAL_FRAGMENT_REF_RE.test(target.trim())) {
        urlInvalid = true;
      }
      return '';
    },
  );
  return urlInvalid || /url\s*\(/i.test(withoutLocalUrls);
}

function hasUnsafeStyleAttribute(svg: string): string | null {
  SVG_STYLE_ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SVG_STYLE_ATTR_RE.exec(svg)) !== null) {
    const rawStyle = match[1] ?? match[2] ?? match[3] ?? '';
    const decodedStyle = decodeBasicEntities(rawStyle);
    if (decodedStyle.includes('\\')) {
      return 'Diagram SVG style attribute cannot contain CSS escapes.';
    }
    if (
      UNSAFE_URI_SCHEME_RE.test(decodedStyle.replace(/[\u0000-\u0020]+/g, ''))
    ) {
      return 'Diagram SVG style attribute contains forbidden URI schemes.';
    }
    if (hasUnsafeCssUrl(decodedStyle)) {
      return 'Diagram SVG style url() may only reference local #fragment identifiers.';
    }
  }
  return null;
}

function hasUnsafeUrlInTagAttributes(svg: string): string | null {
  // Validate url() across all opening-tag attributes (fill, filter, clip-path, mask, stroke, marker-*), not just style="...".
  SVG_OPEN_TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SVG_OPEN_TAG_RE.exec(svg)) !== null) {
    const rawAttrs = match[1] ?? '';
    if (!rawAttrs) continue;
    const decodedAttrs = decodeBasicEntities(rawAttrs);
    if (hasUnsafeCssUrl(decodedAttrs)) {
      return 'Diagram SVG attribute url() may only reference local #fragment identifiers.';
    }
  }
  return null;
}

function validateDiagramSvg(rawSvg: string): ValidationResult<string> {
  // Check raw UTF-8 bytes before stripping comments/prolog so oversized payloads cannot slip through.
  const rawByteLength = new TextEncoder().encode(rawSvg).length;
  if (rawByteLength > MAX_DIAGRAM_SVG_LENGTH) {
    return {
      ok: false,
      error: `Diagram SVG exceeds maximum size of ${MAX_DIAGRAM_SVG_LENGTH} bytes.`,
    };
  }

  const stripped = rawSvg
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  if (!stripped) {
    return { ok: false, error: 'Diagram SVG must be non-empty.' };
  }

  if (!/^<svg(?:\s|>)/i.test(stripped) || !/<\/svg>$/i.test(stripped)) {
    return {
      ok: false,
      error: 'Diagram SVG must have a single <svg>...</svg> root.',
    };
  }

  const closingIdx = stripped.search(/<\/svg>$/i);
  const earlierClosing = stripped.slice(0, closingIdx).search(/<\/svg>/i);
  if (earlierClosing !== -1) {
    return {
      ok: false,
      error: 'Diagram SVG must have a single <svg>...</svg> root.',
    };
  }

  if (UNSAFE_SVG_TAG_RE.test(stripped)) {
    return { ok: false, error: 'Diagram SVG contains forbidden elements.' };
  }

  if (SVG_EVENT_ATTR_RE.test(stripped)) {
    return {
      ok: false,
      error: 'Diagram SVG contains forbidden event handler attributes.',
    };
  }

  const decodedForSchemeCheck = decodeBasicEntities(stripped).replace(
    /[\u0000-\u0020]+/g,
    '',
  );
  if (
    UNSAFE_URI_SCHEME_RE.test(stripped) ||
    UNSAFE_URI_SCHEME_RE.test(decodedForSchemeCheck)
  ) {
    return { ok: false, error: 'Diagram SVG contains forbidden URI schemes.' };
  }

  const styleError = hasUnsafeStyleAttribute(stripped);
  if (styleError) {
    return { ok: false, error: styleError };
  }

  const tagAttrUrlError = hasUnsafeUrlInTagAttributes(stripped);
  if (tagAttrUrlError) {
    return { ok: false, error: tagAttrUrlError };
  }

  SVG_REF_ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SVG_REF_ATTR_RE.exec(stripped)) !== null) {
    const rawAttrVal = (match[2] ?? match[3] ?? match[4] ?? '').trim();
    const decodedVal = decodeBasicEntities(rawAttrVal).trim();
    if (!LOCAL_FRAGMENT_REF_RE.test(decodedVal)) {
      return {
        ok: false,
        error: `Diagram SVG attribute "${match[1]}" may only reference local #fragment identifiers.`,
      };
    }
  }

  return { ok: true, value: stripped };
}

export function sanitizeDiagramSvg(rawSvg: string): string {
  const result = validateDiagramSvg(rawSvg);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function encodeSvgDataUri(cleanSvg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`;
}

export function toSvgDataUri(rawSvg: string): string {
  return encodeSvgDataUri(sanitizeDiagramSvg(rawSvg));
}

export function resolveDiagramImageSrc(
  fields: MockDiagramFields,
): string | null {
  if (typeof fields.diagramUrl === 'string' && fields.diagramUrl.trim()) {
    const urlResult = validateDiagramUrl(fields.diagramUrl);
    return urlResult.ok ? urlResult.value : null;
  }
  if (typeof fields.diagramSvg === 'string' && fields.diagramSvg.trim()) {
    const svgResult = validateDiagramSvg(fields.diagramSvg);
    return svgResult.ok ? encodeSvgDataUri(svgResult.value) : null;
  }
  return null;
}

/** Fail-closed variant for DB reads so one invalid diagram field omits the image instead of 503ing the whole set. */
export function pickSafeOptionalDiagramFields(
  source: MockDiagramFields,
): SanitizedMockDiagramFields {
  let diagramUrl: string | undefined;
  let diagramSvg: string | undefined;
  let diagramAlt: string | undefined;

  if (typeof source.diagramUrl === 'string') {
    const urlResult = validateDiagramUrl(source.diagramUrl);
    if (urlResult.ok) {
      diagramUrl = urlResult.value;
    }
  }

  if (typeof source.diagramSvg === 'string') {
    const svgResult = validateDiagramSvg(source.diagramSvg);
    if (svgResult.ok) {
      diagramSvg = svgResult.value;
    }
  }

  if (typeof source.diagramAlt === 'string') {
    const trimmedAlt = source.diagramAlt.trim();
    if (trimmedAlt.length > 0) {
      diagramAlt = trimmedAlt;
    }
  }

  return {
    ...(diagramUrl !== undefined ? { diagramUrl } : {}),
    ...(diagramSvg !== undefined ? { diagramSvg } : {}),
    ...(diagramAlt !== undefined ? { diagramAlt } : {}),
  };
}

/** Strict variant for imports and validation; throws on invalid diagram types, URLs, or SVGs. */
export function extractOptionalDiagramFields(
  raw: unknown,
): SanitizedMockDiagramFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const record = raw as Record<string, unknown>;
  let diagramUrl: string | undefined;
  let diagramSvg: string | undefined;
  let diagramAlt: string | undefined;

  if (record.diagramUrl !== undefined && record.diagramUrl !== null) {
    if (typeof record.diagramUrl !== 'string') {
      throw new Error('diagramUrl must be a string.');
    }
    diagramUrl = sanitizeDiagramUrl(record.diagramUrl);
  }

  if (record.diagramSvg !== undefined && record.diagramSvg !== null) {
    if (typeof record.diagramSvg !== 'string') {
      throw new Error('diagramSvg must be a string.');
    }
    diagramSvg = sanitizeDiagramSvg(record.diagramSvg);
  }

  if (record.diagramAlt !== undefined && record.diagramAlt !== null) {
    if (typeof record.diagramAlt !== 'string') {
      throw new Error('diagramAlt must be a string.');
    }
    const trimmedAlt = record.diagramAlt.trim();
    if (trimmedAlt.length > 0) {
      diagramAlt = trimmedAlt;
    }
  }

  return {
    ...(diagramUrl !== undefined ? { diagramUrl } : {}),
    ...(diagramSvg !== undefined ? { diagramSvg } : {}),
    ...(diagramAlt !== undefined ? { diagramAlt } : {}),
  };
}
