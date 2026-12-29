import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PublicPaperDetailItem } from './papers-data';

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

// Our own storage, served by the CDN.
export const isStoredPdf = (url: string) =>
  new URL(url).hostname === 'files.hodivo.app';

// The signature also covers whether guests may read the file, so a visitor
// cannot turn a sign-in link into an open one.
const signedText = (target: string, open: boolean) =>
  open ? `open:${target}` : target;

export function signPaperPdfProxyUrl(
  value: unknown,
  open = false,
): string | null {
  const target = isSafeExternalPdfTarget(value);
  if (!target) return null;
  const parsed = new URL(target);
  if (parsed.pathname === '/' && !parsed.search) {
    return null;
  }
  const sig = computeSignature(signedText(target, open));
  return `/api/papers/official-pdf?url=${encodeURIComponent(target)}&sig=${encodeURIComponent(sig)}${open ? '&open=1' : ''}`;
}

export function verifySignedPaperPdfUrl(
  value: unknown,
  sig: unknown,
  open = false,
): string | null {
  if (typeof sig !== 'string' || !sig) return null;
  const target = isSafeExternalPdfTarget(value);
  if (!target) return null;
  const expected = computeSignature(signedText(target, open));
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length) return null;
  return timingSafeEqual(actualBuf, expectedBuf) ? target : null;
}

// Third-party files are streamed by our PDF route; stored ones stay on the CDN.
// A sign-in paper's page never carries the file's own address.
function throughProxy(
  readerUrl: string | null | undefined,
  r2Url: string | null | undefined,
  officialUrl: string | null | undefined,
  open: boolean,
) {
  // A sign-in paper prefers our stored copy: it is on the CDN and more reliable
  // than a third-party link.
  const stored = r2Url && signPaperPdfProxyUrl(r2Url) && isStoredPdf(r2Url);
  const file = (!open && stored ? r2Url : readerUrl) || r2Url || officialUrl;
  const signed = signPaperPdfProxyUrl(file, open);
  const unchanged = { readerUrl, r2Url, officialUrl };
  // An address we cannot sign must not reach a sign-in page either.
  if (!file || !signed)
    return open
      ? unchanged
      : { readerUrl: null, r2Url: null, officialUrl: null };
  if (isStoredPdf(file))
    return open
      ? unchanged
      : { readerUrl: `${signed}&cdn=1`, r2Url: null, officialUrl: null };
  return open
    ? { readerUrl: signed, r2Url, officialUrl }
    : { readerUrl: signed, r2Url: null, officialUrl: null };
}

export function withSignedPaperReaderUrls(
  paper: PublicPaperDetailItem,
  open = false,
): PublicPaperDetailItem {
  const question = throughProxy(
    paper.questionPaperReaderUrl,
    paper.questionPaperR2Url,
    paper.questionPaperOfficialUrl,
    open,
  );
  const answer = throughProxy(
    paper.answerKeyReaderUrl,
    paper.answerKeyR2Url,
    paper.answerKeyOfficialUrl,
    open,
  );
  return {
    ...paper,
    questionPaperReaderUrl: question.readerUrl,
    questionPaperR2Url: question.r2Url,
    questionPaperOfficialUrl: question.officialUrl,
    answerKeyReaderUrl: answer.readerUrl,
    answerKeyR2Url: answer.r2Url,
    answerKeyOfficialUrl: answer.officialUrl,
  };
}
