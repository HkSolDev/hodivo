import { lookup as dnsLookup } from 'node:dns/promises';
import net from 'node:net';
import type {
  FetchedPage,
  LookupAdapters,
  SearchLead,
} from './official-source-lookup.js';
import type { AiVerificationProposal } from './official-source-verifier.js';

const MAX_REDIRECT_HOPS = 5;
const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    return (
      norm === '::1' ||
      norm === '::' ||
      norm.startsWith('fc') ||
      norm.startsWith('fd') ||
      norm.startsWith('fe80:') ||
      norm.startsWith('::ffff:127.') ||
      norm.startsWith('::ffff:10.') ||
      norm.startsWith('::ffff:192.168.') ||
      norm.startsWith('::ffff:169.254.')
    );
  }
  return true;
}

export async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL protocol: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked host: ${host}`);
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error(`Blocked private IP: ${host}`);
    }
    return parsed;
  }
  const resolved = await dnsLookup(host, { all: true });
  if (resolved.length === 0) {
    throw new Error(`DNS resolution failed for host: ${host}`);
  }
  for (const record of resolved) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error(`Blocked private resolved IP for host: ${host}`);
    }
  }
  return parsed;
}

export function createLiveFetchPageAdapter(): LookupAdapters['fetchPage'] {
  return async (url, options): Promise<FetchedPage | null> => {
    let currentUrl = url;
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
        const safeUrl = await assertSafePublicHttpUrl(currentUrl);
        const response = await fetch(safeUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'user-agent': 'HodivoVerifier/1.0 (+https://hodivo.app)',
            accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          },
        });

        if (
          response.status >= 300 &&
          response.status < 400 &&
          response.headers.get('location')
        ) {
          const nextLocation = response.headers.get('location')!;
          currentUrl = new URL(nextLocation, safeUrl).href;
          continue;
        }

        if (!response.ok) return null;

        const contentType = response.headers.get('content-type') ?? '';
        if (!response.body) {
          return { finalUrl: safeUrl.href, contentType, body: '' };
        }

        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > options.maxBytes) {
            const keep = value.byteLength - (totalBytes - options.maxBytes);
            if (keep > 0) chunks.push(value.subarray(0, keep));
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }

        const merged = Buffer.concat(chunks);
        return {
          finalUrl: safeUrl.href,
          contentType,
          body: merged.toString('utf8'),
        };
      }
      return null;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  };
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
}

function parseGeminiApiKeys(raw?: string): string[] {
  const source = raw ?? process.env.GEMINI_API_KEY ?? '';
  return source
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean);
}

export function createGeminiSearchAdapter(options?: {
  apiKey?: string;
  model?: string;
}): LookupAdapters['search'] {
  const apiKeys = parseGeminiApiKeys(options?.apiKey);
  const model = options?.model ?? DEFAULT_GEMINI_MODEL;

  return async (query: string): Promise<readonly SearchLead[]> => {
    if (apiKeys.length === 0) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    let response: Response | null = null;
    for (const apiKey of apiKeys) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Find official government recruitment web pages for: ${query}. Return the most relevant official URLs.`,
                },
              ],
            },
          ],
          tools: [{ google_search: {} }],
        }),
      });
      if (response.ok) break;
    }
    if (!response || !response.ok) {
      throw new Error(
        `Gemini search failed with HTTP ${response?.status ?? 'unknown'}`,
      );
    }
    const data = (await response.json()) as GeminiResponsePayload;
    const leads: SearchLead[] = [];
    const seen = new Set<string>();
    const chunks =
      data.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    for (const chunk of chunks) {
      const uri = chunk.web?.uri?.trim();
      if (uri && (uri.startsWith('http://') || uri.startsWith('https://'))) {
        if (!seen.has(uri)) {
          seen.add(uri);
          leads.push({ url: uri, title: chunk.web?.title });
        }
      }
    }
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const urlRe = /https?:\/\/[^\s"'<>)\]]+/g;
    let m: RegExpExecArray | null;
    while ((m = urlRe.exec(text)) !== null) {
      const uri = m[0].replace(/[.,;:!?`*_~]+$/, '');
      if (!seen.has(uri)) {
        seen.add(uri);
        leads.push({ url: uri });
      }
    }
    return leads;
  };
}

export function createGeminiProposalAdapter(options?: {
  apiKey?: string;
  model?: string;
}): LookupAdapters['proposeFromOfficialSection'] {
  const apiKeys = parseGeminiApiKeys(options?.apiKey);
  const model = options?.model ?? DEFAULT_GEMINI_MODEL;

  return async (input): Promise<AiVerificationProposal | null> => {
    if (apiKeys.length === 0) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    const prompt = [
      'You verify one missing field for an Indian government job listing from an official HTML excerpt.',
      'Return ONLY a JSON object with keys:',
      'issuingAuthority, advertisementNumber, fullPostDesignation, postCode, applicationLastDate (YYYY-MM-DD or null), appliesToAllPostsInNotice (boolean), excerpt (EXACT substring copied verbatim from the provided text), inconclusiveReason (string or null).',
      'Never invent values. If the exact requested field is not explicitly present in the text, set inconclusiveReason.',
      `Target notice: issuer=${input.knownNotice.issuer ?? 'unknown'}, advt=${input.knownNotice.advertisementNumber ?? 'unknown'}`,
      `Target post: ${input.knownPost.postName} (code=${input.knownPost.postCode ?? 'null'})`,
      `Missing fields: ${input.missingOrDisputedFields.join(', ')}`,
      `Section: ${input.pageOrSection}`,
      '--- TEXT ---',
      input.text,
    ].join('\n');

    let response: Response | null = null;
    for (const apiKey of apiKeys) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0,
          },
        }),
      });
      if (response.ok) break;
    }
    if (!response || !response.ok) {
      throw new Error(
        `Gemini proposal failed with HTTP ${response?.status ?? 'unknown'}`,
      );
    }
    const data = (await response.json()) as GeminiResponsePayload;
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<AiVerificationProposal>;
      return {
        issuingAuthority: parsed.issuingAuthority ?? input.knownNotice.issuer,
        advertisementNumber:
          parsed.advertisementNumber ?? input.knownNotice.advertisementNumber,
        fullPostDesignation:
          parsed.fullPostDesignation ?? input.knownPost.postName,
        postCode: parsed.postCode ?? null,
        applicationLastDate: parsed.applicationLastDate ?? null,
        appliesToAllPostsInNotice: Boolean(parsed.appliesToAllPostsInNotice),
        sourceUrl: input.sourceUrl,
        pageOrSection: input.pageOrSection,
        excerpt: typeof parsed.excerpt === 'string' ? parsed.excerpt : '',
        inconclusiveReason: parsed.inconclusiveReason ?? null,
      };
    } catch {
      return null;
    }
  };
}
