import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PublicPaperDetailItem } from './papers-data';

const R2_HOST = 'files.hodivo.app';

const globalForPdfProxy = globalThis as typeof globalThis & {
  __hodivoPdfProxySecret?: string;
};

function pdfProxySecret(): string {
  const configured =
    process.env.PDF_PROXY_SECRET?.trim() || process.env.INGEST_TOKEN?.trim();
  if (configured) return configured;
  if (!globalForPdfProxy.__hodivoPdfProxySecret) {
    globalForPdfProxy.__hodivoPdfProxySecret = randomBytes(32).toString('hex');
  }
  return globalForPdfProxy.__hodivoPdfProxySecret;
}

function isPrivateOrLocalHost(rawHostname: string): boolean {
  const host = rawHostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // Block IPv4 loopback, private, link-local, CGNAT, multicast, and unspecified ranges.
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }

  // Block IPv6 loopback, unspecified, link-local (fe80::/10), unique-local, and mapped ranges.
  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      /^fe[89ab][0-9a-f]:/.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('ff') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  return false;
}

export function isSafeExternalPdfTarget(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    if (
      parsed.protocol !== 'https:' ||
      parsed.port ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    if (isPrivateOrLocalHost(parsed.hostname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function computeSignature(targetUrl: string): string {
  return createHmac('sha256', pdfProxySecret())
    .update(targetUrl)
    .digest('base64url');
}

export function signPaperPdfProxyUrl(value: unknown): string | null {
  const target = isSafeExternalPdfTarget(value);
  if (!target) return null;
  const parsed = new URL(target);
  if (parsed.hostname.toLowerCase() === R2_HOST) {
    return null;
  }
  if (parsed.pathname === '/' && !parsed.search) {
    return null;
  }
  const sig = computeSignature(target);
  return `/api/papers/official-pdf?url=${encodeURIComponent(target)}&sig=${encodeURIComponent(sig)}`;
}

export function verifySignedPaperPdfUrl(
  value: unknown,
  sig: unknown,
): string | null {
  if (typeof sig !== 'string' || !sig) return null;
  const target = isSafeExternalPdfTarget(value);
  if (!target) return null;
  const expected = computeSignature(target);
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length) return null;
  return timingSafeEqual(actualBuf, expectedBuf) ? target : null;
}

function resolveSignedReaderUrl(
  readerUrl: string | null | undefined,
  r2Url: string | null | undefined,
  officialUrl: string | null | undefined,
): string | null | undefined {
  const candidate = readerUrl || r2Url || officialUrl;
  return signPaperPdfProxyUrl(candidate) ?? readerUrl;
}

export function withSignedPaperReaderUrls(
  paper: PublicPaperDetailItem,
): PublicPaperDetailItem {
  return {
    ...paper,
    questionPaperReaderUrl: resolveSignedReaderUrl(
      paper.questionPaperReaderUrl,
      paper.questionPaperR2Url,
      paper.questionPaperOfficialUrl,
    ),
    answerKeyReaderUrl: resolveSignedReaderUrl(
      paper.answerKeyReaderUrl,
      paper.answerKeyR2Url,
      paper.answerKeyOfficialUrl,
    ),
  };
}
