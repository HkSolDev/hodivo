import type { Metadata } from 'next';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  publicPageMetadata,
  trustedPublicOrigin,
} from '../jobs/job-sharing';
import type { PublicJobItem } from '../jobs/job-card';

export type AnswerKeyStatusValue = 'NONE' | 'PROVISIONAL' | 'FINAL';

export interface PublicPaperSummaryItem {
  id: string;
  examKey: string;
  slug: string;
  examName: string;
  title: string;
  year: number;
  stageOrPaper?: string | null;
  language?: string | null;
  questionCount?: number | null;
  durationMinutes?: number | null;
  maxMarks?: number | null;
  questionPaperR2Url?: string | null;
  questionPaperOfficialUrl?: string | null;
  questionPaperSizeBytes?: number | null;
  answerKeyR2Url?: string | null;
  answerKeyOfficialUrl?: string | null;
  answerKeySizeBytes?: number | null;
  answerKeyStatus: AnswerKeyStatusValue;
  updatedAt?: string;
}

export interface PublicPaperDetailItem extends PublicPaperSummaryItem {
  seoTitle?: string | null;
  questionPaperReaderUrl?: string | null;
  answerKeyReaderUrl?: string | null;
  previewQuestions?: unknown;
  createdAt?: string;
}

export interface PaperHubSummaryItem {
  examKey: string;
  examName: string;
  paperCount: number;
  latestYear: number;
}

export interface PaperHubResponse {
  examKey: string;
  examName: string | null;
  paperCount: number;
  latestYear: number | null;
  papers: PublicPaperSummaryItem[];
  jobs: PublicJobItem[];
}

import type { AffiliateProviderKey } from '@/src/lib/affiliate-recommendations';

export type AffiliateResourceType =
  'BOOK' | 'MOCK_TEST' | 'TEST_SERIES' | 'EBOOK' | 'COURSE' | 'BUNDLE';

export interface AffiliateOfferLinkItem {
  id: string;
  provider: string;
  providerKey: AffiliateProviderKey;
  resourceType?: AffiliateResourceType;
  isFree?: boolean;
  title: string;
  url: string;
  isSearchFallback: boolean;
  ctaLabel?: string;
  referralCode?: string;
  secondaryUrl?: string;
  secondaryCtaLabel?: string;
}

export interface AffiliateRecommendationItem {
  mode: 'AUTO' | 'CURATED' | 'MIXED';
  primary: AffiliateOfferLinkItem;
  secondaryOffers?: AffiliateOfferLinkItem[];
  contextualSearch: AffiliateOfferLinkItem | null;
}

export function affiliateResourceCategory(
  offer: AffiliateOfferLinkItem,
): 'Books' | 'Test Series' | 'Course' {
  if (
    offer.resourceType === 'MOCK_TEST' ||
    offer.resourceType === 'TEST_SERIES'
  ) {
    return 'Test Series';
  }
  if (offer.resourceType === 'COURSE') {
    return 'Course';
  }
  if (
    offer.resourceType === 'BOOK' ||
    offer.resourceType === 'EBOOK' ||
    offer.resourceType === 'BUNDLE'
  ) {
    return 'Books';
  }
  const text = `${offer.title} ${offer.provider}`.toLowerCase();
  if (text.includes('mock') || text.includes('test series')) {
    return 'Test Series';
  }
  if (text.includes('course') || text.includes('batch')) {
    return 'Course';
  }
  return 'Books';
}

export interface PaperDetailResponse {
  paper: PublicPaperDetailItem;
  jobs: PublicJobItem[];
  recommendation?: AffiliateRecommendationItem | null;
}

export interface PreviewQuestionItem {
  number: number;
  prompt: string;
  topic: string | null;
}

// Mandatory pdf.js options for HTTP 206 Partial Content Range streaming on mobile & desktop.
export const PDF_VIEWER_LOAD_OPTIONS = {
  disableStream: true,
  disableAutoFetch: true,
} as const;

const SLUG_SEGMENT_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidPaperSlugSegment(value: string): boolean {
  return value.length > 0 && value.length <= 128 && SLUG_SEGMENT_RE.test(value);
}

export function safePaperPdfUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password
    ) {
      return url.href;
    }
  } catch {
    // Invalid or relative URLs do not identify a PDF source.
  }
  return null;
}

// Official PDFs that may be streamed through the same-origin proxy for inline previews.
const ALLOWED_PDF_PROXY_HOSTS = new Set([
  'cdn-images.prepp.in',
  'ampri.res.in',
  'www.imtech.res.in',
  'imtech.res.in',
  'player.uacdn.net',
  'lbsedp.lbscentre.in',
  'jkssb.nic.in',
  'jkhighcourt.nic.in',
]);

export function allowedPaperPdfUrl(value: unknown): string | null {
  const url = safePaperPdfUrl(value);
  if (!url) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.port) return null;
  if (!ALLOWED_PDF_PROXY_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  if (!/\.pdf$/i.test(parsed.pathname)) return null;
  return url;
}

export function paperPdfProxyUrl(officialUrl: unknown): string | null {
  const url = allowedPaperPdfUrl(officialUrl);
  return url ? `/api/papers/official-pdf?url=${encodeURIComponent(url)}` : null;
}

function sameOriginPaperProxyPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (value.startsWith('/api/papers/official-pdf?')) {
    return value;
  }
  return null;
}

export function paperReaderPdfUrl(
  readerUrl: string | null | undefined,
  r2Url: string | null | undefined,
  officialUrl: string | null,
): string | null {
  const hostedUrl = safePaperPdfUrl(r2Url);
  const official = safePaperPdfUrl(officialUrl);
  return (
    sameOriginPaperProxyPath(readerUrl) ||
    paperPdfProxyUrl(readerUrl) ||
    safePaperPdfUrl(readerUrl) ||
    paperPdfProxyUrl(hostedUrl) ||
    hostedUrl ||
    (officialUrl === 'https://lbsedp.lbscentre.in/keys/2024/24034.pdf'
      ? '/api/papers/kerala-assistant-2024-answer-key'
      : paperPdfProxyUrl(officialUrl)) ||
    (official && /\.pdf$/i.test(new URL(official).pathname) ? official : null)
  );
}

export function formatFileSize(
  bytes: number | null | undefined,
): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes >= 1_048_576) {
    return `${(bytes / 1_048_576).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function answerKeyStatusLabel(status: AnswerKeyStatusValue): string {
  if (status === 'FINAL') return 'Final answer key';
  if (status === 'PROVISIONAL') return 'Provisional answer key';
  return 'Answer key pending';
}

export function normalizePreviewQuestions(raw: unknown): PreviewQuestionItem[] {
  if (!Array.isArray(raw)) return [];
  const items: PreviewQuestionItem[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const prompt = entry.trim();
      if (prompt) {
        items.push({ number: items.length + 1, prompt, topic: null });
      }
      continue;
    }
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      const rawPrompt =
        typeof record.prompt === 'string'
          ? record.prompt
          : typeof record.question === 'string'
            ? record.question
            : '';
      const prompt = rawPrompt.trim();
      if (!prompt) continue;
      const num =
        typeof record.number === 'number' && Number.isFinite(record.number)
          ? record.number
          : items.length + 1;
      const topic =
        typeof record.topic === 'string' && record.topic.trim()
          ? record.topic.trim()
          : null;
      items.push({ number: num, prompt, topic });
    }
  }
  return items.slice(0, 5);
}

function backendBaseUrl(): string {
  return process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
}

export async function fetchPaperHubs(): Promise<{
  hubs: PaperHubSummaryItem[];
  unavailable?: boolean;
}> {
  try {
    const res = await fetch(`${backendBaseUrl()}/api/papers`, {
      next: { revalidate: 28800 },
    });
    if (!res.ok) return { hubs: [], unavailable: true };
    const body = (await res.json()) as { hubs?: PaperHubSummaryItem[] };
    if (!Array.isArray(body?.hubs)) return { hubs: [], unavailable: true };
    return { hubs: body.hubs };
  } catch {
    return { hubs: [], unavailable: true };
  }
}

export function paperHubCacheTag(examKey: string) {
  return `paper-hub:${examKey}`;
}

export async function fetchPaperHub(
  examKey: string,
): Promise<PaperHubResponse | null | undefined> {
  if (!isValidPaperSlugSegment(examKey)) return null;
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/papers/${encodeURIComponent(examKey)}`,
      { next: { revalidate: 28800, tags: [paperHubCacheTag(examKey)] } },
    );
    if (res.status === 404) return null;
    if (!res.ok) return undefined;
    return (await res.json()) as PaperHubResponse;
  } catch {
    return undefined;
  }
}

export async function fetchPaperDetail(
  examKey: string,
  slug: string,
): Promise<PaperDetailResponse | null> {
  if (!isValidPaperSlugSegment(examKey) || !isValidPaperSlugSegment(slug)) {
    return null;
  }
  try {
    const res = await fetch(
      `${backendBaseUrl()}/api/papers/${encodeURIComponent(examKey)}/${encodeURIComponent(slug)}`,
      { next: { revalidate: 28800 } },
    );
    if (!res.ok) return null;
    return (await res.json()) as PaperDetailResponse;
  } catch {
    return null;
  }
}

export function papersIndexMetadata(origin?: string): Metadata {
  return publicPageMetadata({
    title: 'Previous Year Question Papers & Official Answer Keys',
    description:
      'Browse official government exam previous year question papers and verified answer keys directly on mobile or desktop.',
    pathname: '/papers',
    origin: origin ?? process.env.SITE_URL,
  });
}

export function paperHubMetadata(
  examKey: string,
  hub: PaperHubResponse | null,
  origin?: string,
): Metadata {
  const displayName =
    hub?.examName ||
    examKey
      .split('-')
      .map((part) => part.toUpperCase())
      .join(' ');
  const isEmpty = !hub || hub.paperCount === 0;
  return publicPageMetadata({
    title: `${displayName} Previous Year Question Papers & Answer Keys`,
    description: isEmpty
      ? `Previous year question papers and official answer keys for ${displayName} will appear here once verified.`
      : `Browse ${hub.paperCount} verified ${displayName} previous year question papers and official answer keys up to ${hub.latestYear}.`,
    pathname: `/papers/${examKey}`,
    origin: origin ?? process.env.SITE_URL,
    ...(isEmpty ? { robots: { index: false, follow: true } } : {}),
  });
}

function formatPaperFallbackTitle(paper: PublicPaperDetailItem): string {
  const trimmed = paper.title.trim();
  const hasQuestionPaper = /question\s*paper|\bqp\b/i.test(trimmed);
  const hasAnswerKey = /answer\s*key/i.test(trimmed);
  const hasYear = new RegExp(`\\b${paper.year}\\b`).test(trimmed);

  let title = trimmed;
  if (!hasQuestionPaper && !hasAnswerKey) {
    title =
      paper.answerKeyStatus !== 'NONE'
        ? `${title} Question Paper & Answer Key`
        : `${title} Question Paper`;
  } else if (
    hasQuestionPaper &&
    !hasAnswerKey &&
    paper.answerKeyStatus !== 'NONE'
  ) {
    title = `${title} & Answer Key`;
  }
  if (!hasYear) {
    title = `${title} (${paper.year})`;
  }
  return title;
}

function titleMentionsExam(title: string, examName: string): boolean {
  const examLower = examName.trim().toLowerCase();
  if (!examLower) return true;
  if (title.toLowerCase().includes(examLower)) return true;
  const acronym = examName.match(/\(([A-Z0-9]{2,10})\)\s*$/)?.[1];
  return Boolean(acronym && new RegExp(`\\b${acronym}\\b`, 'i').test(title));
}

function truncateDescription(text: string, maxLength = 160): string {
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = (lastSpace > 80 ? slice.slice(0, lastSpace) : slice)
    .replace(/[,;:\s-]+$/, '')
    .trimEnd();
  return `${trimmed}…`;
}

function formatPaperDescription(paper: PublicPaperDetailItem): string {
  const title = paper.title.trim();
  const hasYear = title.includes(String(paper.year));
  const contextParts: string[] = [];
  if (!titleMentionsExam(title, paper.examName)) {
    contextParts.push(paper.examName.trim());
  }
  if (!hasYear) {
    contextParts.push(String(paper.year));
  }
  const context = contextParts.length ? ` (${contextParts.join(', ')})` : '';
  const hasQuestionPaper = Boolean(
    paper.questionPaperR2Url || paper.questionPaperOfficialUrl,
  );
  const hasAnswerKeyFile = Boolean(
    paper.answerKeyR2Url || paper.answerKeyOfficialUrl,
  );
  const hasPdfPreview = hasQuestionPaper || hasAnswerKeyFile;
  const titleHasQuestionPaper = /\bquestion[\s-]+paper\b|\bqp\b/i.test(title);
  const titleHasAnswerKey = /\banswer[\s-]+key\b/i.test(title);
  const docPhrase =
    hasQuestionPaper && !titleHasQuestionPaper
      ? ' official question paper'
      : '';
  const statusLower = answerKeyStatusLabel(paper.answerKeyStatus).toLowerCase();
  const keyPhrase =
    paper.answerKeyStatus === 'NONE' || titleHasAnswerKey
      ? ''
      : docPhrase
        ? ` and ${statusLower}`
        : ` with ${statusLower}`;
  const previewSuffix = hasPdfPreview ? ' with fast mobile PDF preview.' : '.';
  const pendingSuffix =
    paper.answerKeyStatus === 'NONE' && !titleHasAnswerKey
      ? ' Answer key pending.'
      : '';
  return truncateDescription(
    `Read ${title}${context}${docPhrase}${keyPhrase}${previewSuffix}${pendingSuffix}`,
  );
}

export function paperDetailMetadata(
  paper: PublicPaperDetailItem,
  origin?: string,
): Metadata {
  return publicPageMetadata({
    title: paper.seoTitle?.trim() || formatPaperFallbackTitle(paper),
    description: formatPaperDescription(paper),
    pathname: `/papers/${paper.examKey}/${paper.slug}`,
    detailShareImage: true,
    origin: origin ?? process.env.SITE_URL,
  });
}

export function paperBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
  origin?: string,
) {
  const baseOrigin =
    trustedPublicOrigin(origin ?? process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: new URL(item.path, baseOrigin).href,
    })),
  };
}
