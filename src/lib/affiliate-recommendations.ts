import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const AMAZON_ASSOCIATES_TAG = 'hodivo-21';

export type AffiliateProviderKey = 'amazon' | 'examatlas' | 'testbook';
export type AffiliateMode = 'AUTO' | 'CURATED' | 'MIXED';
export type AffiliateResourceType =
  'BOOK' | 'MOCK_TEST' | 'TEST_SERIES' | 'EBOOK' | 'COURSE' | 'BUNDLE';

export interface StoredAffiliateOffer {
  id: string;
  provider: AffiliateProviderKey;
  offerTitle: string;
  resourceType?: AffiliateResourceType;
  examKey: string;
  tier?: string | null;
  discipline?: string | null;
  subject?: string | null;
  paperSlug?: string | null;
  asin?: string | null;
  trackedUrl?: string | null;
  mode?: 'CURATED' | 'MIXED';
  isFree?: boolean;
  active: boolean;
  suppressAutoFallback?: boolean;
}

export interface AffiliateCatalog {
  excludedExamKeys: string[];
  offers: StoredAffiliateOffer[];
}

export interface AffiliateCatalogRepository {
  load(): AffiliateCatalog;
}

export interface AffiliateConfig {
  enabled: boolean;
  amazonTag: string;
  disabledProviders: Set<string>;
  excludedExamKeys: Set<string>;
}

export interface AffiliateOfferLink {
  id: string;
  provider: string;
  providerKey: AffiliateProviderKey;
  resourceType?: AffiliateResourceType;
  isFree?: boolean;
  title: string;
  url: string;
  isSearchFallback: boolean;
}

export interface AffiliateRecommendationResult {
  mode: AffiliateMode;
  primary: AffiliateOfferLink;
  contextualSearch: AffiliateOfferLink | null;
}

export interface AffiliateMatchContext {
  examKey?: string | null;
  examName?: string | null;
  postName?: string | null;
  paperSlug?: string | null;
  title?: string | null;
  discipline?: string | null;
  subject?: string | null;
  stageOrPaper?: string | null;
}

const PROVIDER_DISPLAY_NAMES: Record<AffiliateProviderKey, string> = {
  amazon: 'Amazon',
  examatlas: 'ExamAtlas',
  testbook: 'Testbook',
};

const PROVIDER_HOST_ALLOWLIST: Record<AffiliateProviderKey, readonly string[]> =
  {
    amazon: ['www.amazon.in', 'amazon.in', 'amzn.to'],
    examatlas: [
      'examatlas.com',
      'www.examatlas.com',
      'examatlas.in',
      'www.examatlas.in',
    ],
    testbook: ['testbook.com', 'www.testbook.com'],
  };

const GENERIC_POST_TITLES = new Set([
  'assistant',
  'clerk',
  'officer',
  'constable',
  'driver',
  'attendant',
  'helper',
  'peon',
  'stenographer',
  'technician',
  'supervisor',
  'manager',
  'director',
  'engineer',
  'teacher',
  'nurse',
  'staff nurse',
  'lower division clerk',
  'upper division clerk',
  'multi tasking staff',
  'technical assistant',
  'junior assistant',
  'project assistant',
]);

const ASIN_RE = /^[A-Z0-9]{10}$/;

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OFFERS_PATH = path.resolve(
  MODULE_DIR,
  '../../content/affiliates/recommendations.json',
);

function normalizeToken(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function parseCsvSet(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function resolveAffiliateConfig(
  env: NodeJS.ProcessEnv = process.env,
): AffiliateConfig {
  return {
    enabled: env.AFFILIATE_ENABLED?.trim().toLowerCase() === 'true',
    amazonTag: env.AMAZON_ASSOCIATES_TAG?.trim() || AMAZON_ASSOCIATES_TAG,
    disabledProviders: parseCsvSet(env.AFFILIATE_DISABLED_PROVIDERS),
    excludedExamKeys: parseCsvSet(env.AFFILIATE_EXCLUDED_EXAM_KEYS),
  };
}

export function isValidAsin(value: unknown): value is string {
  return typeof value === 'string' && ASIN_RE.test(value.trim());
}

export function buildAmazonProductUrl(
  asin: unknown,
  tag: string = AMAZON_ASSOCIATES_TAG,
): string | null {
  if (!isValidAsin(asin)) return null;
  const cleanTag = tag.trim() || AMAZON_ASSOCIATES_TAG;
  return `https://www.amazon.in/dp/${asin.trim()}?tag=${encodeURIComponent(cleanTag)}`;
}

export function buildAmazonSearchUrl(
  query: string,
  tag: string = AMAZON_ASSOCIATES_TAG,
): string | null {
  const cleaned = query.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 3) return null;
  const cleanTag = tag.trim() || AMAZON_ASSOCIATES_TAG;
  return `https://www.amazon.in/s?k=${encodeURIComponent(cleaned)}&tag=${encodeURIComponent(cleanTag)}`;
}

export function validateProviderUrl(
  provider: AffiliateProviderKey,
  rawUrl: unknown,
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const allowedHosts = PROVIDER_HOST_ALLOWLIST[provider];
    if (
      !allowedHosts ||
      !allowedHosts.includes(parsed.hostname.toLowerCase())
    ) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function loadStoredAffiliateOffers(
  filePath: string = DEFAULT_OFFERS_PATH,
): AffiliateCatalog {
  try {
    if (!fs.existsSync(filePath)) {
      return { excludedExamKeys: [], offers: [] };
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        excludedExamKeys: [],
        offers: parsed.filter(
          (item): item is StoredAffiliateOffer =>
            Boolean(item) && typeof item === 'object' && !Array.isArray(item),
        ),
      };
    }
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const excludedExamKeys = Array.isArray(record.excludedExamKeys)
        ? record.excludedExamKeys.filter(
            (v): v is string => typeof v === 'string',
          )
        : [];
      const offers = Array.isArray(record.offers)
        ? record.offers.filter(
            (item): item is StoredAffiliateOffer =>
              Boolean(item) && typeof item === 'object' && !Array.isArray(item),
          )
        : [];
      return { excludedExamKeys, offers };
    }
    return { excludedExamKeys: [], offers: [] };
  } catch {
    return { excludedExamKeys: [], offers: [] };
  }
}

export const defaultAffiliateCatalogRepository: AffiliateCatalogRepository = {
  load: () => loadStoredAffiliateOffers(),
};

function normalizeMatchText(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\b(cbt|tier|paper)\s*([0-9]+)\b/g, '$1 $2')
    .replace(/\s+/g, ' ');
}

function matchesTokenInContext(
  requiredToken: string | null | undefined,
  context: AffiliateMatchContext,
): boolean {
  const needle = normalizeMatchText(requiredToken);
  if (!needle) return true;
  const haystack = [
    context.examKey,
    context.examName,
    context.paperSlug,
    context.title,
    context.postName,
    context.discipline,
    context.subject,
    context.stageOrPaper,
  ]
    .map((part) => normalizeMatchText(part))
    .join(' ');
  return haystack.includes(needle);
}

function resolveCuratedOfferUrl(
  offer: StoredAffiliateOffer,
  config: AffiliateConfig,
): string | null {
  if (offer.provider === 'amazon') {
    if (offer.asin) {
      return buildAmazonProductUrl(offer.asin, config.amazonTag);
    }
    return validateProviderUrl('amazon', offer.trackedUrl);
  }
  return validateProviderUrl(offer.provider, offer.trackedUrl);
}

function buildContextualExamLabel(
  context: AffiliateMatchContext,
): string | null {
  const examName = context.examName?.trim();
  const examKey = context.examKey?.trim();
  const discipline = context.discipline?.trim();
  const subject = context.subject?.trim();

  if (examName && !GENERIC_POST_TITLES.has(examName.toLowerCase())) {
    const parts = [examName];
    if (
      discipline &&
      !examName.toLowerCase().includes(discipline.toLowerCase())
    ) {
      parts.push(discipline);
    }
    if (subject && !examName.toLowerCase().includes(subject.toLowerCase())) {
      parts.push(subject);
    }
    return parts.join(' ');
  }

  if (examKey && examKey.includes('-')) {
    const readable = examKey
      .split('-')
      .map((seg) =>
        seg.length <= 3
          ? seg.toUpperCase()
          : seg[0].toUpperCase() + seg.slice(1),
      )
      .join(' ');
    return discipline ? `${readable} ${discipline}` : readable;
  }

  const postName = context.postName?.trim();
  if (
    postName &&
    postName.length >= 12 &&
    !GENERIC_POST_TITLES.has(postName.toLowerCase())
  ) {
    return postName;
  }

  return null;
}

function buildAutoAmazonOffer(
  context: AffiliateMatchContext,
  config: AffiliateConfig,
): AffiliateOfferLink | null {
  if (config.disabledProviders.has('amazon')) return null;
  const label = buildContextualExamLabel(context);
  if (!label) return null;

  const query = `${label} previous year papers book`;
  const url = buildAmazonSearchUrl(query, config.amazonTag);
  if (!url) return null;

  return {
    id: `auto-amazon-${normalizeToken(context.examKey || label).replace(/[^a-z0-9]+/g, '-')}`,
    provider: PROVIDER_DISPLAY_NAMES.amazon,
    providerKey: 'amazon',
    title: `${label} Books & Previous Year Papers`,
    url,
    isSearchFallback: true,
  };
}

function curatedSpecificity(offer: StoredAffiliateOffer): number {
  return (
    (normalizeToken(offer.paperSlug) ? 8 : 0) +
    (normalizeToken(offer.tier) ? 4 : 0) +
    (normalizeToken(offer.discipline) ? 2 : 0) +
    (normalizeToken(offer.subject) ? 2 : 0)
  );
}

/**
 * Shared server-side affiliate recommendation resolver for both paper and job detail pages.
 * Fails open (returns null) on any error or intentional restriction.
 */
export function resolveAffiliateRecommendation(
  context: AffiliateMatchContext,
  catalog: AffiliateCatalog = defaultAffiliateCatalogRepository.load(),
  config: AffiliateConfig = resolveAffiliateConfig(),
  rotationKey?: string,
): AffiliateRecommendationResult | null {
  try {
    if (!config.enabled) return null;

    const examKey = normalizeToken(context.examKey);
    const allExcluded = new Set([
      ...config.excludedExamKeys,
      ...catalog.excludedExamKeys.map((k) => normalizeToken(k)),
    ]);
    if (examKey && allExcluded.has(examKey)) {
      return null;
    }

    const paperSlug = normalizeToken(context.paperSlug);

    if (examKey) {
      const examOffers = catalog.offers.filter(
        (offer) => normalizeToken(offer.examKey) === examKey,
      );

      // Respect intentional suppression on inactive curated offers
      const suppressed = examOffers.some(
        (offer) =>
          !offer.active &&
          offer.suppressAutoFallback === true &&
          (!normalizeToken(offer.paperSlug) ||
            normalizeToken(offer.paperSlug) === paperSlug) &&
          matchesTokenInContext(offer.discipline, context) &&
          matchesTokenInContext(offer.subject, context),
      );
      if (suppressed) return null;

      const matchedCurated = examOffers
        .filter((offer) => {
          if (!offer.active) return false;
          if (config.disabledProviders.has(offer.provider)) return false;
          const offerSlug = normalizeToken(offer.paperSlug);
          if (offerSlug && offerSlug !== paperSlug) return false;
          if (!matchesTokenInContext(offer.tier, context)) return false;
          if (!matchesTokenInContext(offer.discipline, context)) return false;
          if (!matchesTokenInContext(offer.subject, context)) return false;
          return resolveCuratedOfferUrl(offer, config) !== null;
        })
        .sort((a, b) => {
          return (
            curatedSpecificity(b) - curatedSpecificity(a) ||
            Number(Boolean(b.isFree)) - Number(Boolean(a.isFree))
          );
        });

      let winner = matchedCurated[0];
      if (winner && rotationKey) {
        const specificity = curatedSpecificity(winner);
        const equivalent = matchedCurated.filter(
          (offer) => curatedSpecificity(offer) === specificity,
        );
        const seed = createHash('sha256')
          .update(rotationKey)
          .digest()
          .readUInt32BE();
        winner = equivalent[seed % equivalent.length];
      }
      if (winner) {
        const url = resolveCuratedOfferUrl(winner, config);
        if (url) {
          const primary: AffiliateOfferLink = {
            id: winner.id,
            provider: PROVIDER_DISPLAY_NAMES[winner.provider],
            providerKey: winner.provider,
            resourceType: winner.resourceType,
            isFree: winner.isFree,
            title: winner.offerTitle.trim(),
            url,
            isSearchFallback: false,
          };
          const isExamAtlasMock =
            winner.provider === 'examatlas' &&
            (winner.resourceType === 'MOCK_TEST' ||
              winner.resourceType === 'TEST_SERIES');
          const wantsMixed =
            winner.mode === 'MIXED' ||
            (isExamAtlasMock && winner.mode !== 'CURATED');
          const contextualSearch = wantsMixed
            ? buildAutoAmazonOffer(context, config)
            : null;
          return {
            mode: contextualSearch ? 'MIXED' : 'CURATED',
            primary,
            contextualSearch,
          };
        }
      }
    }

    const autoOffer = buildAutoAmazonOffer(context, config);
    if (!autoOffer) return null;

    return {
      mode: 'AUTO',
      primary: autoOffer,
      contextualSearch: null,
    };
  } catch {
    return null;
  }
}
