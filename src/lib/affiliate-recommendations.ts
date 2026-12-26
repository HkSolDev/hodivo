import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AFFILIATE_PROVIDER_PRIORITY,
  affiliateProviderPriority,
  type AffiliateProviderKey,
} from '../../frontend/affiliate-provider-priority.js';

export const AMAZON_ASSOCIATES_TAG = 'hodivo-21';

export type { AffiliateProviderKey };
export type AffiliateMode = 'AUTO' | 'CURATED' | 'MIXED';
export type AffiliateResourceType =
  'BOOK' | 'MOCK_TEST' | 'TEST_SERIES' | 'EBOOK' | 'COURSE' | 'BUNDLE';

export interface StoredAffiliateOffer {
  id: string;
  provider: AffiliateProviderKey;
  offerTitle: string;
  resourceType?: AffiliateResourceType;
  examKey: string;
  examKeys?: string[];
  tier?: string | null;
  discipline?: string | null;
  subject?: string | null;
  paperSlug?: string | null;
  asin?: string | null;
  trackedUrl?: string | null;
  ctaLabel?: string | null;
  mode?: 'CURATED' | 'MIXED';
  isFree?: boolean;
  active: boolean;
  suppressAutoFallback?: boolean;
}

export interface ProviderReferralInvite {
  code: string;
  url: string;
  ctaLabel?: string;
}

export interface AffiliateCatalog {
  excludedExamKeys: string[];
  examKeyAliases?: Record<string, string>;
  providerReferralInvites?: Partial<
    Record<AffiliateProviderKey, ProviderReferralInvite>
  >;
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
  ctaLabel?: string;
  referralCode?: string;
  secondaryUrl?: string;
  secondaryCtaLabel?: string;
}

export interface AffiliateRecommendationResult {
  mode: AffiliateMode;
  primary: AffiliateOfferLink;
  secondaryOffers?: AffiliateOfferLink[];
  contextualSearch: AffiliateOfferLink | null;
}

export interface AffiliateMatchContext {
  examKey?: string | null;
  examName?: string | null;
  postName?: string | null;
  organization?: string | null;
  paperSlug?: string | null;
  title?: string | null;
  discipline?: string | null;
  subject?: string | null;
  stageOrPaper?: string | null;
  requireExactStage?: boolean;
}

const AFFILIATE_PROVIDERS: Record<
  AffiliateProviderKey,
  { displayName: string; hosts: readonly string[]; priority: number }
> = {
  examatlas: {
    displayName: 'ExamAtlas',
    hosts: [
      'examatlas.com',
      'www.examatlas.com',
      'examatlas.in',
      'www.examatlas.in',
    ],
    priority: AFFILIATE_PROVIDER_PRIORITY.examatlas,
  },
  testseriespro: {
    displayName: 'Test Series Pro',
    hosts: ['testseriespro.com', 'www.testseriespro.com'],
    priority: AFFILIATE_PROVIDER_PRIORITY.testseriespro,
  },
  amazon: {
    displayName: 'Amazon',
    hosts: ['www.amazon.in', 'amazon.in', 'amzn.to'],
    priority: AFFILIATE_PROVIDER_PRIORITY.amazon,
  },
  testbook: {
    displayName: 'Testbook',
    hosts: ['testbook.com', 'www.testbook.com'],
    priority: AFFILIATE_PROVIDER_PRIORITY.testbook,
  },
  pw: {
    displayName: 'Physics Wallah',
    hosts: ['pw.live', 'www.pw.live', 'store.pw.live'],
    priority: AFFILIATE_PROVIDER_PRIORITY.pw,
  },
  bookchor: {
    displayName: 'Bookchor',
    hosts: ['www.bookchor.com', 'bookchor.com'],
    priority: AFFILIATE_PROVIDER_PRIORITY.bookchor,
  },
  inrdeals: {
    displayName: 'INRDeals',
    hosts: [],
    priority: AFFILIATE_PROVIDER_PRIORITY.inrdeals,
  },
};

const DEFAULT_EXAM_KEY_ALIASES: Readonly<Record<string, string>> = {
  'cbse-ctet': 'ctet',
  'cbse-ctet-december': 'ctet',
  'bseb-bihar-stet': 'bihar-stet',
  'ssc-cpo-si': 'ssc-cpo',
  'dsssb-mts-810-26': 'dsssb-mts',
};

const CANONICAL_EXAM_LABELS: Readonly<Record<string, string>> = {
  'indian-coast-guard-assistant-commandant':
    'Indian Coast Guard Assistant Commandant CGCAT',
  'ssc-cgl': 'SSC CGL',
  'ssc-chsl': 'SSC CHSL',
  'ssc-mts': 'SSC MTS',
  'ssc-gd': 'SSC GD Constable',
  'ssc-gd-constable': 'SSC GD Constable',
  'ssc-cpo': 'SSC CPO',
  'ssc-je': 'SSC JE',
  'ssc-stenographer': 'SSC Stenographer',
  'ssc-selection-post': 'SSC Selection Post',
  'rrb-ntpc': 'RRB NTPC',
  'rrb-ntpc-ug': 'RRB NTPC',
  'rrb-ntpc-undergraduate': 'RRB NTPC',
  'rrb-group-d': 'RRB Group D',
  'rrb-alp': 'RRB ALP',
  'rrb-je': 'RRB JE',
  'rpf-constable': 'RPF Constable',
  'rpf-si': 'RPF SI',
  'upsc-cse': 'UPSC Civil Services',
  'upsc-cds': 'UPSC CDS',
  'upsc-nda': 'UPSC NDA',
  'upsc-epfo': 'UPSC EPFO APFC',
  'upsc-capf': 'UPSC CAPF',
  afcat: 'AFCAT',
  'army-agniveer': 'Army Agniveer GD',
  'crpf-constable': 'CRPF Constable',
  ctet: 'CTET',
  uptet: 'UPTET',
  htet: 'HTET',
  reet: 'REET',
  'bihar-stet': 'Bihar STET',
  'bpsc-cce': 'BPSC',
  'bpsc-tre': 'BPSC TRE',
  'bpsc-aedo': 'BPSC AEDO',
  'bssc-inter-level': 'BSSC Inter Level',
  'up-police-constable': 'UP Police Constable',
  'up-police-si': 'UP Police SI',
  'delhi-police-constable': 'Delhi Police Constable',
  'mp-police-constable': 'MP Police Constable',
  'mp-police-driver': 'MP Police Driver',
  'uksssc-police-constable': 'Uttarakhand Police Constable',
  'uppsc-pcs': 'UPPSC PCS',
  'uppsc-apo': 'UPPSC APO',
  'uppsc-ro-aro': 'UPPSC RO ARO',
  'uppsc-civil-judge': 'UPPSC Civil Judge',
  'upsssc-pet': 'UPSSSC PET',
  'dsssb-mts': 'DSSSB MTS',
  'dsssb-je-electrical': 'DSSSB JE Electrical',
  'rssb-je': 'RSSB JE',
  'rssb-cet-12th-level': 'RSSB CET 12th Level',
  'rajasthan-cet-graduates': 'Rajasthan CET Graduate',
  'haryana-cet-group-d': 'Haryana CET Group D',
  'ibps-po': 'IBPS PO',
  'ibps-clerk': 'IBPS Clerk',
  'ibps-rrb-clerk': 'IBPS RRB Clerk',
  'ibps-rrb-po': 'IBPS RRB PO',
  'sbi-po': 'SBI PO',
  'sbi-clerk': 'SBI Clerk',
  'rbi-grade-a': 'RBI Grade A',
  'rbi-grade-b': 'RBI Grade B',
  'sidbi-grade-a': 'SIDBI Grade A',
  'sidbi-grade-b': 'SIDBI Grade B',
  'nabard-grade-a': 'NABARD Grade A',
  'ugc-net': 'UGC NET',
  'csir-net': 'CSIR NET',
  'clat-ug': 'CLAT UG',
  'clat-pg': 'CLAT PG',
  'gate-civil-ce': 'GATE Civil Engineering',
  'gate-mechanical-me': 'GATE Mechanical Engineering',
  'gate-me': 'GATE Mechanical Engineering',
  'gate-electrical-ee': 'GATE Electrical Engineering',
  'gate-electronics-ec': 'GATE Electronics ECE',
  'gate-computer-science-cs': 'GATE Computer Science',
  'gate-data-science-da': 'GATE Data Science AI',
  'barc-oces-dgfs': 'BARC OCES',
  'bhel-engineer-trainee': 'BHEL Engineer Trainee',
  'mpsc-group-c': 'MPSC Group C',
  'wbpsc-clerkship': 'WBPSC Clerkship',
  'opsc-aso': 'OPSC ASO',
  'appsc-group-2': 'APPSC Group 2',
  'allahabad-high-court-ro': 'Allahabad High Court RO ARO',
  'up-tgt': 'UP TGT',
  'up-pgt': 'UP PGT',
  'kvs-nvs': 'KVS NVS',
};

const INFERRED_EXAM_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bafcat\b/i, 'afcat'],
  [/\buptet\b/i, 'uptet'],
  [/\bctet\b/i, 'ctet'],
  [/\bbihar\s*stet\b|\bbseb\b.*\bstet\b/i, 'bihar-stet'],
  [/\bup(?:essc)?\b.*\bpgt\b|\bup\s*pgt\b/i, 'up-pgt'],
  [/\bup(?:essc)?\b.*\btgt\b|\bup\s*tgt\b/i, 'up-tgt'],
  [/\bbpsc\b.*\btre\b/i, 'bpsc-tre'],
  [/\bbpsc\b.*\b(?:cce|combined\s+competitive)\b/i, 'bpsc-cce'],
  [/\bbpsc\b.*\baedo\b/i, 'bpsc-aedo'],
  [/\bsidbi\b.*\bgrade\s*['"]?a['"]?/i, 'sidbi-grade-a'],
  [/\bsidbi\b.*\bgrade\s*['"]?b['"]?/i, 'sidbi-grade-b'],
  [/\bbhel\b.*\bengineer\s+trainee\b/i, 'bhel-engineer-trainee'],
  [/\bappsc\b.*\bgroup[- ]?(?:ii|2)\b/i, 'appsc-group-2'],
  [/\buttarakhand\b.*\bconstable\b/i, 'uksssc-police-constable'],
  [/\bdelhi\s*police\b.*\bconstable\b/i, 'delhi-police-constable'],
  [/\bmp\s*police\b.*\bconstable\b/i, 'mp-police-constable'],
  [/\bmp\s*police\b.*\bdriver\b/i, 'mp-police-driver'],
  [/\bcrpf\b.*\bconstable\b/i, 'crpf-constable'],
  [/\brbi\b.*\bgrade\s*['"]?a['"]?/i, 'rbi-grade-a'],
  [/\brbi\b.*\bgrade\s*['"]?b['"]?/i, 'rbi-grade-b'],
  [/\bibps\b.*\brrb\b.*\b(?:office\s+assistant|clerk)\b/i, 'ibps-rrb-clerk'],
  [/\bibps\b.*\brrb\b.*\b(?:po|officer\s+scale)\b/i, 'ibps-rrb-po'],
  [/\bibps\b.*\bpo\b/i, 'ibps-po'],
  [/\bibps\b.*\bclerk\b/i, 'ibps-clerk'],
  [/\bsbi\b.*\bpo\b/i, 'sbi-po'],
  [/\bsbi\b.*\bclerk\b/i, 'sbi-clerk'],
  [/\bssc\b.*\bcgl\b/i, 'ssc-cgl'],
  [/\bssc\b.*\bchsl\b/i, 'ssc-chsl'],
  [/\bssc\b.*\bcpo\b/i, 'ssc-cpo'],
  [/\bssc\b.*\bgd\b/i, 'ssc-gd-constable'],
  [/\bssc\b.*\bmts\b/i, 'ssc-mts'],
  [/\bssc\b.*\bstenographer\b/i, 'ssc-stenographer'],
  [/\bssc\b.*\bselection\s+post\b/i, 'ssc-selection-post'],
  [/\bssc\b.*\b(?:junior\s+engineer|je)\b/i, 'ssc-je'],
  [/\brrb\b.*\bntpc\b/i, 'rrb-ntpc'],
  [/\brrb\b.*\balp\b/i, 'rrb-alp'],
  [/\brrb\b.*\bje\b/i, 'rrb-je'],
  [/\brrb\b.*\bgroup\s*d\b/i, 'rrb-group-d'],
  [/\bupsc\b.*\bnda\b/i, 'upsc-nda'],
  [/\bupsc\b.*\b(?:cds|combined\s+defence\s+services)\b/i, 'upsc-cds'],
  [/\bupsc\b.*\bcapf\b/i, 'upsc-capf'],
  [/\bupsc\b.*\bepfo\b/i, 'upsc-epfo'],
  [/\buppsc\b.*\bpcs\b/i, 'uppsc-pcs'],
  [/\buppsc\b.*\bro\b/i, 'uppsc-ro-aro'],
  [/\bupsssc\b.*\bpet\b/i, 'upsssc-pet'],
  [/\bup\s*police\b.*\bconstable\b/i, 'up-police-constable'],
  [/\bup\s*police\b.*\b(?:sub\s*inspector|si)\b/i, 'up-police-si'],
  [/\bkvs\b|\bnvs\b/i, 'kvs-nvs'],
  [/\bugc[- ]?net\b/i, 'ugc-net'],
  [/\bcsir[- ]?net\b/i, 'csir-net'],
];

const NON_BOOK_RECRUITMENT_RE =
  /\b(?:apprentice(?:ship)?s?|contractual|intern(?:ship)?s?|fellow(?:ship)?s?|retired|deputation|guest\s+faculty|visiting\s+faculty|ad[- ]?hoc|locum|honorarium|walk[- ]?in|anganwadi|sahayika|karyakatri|asha\s+worker|project\s+(?:intern|assistant|associate|engineer|nurse|research|technical|staff)|research\s+(?:assistant|associate|analyst)|support\s+person|pocso|yoga\s+instructor|sports\s+coach|beldar|whitewasher|carpenter|plumber|wireman|cook|peon|attendant|dresser|caretaker|videographer|photographer|copy\s*editor|(?:assistant|associate)\s+professor|professor|medical\s+officer|consultant|radiologist|sonologist)\b/i;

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

function resolveDefaultCatalogPath(): string {
  const cwdPath = path.resolve(process.cwd(), 'content/affiliates');
  if (fs.existsSync(cwdPath)) return cwdPath;
  return path.resolve(MODULE_DIR, '../../content/affiliates');
}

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
    const providerMeta = AFFILIATE_PROVIDERS[provider];
    if (!providerMeta) return null;
    const host = parsed.hostname.toLowerCase();
    if (providerMeta.hosts.includes(host)) {
      if (provider === 'testseriespro' && !parsed.searchParams.get('ref')) {
        parsed.searchParams.set('ref', 'hksoldev');
        return parsed.href;
      }
      return trimmed;
    }
    if (provider === 'bookchor' || provider === 'inrdeals') {
      if (host === 'inr.li' && /^\/[A-Za-z0-9_-]+$/.test(parsed.pathname)) {
        return trimmed;
      }
      if (host === 'linkinr.com' && parsed.pathname === '/') {
        const campaignId = parsed.searchParams.get('campaign_id')?.trim();
        const inventoryId = parsed.searchParams.get('inventory_id')?.trim();
        const targetRaw = parsed.searchParams.get('url')?.trim();
        if (!campaignId || !inventoryId || !targetRaw) return null;
        const target = new URL(targetRaw);
        if (
          target.protocol === 'https:' &&
          !target.username &&
          !target.password &&
          (provider === 'inrdeals' ||
            providerMeta.hosts.includes(target.hostname.toLowerCase()))
        ) {
          return trimmed;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

function isAffiliateProviderKey(value: unknown): value is AffiliateProviderKey {
  return typeof value === 'string' && value in AFFILIATE_PROVIDERS;
}

function parseOfferArray(
  rawOffers: unknown,
  defaultProvider?: AffiliateProviderKey,
): StoredAffiliateOffer[] {
  if (!Array.isArray(rawOffers)) return [];
  const offers: StoredAffiliateOffer[] = [];
  for (const item of rawOffers) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const provider = isAffiliateProviderKey(record.provider)
      ? record.provider
      : defaultProvider;
    if (!provider) continue;
    offers.push({
      ...(record as unknown as StoredAffiliateOffer),
      provider,
    });
  }
  return offers;
}

function parseReferralInvite(
  raw: unknown,
  provider: AffiliateProviderKey | undefined,
): ProviderReferralInvite | null {
  if (!provider || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (record.active !== true) return null;
  const code = typeof record.code === 'string' ? record.code.trim() : '';
  const url = validateProviderUrl(provider, record.url);
  if (!code || !url) return null;
  const ctaLabel =
    typeof record.ctaLabel === 'string' && record.ctaLabel.trim()
      ? record.ctaLabel.trim()
      : undefined;
  return { code, url, ...(ctaLabel ? { ctaLabel } : {}) };
}
function parseAliases(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && k.trim() && v.trim()) {
      result[normalizeToken(k)] = normalizeToken(v);
    }
  }
  return result;
}

export function loadStoredAffiliateOffers(
  targetPath: string = resolveDefaultCatalogPath(),
): AffiliateCatalog {
  try {
    if (!fs.existsSync(targetPath)) {
      return { excludedExamKeys: [], examKeyAliases: {}, offers: [] };
    }
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      let excludedExamKeys: string[] = [];
      let examKeyAliases: Record<string, string> = {};
      const configPath = path.join(targetPath, 'config.json');
      if (fs.existsSync(configPath)) {
        const parsedConfig = JSON.parse(
          fs.readFileSync(configPath, 'utf8'),
        ) as Record<string, unknown>;
        if (Array.isArray(parsedConfig.excludedExamKeys)) {
          excludedExamKeys = parsedConfig.excludedExamKeys.filter(
            (v): v is string => typeof v === 'string',
          );
        }
        examKeyAliases = parseAliases(parsedConfig.examKeyAliases);
      }
      const providersDir = path.join(targetPath, 'providers');
      const offers: StoredAffiliateOffer[] = [];
      const providerReferralInvites: Partial<
        Record<AffiliateProviderKey, ProviderReferralInvite>
      > = {};
      if (
        fs.existsSync(providersDir) &&
        fs.statSync(providersDir).isDirectory()
      ) {
        const files = fs
          .readdirSync(providersDir)
          .filter((name) => name.endsWith('.json'))
          .sort();
        for (const file of files) {
          const stem = file.replace(/\.json$/i, '').toLowerCase();
          const parsed = JSON.parse(
            fs.readFileSync(path.join(providersDir, file), 'utf8'),
          ) as unknown;
          if (Array.isArray(parsed)) {
            offers.push(
              ...parseOfferArray(
                parsed,
                isAffiliateProviderKey(stem) ? stem : undefined,
              ),
            );
          } else if (parsed && typeof parsed === 'object') {
            const record = parsed as Record<string, unknown>;
            const fileProvider = isAffiliateProviderKey(record.provider)
              ? record.provider
              : isAffiliateProviderKey(stem)
                ? stem
                : undefined;
            const invite = parseReferralInvite(
              record.referralInvite,
              fileProvider,
            );
            if (fileProvider && invite) {
              providerReferralInvites[fileProvider] = invite;
            }
            offers.push(...parseOfferArray(record.offers, fileProvider));
          }
        }
      }
      return {
        excludedExamKeys,
        examKeyAliases,
        ...(Object.keys(providerReferralInvites).length > 0
          ? { providerReferralInvites }
          : {}),
        offers,
      };
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        excludedExamKeys: [],
        examKeyAliases: {},
        offers: parseOfferArray(parsed),
      };
    }
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const excludedExamKeys = Array.isArray(record.excludedExamKeys)
        ? record.excludedExamKeys.filter(
            (v): v is string => typeof v === 'string',
          )
        : [];
      const examKeyAliases = parseAliases(record.examKeyAliases);
      const offers = parseOfferArray(record.offers);
      return { excludedExamKeys, examKeyAliases, offers };
    }
    return { excludedExamKeys: [], examKeyAliases: {}, offers: [] };
  } catch {
    return { excludedExamKeys: [], examKeyAliases: {}, offers: [] };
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
    .replace(
      /\b(cbt|tier|paper)\s+(iii|ii|i)\b/g,
      (_match, stage: string, numeral: string) => `${stage} ${numeral.length}`,
    )
    .replace(/\b(cbt|tier|paper)\s*([0-9]+)\b/g, '$1 $2')
    .replace(/\s+/g, ' ');
}

export function matchesAffiliateTier(
  tier: string | null | undefined,
  stage: string | null | undefined,
): boolean {
  return normalizeMatchText(tier) === normalizeMatchText(stage);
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

function inferExamKeyFromContext(context: AffiliateMatchContext): string {
  const primaryText = [context.examName, context.postName, context.title]
    .filter(
      (part): part is string =>
        typeof part === 'string' && part.trim().length > 0,
    )
    .join(' ');
  const combined = [primaryText, context.organization]
    .filter(
      (part): part is string =>
        typeof part === 'string' && part.trim().length > 0,
    )
    .join(' ');
  if (!combined) return '';

  // Distinguish multi-post DSSSB notices using post-level text before org-level text
  if (/\bdsssb\b|\bpost\s*code\s*8(?:09|10)\/26\b/i.test(combined)) {
    const postScope = primaryText || combined;
    if (
      /\b(?:junior\s+engineer|je)\b.*\belectrical\b|\bpost\s*code\s*809\/26\b/i.test(
        postScope,
      )
    ) {
      return 'dsssb-je-electrical';
    }
    if (
      /\b(?:multi[- ]?tasking\s+staff|mts)\b|\bpost\s*code\s*810\/26\b/i.test(
        postScope,
      )
    ) {
      return 'dsssb-mts';
    }
  }

  for (const [pattern, key] of INFERRED_EXAM_PATTERNS) {
    if (pattern.test(combined)) return key;
  }
  return '';
}

function isNonBookRecruitment(context: AffiliateMatchContext): boolean {
  const combined = [
    context.examKey,
    context.examName,
    context.postName,
    context.title,
    context.organization,
  ]
    .filter(
      (part): part is string =>
        typeof part === 'string' && part.trim().length > 0,
    )
    .join(' ');
  return Boolean(combined) && NON_BOOK_RECRUITMENT_RE.test(combined);
}

const INTERNSHIP_OR_APPRENTICE_RE =
  /\b(?:intern(?:ship)?s?|apprentice(?:ship)?s?|fellow(?:ship)?s?)\b/i;

const INTERNSHIP_PREP_RULES: ReadonlyArray<{
  pattern: RegExp;
  slug: string;
  title: string;
  query: string;
}> = [
  {
    pattern:
      /\b(?:rbi|sebi|nabard|bank(?:ing)?|finance|econom(?:ic|ics)|commerce|audit|account)\b/i,
    slug: 'banking-internship',
    title: 'Banking, Finance & Interview Preparation Books',
    query: 'RBI banking economics interview preparation books',
  },
  {
    pattern:
      /\b(?:drdo|isro|nicsi|nic|digital\s+india|software|coding|computer|\bit\b|data|cyber|\bai\b|\bml\b|electron|b\.?tech|engineering|\bsag\b|csir|barc)\b/i,
    slug: 'tech-internship',
    title: 'Technical Interview, Coding & Aptitude Books',
    query: 'technical interview coding aptitude preparation books',
  },
  {
    pattern:
      /\b(?:apprentice(?:ship)?s?|\biti\b|trade|technician|fitter|electrician|welder|diploma)\b/i,
    slug: 'apprentice-prep',
    title: 'Apprentice & Technical Trade Exam Books',
    query: 'ITI technician apprentice exam preparation books',
  },
];

const DEFAULT_INTERNSHIP_PREP = {
  slug: 'career-internship',
  title: 'Aptitude, Interview & Career Preparation Books',
  query: 'aptitude logical reasoning interview preparation books',
};

function cleanFallbackSearchTopic(rawText: string): string {
  return rawText
    .replace(/\([^)]*(?:post|vacanc|code|advt|rs\.|stipend)[^)]*\)/gi, ' ')
    .replace(/\((?:code\s*[a-z0-9/-]+)\)/gi, ' ')
    .replace(/\b(?:rs\.?|inr)\s*[0-9,]+(?:\s*[-/a-z]+)?/gi, ' ')
    .replace(/\b(?:advt\.?\s*no\.?|post\s*code)\s*[a-z0-9/.-]+/gi, ' ')
    .replace(
      /\b(?:apply\s+online|online\s+apply|online\s+form|eligibility\s+test|recruitment|notification|syllabus|answer\s+key|stipend|key)\b/gi,
      ' ',
    )
    .replace(/\b20[2-3][0-9](?:\s*[-–]\s*(?:20)?[2-3][0-9])?\b/g, ' ')
    .replace(/[|/–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAutoFallbackSpec(
  context: AffiliateMatchContext,
  canonicalExamKey: string,
  hasCuratedMatch: boolean,
): { idSlug: string; title: string; query: string; ctaLabel?: string } | null {
  if (canonicalExamKey === 'current-affairs') return null;

  const rawKey = normalizeToken(context.examKey);
  const canonicalLabel =
    CANONICAL_EXAM_LABELS[canonicalExamKey] ?? CANONICAL_EXAM_LABELS[rawKey];
  const discipline = context.discipline?.trim();
  const subject = context.subject?.trim();

  if (canonicalLabel) {
    const parts = [canonicalLabel];
    if (
      discipline &&
      !canonicalLabel.toLowerCase().includes(discipline.toLowerCase())
    ) {
      parts.push(discipline);
    }
    if (
      subject &&
      !canonicalLabel.toLowerCase().includes(subject.toLowerCase())
    ) {
      parts.push(subject);
    }
    const label = parts.join(' ');
    return {
      idSlug: canonicalExamKey || context.examKey || label,
      title:
        canonicalExamKey === 'indian-coast-guard-assistant-commandant'
          ? 'Find CGCAT previous-year paper books'
          : `${label} Previous Year Solved Papers`,
      query: `${label} previous year papers book`,
    };
  }

  if (hasCuratedMatch) {
    const examName = context.examName?.trim();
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
      const label = parts.join(' ');
      return {
        idSlug: canonicalExamKey || context.examKey || label,
        title: `${label} Previous Year Solved Papers`,
        query: `${label} previous year papers book`,
      };
    }
    return null;
  }

  const combined = [
    context.examName,
    context.postName,
    context.title,
    context.organization,
    context.discipline,
    context.subject,
  ]
    .filter(
      (part): part is string =>
        typeof part === 'string' && part.trim().length > 0,
    )
    .join(' ');
  if (!combined) return null;

  // Bare generic post titles without an exam or organization lack reliable search intent.
  if (
    !rawKey &&
    !context.examName?.trim() &&
    !context.organization?.trim() &&
    GENERIC_POST_TITLES.has(
      cleanFallbackSearchTopic(
        context.postName || context.title || '',
      ).toLowerCase(),
    )
  ) {
    return null;
  }

  if (
    /\bindian\s+navy\b.*\bcadet\b|\b10\+2\b.*\bb\.?tech\b.*\bcadet\b/i.test(
      combined,
    )
  ) {
    return {
      idSlug: 'indian-navy-btech-cadet-ssb',
      title: 'Indian Navy B.Tech Cadet Entry & SSB Interview Books',
      query: 'SSB interview Indian Navy NDA preparation books',
      ctaLabel: 'Browse preparation books',
    };
  }

  if (INTERNSHIP_OR_APPRENTICE_RE.test(combined)) {
    const matched =
      INTERNSHIP_PREP_RULES.find((rule) => rule.pattern.test(combined)) ??
      DEFAULT_INTERNSHIP_PREP;
    return {
      idSlug: matched.slug,
      title: matched.title,
      query: matched.query,
      ctaLabel: 'Browse preparation books',
    };
  }

  const rawTopic =
    context.examName?.trim() ||
    context.postName?.trim() ||
    context.title?.trim() ||
    '';
  const cleanedTopic = cleanFallbackSearchTopic(rawTopic);
  if (!cleanedTopic || GENERIC_POST_TITLES.has(cleanedTopic.toLowerCase())) {
    return null;
  }

  if (isNonBookRecruitment(context)) {
    return {
      idSlug: canonicalExamKey || context.examKey || cleanedTopic,
      title: `${cleanedTopic} Preparation & Interview Books`,
      query: `${cleanedTopic} exam interview preparation books`,
      ctaLabel: 'Browse preparation books',
    };
  }

  return {
    idSlug: canonicalExamKey || context.examKey || cleanedTopic,
    title: `${cleanedTopic} Exam Preparation Books`,
    query: `${cleanedTopic} exam preparation previous year papers book`,
    ctaLabel: 'Browse preparation books',
  };
}

function buildAutoAmazonOffer(
  context: AffiliateMatchContext,
  config: AffiliateConfig,
  canonicalExamKey: string = canonicalizeAffiliateExamKey(
    context.examKey ?? '',
  ),
  hasCuratedMatch = false,
): AffiliateOfferLink | null {
  if (config.disabledProviders.has('amazon')) return null;
  const spec = buildAutoFallbackSpec(
    context,
    canonicalExamKey,
    hasCuratedMatch,
  );
  if (!spec) return null;

  const url = buildAmazonSearchUrl(spec.query, config.amazonTag);
  if (!url) return null;

  return {
    id: `auto-amazon-${normalizeToken(spec.idSlug).replace(/[^a-z0-9]+/g, '-')}`,
    provider: AFFILIATE_PROVIDERS.amazon.displayName,
    providerKey: 'amazon',
    resourceType: 'BOOK',
    title: spec.title,
    url,
    isSearchFallback: true,
    ...(spec.ctaLabel ? { ctaLabel: spec.ctaLabel } : {}),
  };
}

function canonicalizeAffiliateExamKey(
  rawExamKey: string,
  catalogAliases?: Record<string, string>,
): string {
  const normalized = normalizeToken(rawExamKey);
  if (!normalized) return '';
  const aliased =
    catalogAliases?.[normalized] ?? DEFAULT_EXAM_KEY_ALIASES[normalized];
  if (aliased) return normalizeToken(aliased);
  if (
    /^rrb-ntpc-(?:undergraduate|graduate)(?:-cen-[a-z0-9-]+)?$/.test(normalized)
  ) {
    return 'rrb-ntpc';
  }
  if (/^ibps-crp-rrbs-[ivxlcdm]+-office-assistant$/.test(normalized)) {
    return 'ibps-rrb-clerk';
  }
  return normalized;
}

function offerMatchesExamKey(
  offer: StoredAffiliateOffer,
  rawKey: string,
  canonicalKey: string,
): boolean {
  const keys = [
    normalizeToken(offer.examKey),
    ...(Array.isArray(offer.examKeys)
      ? offer.examKeys.map((k) => normalizeToken(k))
      : []),
  ].filter(Boolean);
  if (keys.length === 0) return false;
  return (
    keys.includes(rawKey) ||
    (Boolean(canonicalKey) && keys.includes(canonicalKey))
  );
}

function providerPriority(provider: AffiliateProviderKey): number {
  return affiliateProviderPriority(provider);
}

function curatedSpecificity(offer: StoredAffiliateOffer): number {
  return (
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
    const exactStage = normalizeMatchText(context.stageOrPaper);
    if (context.requireExactStage && !exactStage) return null;

    const rawExamKey = normalizeToken(context.examKey);
    const isCoastGuardAssistantCommandant =
      /\bcoast guard\b/i.test(
        [context.postName, context.title, context.organization].join(' '),
      ) &&
      /\bassistant commandant\b/i.test(
        [context.postName, context.title].join(' '),
      );
    const examKey = isCoastGuardAssistantCommandant
      ? 'indian-coast-guard-assistant-commandant'
      : rawExamKey || inferExamKeyFromContext(context);
    const canonicalExamKey = canonicalizeAffiliateExamKey(
      examKey,
      catalog.examKeyAliases,
    );
    const allExcluded = new Set([
      ...config.excludedExamKeys,
      ...catalog.excludedExamKeys.map((k) => normalizeToken(k)),
    ]);
    if (
      (examKey && allExcluded.has(examKey)) ||
      (canonicalExamKey && allExcluded.has(canonicalExamKey))
    ) {
      return null;
    }

    const paperSlug = normalizeToken(context.paperSlug);

    if (examKey) {
      const examOffers = catalog.offers.filter((offer) =>
        offerMatchesExamKey(offer, examKey, canonicalExamKey),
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
          if (context.requireExactStage) {
            if (!matchesAffiliateTier(offer.tier, context.stageOrPaper))
              return false;
          } else if (!matchesTokenInContext(offer.tier, context)) {
            return false;
          }
          if (!matchesTokenInContext(offer.discipline, context)) return false;
          if (!matchesTokenInContext(offer.subject, context)) return false;
          return resolveCuratedOfferUrl(offer, config) !== null;
        })
        .sort((a, b) => {
          return (
            Number(Boolean(normalizeToken(b.paperSlug))) -
              Number(Boolean(normalizeToken(a.paperSlug))) ||
            providerPriority(b.provider) - providerPriority(a.provider) ||
            curatedSpecificity(b) - curatedSpecificity(a) ||
            Number(Boolean(b.isFree)) - Number(Boolean(a.isFree))
          );
        });

      let winner = matchedCurated[0];
      if (winner && rotationKey) {
        const specificity = curatedSpecificity(winner);
        const winnerFree = Boolean(winner.isFree);
        const winnerPriority = providerPriority(winner.provider);
        const equivalent = matchedCurated.filter(
          (offer) =>
            curatedSpecificity(offer) === specificity &&
            Boolean(offer.isFree) === winnerFree &&
            providerPriority(offer.provider) === winnerPriority,
        );
        const seed = createHash('sha256')
          .update(rotationKey)
          .digest()
          .readUInt32BE();
        winner = equivalent[seed % equivalent.length];
      }
      if (winner) {
        const buildOfferLink = (
          offer: StoredAffiliateOffer,
        ): AffiliateOfferLink | null => {
          const offerUrl = resolveCuratedOfferUrl(offer, config);
          if (!offerUrl) return null;
          const invite = catalog.providerReferralInvites?.[offer.provider];
          return {
            id: offer.id,
            provider: AFFILIATE_PROVIDERS[offer.provider].displayName,
            providerKey: offer.provider,
            resourceType: offer.resourceType,
            isFree: offer.isFree,
            title: offer.offerTitle.trim(),
            url: invite ? invite.url : offerUrl,
            isSearchFallback: false,
            ...(offer.ctaLabel ? { ctaLabel: offer.ctaLabel.trim() } : {}),
            ...(invite ? { referralCode: invite.code } : {}),
          };
        };

        const primary = buildOfferLink(winner);
        if (primary) {
          const seenProviders = new Set<AffiliateProviderKey>([
            winner.provider,
          ]);
          const seenUrls = new Set([primary.url]);
          const secondaryOffers: AffiliateOfferLink[] = [];
          for (const candidate of matchedCurated) {
            if (
              candidate.provider !== 'amazon' &&
              seenProviders.has(candidate.provider)
            ) {
              continue;
            }
            const link = buildOfferLink(candidate);
            if (!link || seenUrls.has(link.url)) continue;
            seenUrls.add(link.url);
            seenProviders.add(candidate.provider);
            secondaryOffers.push(link);
          }
          const isCuratedPracticeOrCourse =
            winner.provider !== 'amazon' &&
            (winner.resourceType === 'MOCK_TEST' ||
              winner.resourceType === 'TEST_SERIES' ||
              winner.resourceType === 'COURSE');
          const wantsMixed =
            winner.mode === 'MIXED' ||
            (isCuratedPracticeOrCourse && winner.mode !== 'CURATED');
          const contextualSearch =
            wantsMixed && !context.requireExactStage
              ? buildAutoAmazonOffer(context, config, canonicalExamKey, true)
              : null;
          return {
            mode: contextualSearch ? 'MIXED' : 'CURATED',
            primary,
            ...(secondaryOffers.length > 0 ? { secondaryOffers } : {}),
            contextualSearch,
          };
        }
      }
    }

    if (context.requireExactStage) return null;

    const autoOffer = buildAutoAmazonOffer(
      context,
      config,
      canonicalExamKey,
      false,
    );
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
