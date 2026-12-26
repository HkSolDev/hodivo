import {
  canonicalizeOfficialUrl,
  type ExistingNoticeSource,
  type NoticeIdentityInput,
} from './notice-identity-matcher.js';
import type {
  ExistingNoticePost,
  NoticePostIdentityInput,
} from './post-identity-matcher.js';
import {
  verifyAndResolveWithOfficialEvidence,
  type AiVerificationProposal,
  type OfficialDocumentSection,
  type OfficialVerificationResult,
  type TrustedSourceProvenance,
  type VerifiableField,
} from './official-source-verifier.js';

export interface LookupBudget {
  maxSearchAttempts: number;
  maxPageFetches: number;
  maxResponseBytes: number;
  fetchTimeoutMs: number;
  totalTimeoutMs: number;
  maxModelTextChars: number;
}

export const DEFAULT_LOOKUP_BUDGET: LookupBudget = {
  maxSearchAttempts: 2,
  maxPageFetches: 4,
  maxResponseBytes: 256_000,
  fetchTimeoutMs: 8_000,
  totalTimeoutMs: 20_000,
  maxModelTextChars: 4_000,
};

export interface SearchLead {
  url: string;
  title?: string;
  snippet?: string;
}

export interface FetchedPage {
  finalUrl: string;
  contentType: string;
  body: string;
}

export interface LookupAdapters {
  search: (query: string) => Promise<readonly SearchLead[]>;
  /**
   * Live implementations MUST validate initial URLs and every redirect destination
   * before following them (scheme/host/SSRF policy) and enforce `maxBytes` and `timeoutMs`.
   */
  fetchPage: (
    url: string,
    options: { maxBytes: number; timeoutMs: number; signal?: AbortSignal },
  ) => Promise<FetchedPage | null>;
  proposeFromOfficialSection: (input: {
    sourceUrl: string;
    pageOrSection: string;
    text: string;
    knownNotice: NoticeIdentityInput;
    knownPost: NoticePostIdentityInput;
    missingOrDisputedFields: readonly VerifiableField[];
  }) => Promise<AiVerificationProposal | null>;
}

export interface IndependentLookupInput {
  knownNotice: NoticeIdentityInput & {
    existingLastDate?: string | null;
    existingWasExtended?: boolean;
    existingDocumentDate?: string | null;
  };
  knownPost: NoticePostIdentityInput & { id?: string | null };
  missingOrDisputedFields: readonly VerifiableField[];
  trustedOfficialHosts: readonly string[];
  existingSources: readonly ExistingNoticeSource[];
  existingPostsInNotice: readonly ExistingNoticePost[];
  budget?: Partial<LookupBudget>;
  adapters: LookupAdapters;
}

export interface IndependentLookupReport {
  decision: OfficialVerificationResult;
  searchAttempts: number;
  pageFetches: number;
  officialUrlChecked: string | null;
  officialProvenance: TrustedSourceProvenance | null;
  sawPdfOnly: boolean;
}

function hostMatchesTrusted(
  rawUrl: string,
  trustedHosts: readonly string[],
): boolean {
  const canonical = canonicalizeOfficialUrl(rawUrl);
  if (!canonical) return false;
  const host = new URL(canonical).hostname.toLowerCase();
  return trustedHosts.some((allowed) => {
    const norm = allowed.toLowerCase().replace(/^www\./, '');
    return host === norm || host.endsWith(`.${norm}`);
  });
}

function isPdfUrlOrType(url: string, contentType?: string): boolean {
  if (contentType && contentType.toLowerCase().includes('application/pdf')) {
    return true;
  }
  const canonical = canonicalizeOfficialUrl(url);
  if (!canonical) return false;
  return new URL(canonical).pathname.toLowerCase().endsWith('.pdf');
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const BLOCKED_AGGREGATOR_HOSTS = [
  'sarkariresult',
  'sarkariexam',
  'freejobalert',
  'rojgarresult',
  'jagranjosh',
  'adda247',
  'testbook',
];

const APPLICATION_LINK_HINT_RE =
  /\b(apply|application|portal|online|register|registration|recruitment|vacancy|advt|notice)\b/i;

const DEADLINE_OR_DATE_HINT_RE =
  /\b(closing\s*date|last\s*date|end\s*date|exam\s*date|important\s*dates|corrigendum|extended|revised)\b/i;

function isBlockedAggregatorHost(rawUrl: string): boolean {
  const canonical = canonicalizeOfficialUrl(rawUrl);
  if (!canonical) return false;
  const host = new URL(canonical).hostname.toLowerCase();
  return BLOCKED_AGGREGATOR_HOSTS.some((blocked) => host.includes(blocked));
}

export interface HtmlLink {
  url: string;
  anchorText: string;
}

export function extractLinksFromHtml(html: string, baseUrl: string): string[] {
  return extractLinksWithTextFromHtml(html, baseUrl).map((l) => l.url);
}

export function extractLinksWithTextFromHtml(
  html: string,
  baseUrl: string,
): HtmlLink[] {
  const seen = new Set<string>();
  const links: HtmlLink[] = [];
  const anchorRe =
    /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    try {
      const resolved = new URL(match[1], baseUrl).href;
      if (
        (resolved.startsWith('http://') || resolved.startsWith('https://')) &&
        !seen.has(resolved)
      ) {
        seen.add(resolved);
        links.push({ url: resolved, anchorText: stripTags(match[2]) });
      }
    } catch {
      // Ignore malformed hrefs.
    }
  }
  return links;
}

export interface SectionSelectionContext {
  advertisementNumber?: string | null;
  postName?: string | null;
  postCode?: string | null;
  missingOrDisputedFields?: readonly VerifiableField[];
}

function appendWithinBudget(
  lines: string[],
  seen: Set<string>,
  candidate: string,
  maxChars: number,
  currentLen: { value: number },
): void {
  const trimmed = candidate.trim();
  if (!trimmed || seen.has(trimmed)) return;
  const sep = lines.length > 0 ? 1 : 0;
  if (currentLen.value + sep + trimmed.length > maxChars) return;
  seen.add(trimmed);
  lines.push(trimmed);
  currentLen.value += sep + trimmed.length;
}

export function extractRelevantHtmlSections(
  html: string,
  maxChars: number,
  context?: SectionSelectionContext,
): OfficialDocumentSection[] {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');

  const headingMatch = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(
    withoutScripts,
  );
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(withoutScripts);
  const heading =
    (headingMatch ? stripTags(headingMatch[1]) : '') ||
    (titleMatch ? stripTags(titleMatch[1]) : '') ||
    'Official Notice';

  const advtNeedle = context?.advertisementNumber?.trim().toLowerCase() ?? '';
  const postNeedle = context?.postName?.trim().toLowerCase() ?? '';
  const codeNeedle = context?.postCode?.trim().toLowerCase() ?? '';

  // Extract non-table paragraphs / list items so deadlines outside tables are preserved.
  const withoutTables = withoutScripts.replace(
    /<table[\s\S]*?<\/table>/gi,
    ' ',
  );
  const paragraphs: string[] = [];
  const blockRe = /<(?:p|li|div)[^>]*>([\s\S]*?)<\/(?:p|li|div)>/gi;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRe.exec(withoutTables)) !== null) {
    const text = stripTags(blockMatch[1]);
    if (text && text.length <= 600) {
      paragraphs.push(text);
    }
  }

  // Extract table rows preserving cell boundaries.
  const rows: string[] = [];
  let headerRow: string | null = null;
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRe.exec(withoutScripts)) !== null) {
    const cells: string[] = [];
    const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(trMatch[1])) !== null) {
      const cellText = stripTags(cellMatch[1]);
      if (cellText) cells.push(cellText);
    }
    if (cells.length > 0) {
      const joined = cells.join(' | ');
      if (!headerRow && /<th\b/i.test(trMatch[1])) {
        headerRow = joined;
      } else {
        rows.push(joined);
      }
    }
  }

  const selected: string[] = [];
  const seen = new Set<string>();
  const len = { value: 0 };

  // Priority 1: Heading (carries notice/advt identity).
  appendWithinBudget(selected, seen, heading, maxChars, len);

  // Priority 2: Paragraphs with advt number, deadline/date labels, or target post/code.
  for (const p of paragraphs) {
    const lower = p.toLowerCase();
    const isRelevant =
      (advtNeedle && lower.includes(advtNeedle)) ||
      DEADLINE_OR_DATE_HINT_RE.test(p) ||
      (postNeedle && lower.includes(postNeedle)) ||
      (codeNeedle && lower.includes(codeNeedle));
    if (isRelevant) {
      appendWithinBudget(selected, seen, p, maxChars, len);
    }
  }

  // Priority 3: Table header + target post row(s) matching postName or postCode.
  const matchingRows = rows.filter((row) => {
    const lower = row.toLowerCase();
    return (
      (postNeedle && lower.includes(postNeedle)) ||
      (codeNeedle && lower.includes(codeNeedle))
    );
  });
  if (headerRow) {
    appendWithinBudget(selected, seen, headerRow, maxChars, len);
  }
  for (const row of matchingRows) {
    appendWithinBudget(selected, seen, row, maxChars, len);
  }

  // Priority 4: Fill remaining budget with other rows or fallback body text.
  if (rows.length > 0) {
    for (const row of rows) {
      appendWithinBudget(selected, seen, row, maxChars, len);
    }
  } else {
    for (const p of paragraphs) {
      appendWithinBudget(selected, seen, p, maxChars, len);
    }
    if (selected.length <= 1) {
      const fallback = stripTags(withoutScripts).slice(
        0,
        Math.max(0, maxChars - len.value - 1),
      );
      appendWithinBudget(selected, seen, fallback, maxChars, len);
    }
  }

  const combined = selected.join('\n').slice(0, maxChars).trim();
  if (!combined) return [];
  return [{ pageOrSection: `Section: ${heading}`, text: combined }];
}

export function buildVerificationSearchQueries(input: {
  issuer?: string | null;
  advertisementNumber?: string | null;
  postName: string;
  missingOrDisputedFields: readonly VerifiableField[];
  trustedOfficialHosts: readonly string[];
}): string[] {
  const parts: string[] = [];
  if (input.issuer?.trim()) parts.push(input.issuer.trim());
  if (input.advertisementNumber?.trim()) {
    parts.push(`"${input.advertisementNumber.trim()}"`);
  }
  parts.push(`"${input.postName.trim()}"`);
  const fieldHint = input.missingOrDisputedFields.includes('postCode')
    ? 'post code'
    : input.missingOrDisputedFields.includes('applicationLastDate')
      ? 'last date closing date'
      : 'official notification';
  const baseQuery = [...parts, fieldHint].join(' ');
  const primaryHost = input.trustedOfficialHosts[0];
  if (input.advertisementNumber?.trim()) {
    const advOnlyParts: string[] = [];
    if (input.issuer?.trim()) advOnlyParts.push(input.issuer.trim());
    advOnlyParts.push(`"${input.advertisementNumber.trim()}"`);
    advOnlyParts.push(fieldHint, 'online registration official');
    const advQuery = advOnlyParts.join(' ');
    return primaryHost
      ? [`site:${primaryHost} ${baseQuery}`, advQuery]
      : [advQuery, `${baseQuery} official`];
  }
  return primaryHost
    ? [`site:${primaryHost} ${baseQuery}`, `${baseQuery} official`]
    : [`${baseQuery} official`];
}

function sameNormalizedHost(urlA: string, urlB: string): boolean {
  const canonA = canonicalizeOfficialUrl(urlA);
  const canonB = canonicalizeOfficialUrl(urlB);
  if (!canonA || !canonB) return false;
  const hostA = new URL(canonA).hostname.toLowerCase().replace(/^www\./, '');
  const hostB = new URL(canonB).hostname.toLowerCase().replace(/^www\./, '');
  return hostA === hostB;
}

interface QueuedUrl {
  url: string;
  linkedFromOfficialPageUrl?: string;
  linkedOutgoingUrl?: string;
  cachedPage?: FetchedPage;
}

type TimedCallResult<T> =
  { ok: true; value: T } | { ok: false; timedOut: boolean };

async function withRemainingTimeout<T>(
  fn: (remainingMs: number, signal: AbortSignal) => Promise<T>,
  deadlineMs: number,
  capMs?: number,
): Promise<TimedCallResult<T>> {
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) return { ok: false, timedOut: true };
  const timeoutMs =
    capMs !== undefined ? Math.min(remaining, capMs) : remaining;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race<T | '__TIMEOUT__'>([
      fn(timeoutMs, controller.signal),
      new Promise<'__TIMEOUT__'>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve('__TIMEOUT__');
        }, timeoutMs);
      }),
    ]);
    if (value === '__TIMEOUT__') {
      return { ok: false, timedOut: true };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, timedOut: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function runBoundedOfficialLookup(
  input: IndependentLookupInput,
): Promise<IndependentLookupReport> {
  const budget: LookupBudget = {
    ...DEFAULT_LOOKUP_BUDGET,
    ...input.budget,
  };
  const deadlineMs = Date.now() + budget.totalTimeoutMs;

  const queries = buildVerificationSearchQueries({
    issuer: input.knownNotice.issuer,
    advertisementNumber: input.knownNotice.advertisementNumber,
    postName: input.knownPost.postName,
    missingOrDisputedFields: input.missingOrDisputedFields,
    trustedOfficialHosts: input.trustedOfficialHosts,
  });

  let searchAttempts = 0;
  let pageFetches = 0;
  let sawPdfOnly = false;
  let sawTimeout = false;
  let sawAdapterError = false;
  let officialUrlChecked: string | null = null;
  let officialProvenance: TrustedSourceProvenance | null = null;
  let lastUnresolved: OfficialVerificationResult | null = null;

  const queuedUrls: QueuedUrl[] = [];
  const queuedByUrl = new Map<string, QueuedUrl>();
  const visitedUrls = new Set<string>();
  const fetchedCache = new Map<string, FetchedPage>();
  const verifiedVisitedUrls = new Set<string>();

  const enqueue = (item: QueuedUrl, front = false): void => {
    const existingQueued = queuedByUrl.get(item.url);
    if (existingQueued) {
      if (
        item.linkedFromOfficialPageUrl &&
        !existingQueued.linkedFromOfficialPageUrl
      ) {
        existingQueued.linkedFromOfficialPageUrl =
          item.linkedFromOfficialPageUrl;
        existingQueued.linkedOutgoingUrl = item.linkedOutgoingUrl ?? item.url;
      }
      return;
    }

    if (visitedUrls.has(item.url)) {
      if (
        item.linkedFromOfficialPageUrl &&
        !verifiedVisitedUrls.has(item.url)
      ) {
        const cachedPage = fetchedCache.get(item.url);
        if (cachedPage) {
          const upgradeItem: QueuedUrl = {
            ...item,
            linkedOutgoingUrl: item.linkedOutgoingUrl ?? item.url,
            cachedPage,
          };
          queuedByUrl.set(item.url, upgradeItem);
          queuedUrls.unshift(upgradeItem);
        }
      }
      return;
    }

    queuedByUrl.set(item.url, item);
    if (front) {
      queuedUrls.unshift(item);
    } else {
      queuedUrls.push(item);
    }
  };

  for (const query of queries) {
    if (searchAttempts >= budget.maxSearchAttempts) break;
    if (Date.now() >= deadlineMs) {
      sawTimeout = true;
      break;
    }
    searchAttempts += 1;
    const searchResult = await withRemainingTimeout(
      () => input.adapters.search(query),
      deadlineMs,
    );
    if (!searchResult.ok) {
      if (searchResult.timedOut) {
        sawTimeout = true;
        break;
      }
      sawAdapterError = true;
      continue;
    }
    const trustedLeads: SearchLead[] = [];
    const otherLeads: SearchLead[] = [];
    for (const lead of searchResult.value) {
      if (isPdfUrlOrType(lead.url)) {
        if (hostMatchesTrusted(lead.url, input.trustedOfficialHosts)) {
          sawPdfOnly = true;
        }
        continue;
      }
      const isTrustedLead =
        hostMatchesTrusted(lead.url, input.trustedOfficialHosts) ||
        Boolean(
          lead.title &&
          hostMatchesTrusted(
            `https://${lead.title.trim()}`,
            input.trustedOfficialHosts,
          ),
        );
      if (isTrustedLead) {
        trustedLeads.push(lead);
      } else {
        otherLeads.push(lead);
      }
    }
    for (const lead of [...trustedLeads, ...otherLeads]) {
      enqueue({ url: lead.url });
    }
  }

  let budgetExhausted = false;
  while (queuedUrls.length > 0 && !sawTimeout) {
    if (Date.now() >= deadlineMs) {
      sawTimeout = true;
      break;
    }
    const nextItem = queuedUrls.shift()!;
    queuedByUrl.delete(nextItem.url);

    let fetched: FetchedPage | null = nextItem.cachedPage ?? null;
    if (!fetched) {
      if (visitedUrls.has(nextItem.url)) continue;
      if (pageFetches >= budget.maxPageFetches) {
        budgetExhausted = true;
        break;
      }
      visitedUrls.add(nextItem.url);
      pageFetches += 1;

      const fetchResult = await withRemainingTimeout(
        (remainingMs, signal) =>
          input.adapters.fetchPage(nextItem.url, {
            maxBytes: budget.maxResponseBytes,
            timeoutMs: remainingMs,
            signal,
          }),
        deadlineMs,
        budget.fetchTimeoutMs,
      );
      if (!fetchResult.ok) {
        if (fetchResult.timedOut && Date.now() >= deadlineMs) {
          sawTimeout = true;
          break;
        }
        sawAdapterError = true;
        continue;
      }
      fetched = fetchResult.value;
      if (!fetched) continue;
      fetchedCache.set(nextItem.url, fetched);
    }

    if (isPdfUrlOrType(fetched.finalUrl, fetched.contentType)) {
      if (
        hostMatchesTrusted(fetched.finalUrl, input.trustedOfficialHosts) ||
        Boolean(nextItem.linkedFromOfficialPageUrl)
      ) {
        sawPdfOnly = true;
      }
      continue;
    }

    const links = extractLinksWithTextFromHtml(fetched.body, fetched.finalUrl);
    const isDirectOfficial = hostMatchesTrusted(
      fetched.finalUrl,
      input.trustedOfficialHosts,
    );
    const linkedOutgoing = nextItem.linkedOutgoingUrl ?? nextItem.url;
    const isLinkedOfficialPortal =
      !isDirectOfficial &&
      Boolean(nextItem.linkedFromOfficialPageUrl) &&
      !isBlockedAggregatorHost(fetched.finalUrl) &&
      sameNormalizedHost(linkedOutgoing, fetched.finalUrl);

    if (!isDirectOfficial && !isLinkedOfficialPortal) {
      // Third-party or unverified-redirect pages can only supply official leads on trusted hosts.
      for (const link of links) {
        if (!hostMatchesTrusted(link.url, input.trustedOfficialHosts)) continue;
        if (isPdfUrlOrType(link.url)) {
          sawPdfOnly = true;
          continue;
        }
        enqueue({ url: link.url }, true);
      }
      continue;
    }

    verifiedVisitedUrls.add(nextItem.url);

    const provenance: TrustedSourceProvenance = isDirectOfficial
      ? {
          verifiedIssuer: input.knownNotice.issuer ?? '',
          authorityBasis: 'direct_official_host',
        }
      : {
          verifiedIssuer: input.knownNotice.issuer ?? '',
          authorityBasis: 'linked_from_official_page',
          linkingOfficialPageUrl: nextItem.linkedFromOfficialPageUrl,
        };

    officialUrlChecked = fetched.finalUrl;
    officialProvenance = provenance;

    const hasOfficialPdfLink = links.some(
      (link) =>
        isPdfUrlOrType(link.url) &&
        hostMatchesTrusted(link.url, input.trustedOfficialHosts),
    );
    const sections = extractRelevantHtmlSections(
      fetched.body,
      budget.maxModelTextChars,
      {
        advertisementNumber: input.knownNotice.advertisementNumber,
        postName: input.knownPost.postName,
        postCode: input.knownPost.postCode,
        missingOrDisputedFields: input.missingOrDisputedFields,
      },
    );

    for (const section of sections) {
      if (Date.now() >= deadlineMs) {
        sawTimeout = true;
        break;
      }
      if (
        !/(?:date|deadline|closing|closure|registration|application|recruitment|vacancy|advt|notification|post\s*code)/i.test(
          section.text,
        )
      ) {
        continue;
      }
      const proposalResult = await withRemainingTimeout(
        () =>
          input.adapters.proposeFromOfficialSection({
            sourceUrl: fetched.finalUrl,
            pageOrSection: section.pageOrSection,
            text: section.text,
            knownNotice: input.knownNotice,
            knownPost: input.knownPost,
            missingOrDisputedFields: input.missingOrDisputedFields,
          }),
        deadlineMs,
      );
      if (!proposalResult.ok) {
        if (proposalResult.timedOut) {
          sawTimeout = true;
          break;
        }
        sawAdapterError = true;
        continue;
      }
      const proposal = proposalResult.value;
      if (!proposal) continue;

      const decision = verifyAndResolveWithOfficialEvidence({
        knownNotice: input.knownNotice,
        knownPost: input.knownPost,
        missingOrDisputedFields: input.missingOrDisputedFields,
        existingSources: input.existingSources,
        existingPostsInNotice: input.existingPostsInNotice,
        fixtureDocument: {
          sourceUrl: fetched.finalUrl,
          provenance,
          sections: [section],
        },
        aiProposal: proposal,
      });

      if (decision.outcome === 'update' || decision.outcome === 'distinct') {
        return {
          decision,
          searchAttempts,
          pageFetches,
          officialUrlChecked,
          officialProvenance,
          sawPdfOnly,
        };
      }
      lastUnresolved = decision;
    }

    // Verified issuer pages can link to an official application portal on another host.
    if (isDirectOfficial && !sawTimeout) {
      for (const link of links) {
        if (isPdfUrlOrType(link.url)) continue;
        if (isBlockedAggregatorHost(link.url)) continue;
        const matchesRecruitmentHint =
          APPLICATION_LINK_HINT_RE.test(link.anchorText) ||
          APPLICATION_LINK_HINT_RE.test(link.url);
        if (!matchesRecruitmentHint) continue;
        enqueue(
          {
            url: link.url,
            linkedFromOfficialPageUrl: fetched.finalUrl,
            linkedOutgoingUrl: link.url,
          },
          !sameNormalizedHost(link.url, fetched.finalUrl),
        );
      }
    }

    if (hasOfficialPdfLink) {
      sawPdfOnly = true;
    }
  }

  if (sawTimeout) {
    return {
      decision: {
        outcome: 'unresolved',
        reason: 'lookup_timeout',
        candidateIds: input.knownPost.id ? [input.knownPost.id] : [],
        evidence: null,
      },
      searchAttempts,
      pageFetches,
      officialUrlChecked,
      officialProvenance,
      sawPdfOnly,
    };
  }

  if (lastUnresolved) {
    return {
      decision: lastUnresolved,
      searchAttempts,
      pageFetches,
      officialUrlChecked,
      officialProvenance,
      sawPdfOnly,
    };
  }

  const fallbackReason = sawPdfOnly
    ? 'pdf_only_source'
    : budgetExhausted
      ? 'lookup_budget_exhausted'
      : sawAdapterError
        ? 'adapter_error_retryable'
        : 'no_official_source_found';

  return {
    decision: {
      outcome: 'unresolved',
      reason: fallbackReason,
      candidateIds: input.knownPost.id ? [input.knownPost.id] : [],
      evidence: null,
    },
    searchAttempts,
    pageFetches,
    officialUrlChecked,
    officialProvenance,
    sawPdfOnly,
  };
}
