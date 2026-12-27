#!/usr/bin/env node
/**
 * Reusable one-shot importer for researched job JSON files.
 *
 * Usage:
 *   node --import tsx --no-network-family-autoselection --env-file=.env scripts/import-researched-jobs.mjs <path-to-jobs.json|-> [--dry-run] [--allow-empty]
 *   node --import tsx --no-network-family-autoselection --env-file=.env scripts/import-researched-jobs.mjs <path-to-jobs.json|-> --http [base-url] [--batch-size 100] [--allow-empty]
 *
 * `--import tsx` lets this script load the shared sync outbox/queue, so slave-db is
 * updated automatically (needs SYNC_REDIS_URL or JOBS_REDIS_URL in .env).
 * `--http` pushes bounded batches over authenticated HTTP (`POST /api/admin/import-jobs`)
 * using `INGEST_TOKEN` without SSH or direct DB credentials.
 *
 * Accepts either:
 *   - A JSON array of { source, posts, enrichment, researchDetails }
 *   - Concatenated top-level JSON arrays/objects (or `-` for stdin)
 *   - A JSON object with currentlyOpenVerifiedRecruitments / applicationsNotYetOpen arrays
 *
 * AI & Operator Job-Import Checklist (Google Search Console + Hodivo UI):
 *   Every imported post should carry verified values for:
 *     - officialPostedDate / reviewedDetails.official_posted_date (YYYY-MM-DD)
 *     - reviewedDetails.locations (verified city/state or "All India")
 *     - reviewedDetails.employment_type (e.g. "Permanent", "Contract", "Apprenticeship")
 *     - reviewedDetails.pay (minimum_amount, maximum_amount, currency, period)
 *     - applicationLastDate, educationRequired, and official links (never third-party aggregators)
 *   If any of these fields are missing or null in pasted JSON, the AI preparing
 *   or importing the batch MUST look them up from the official notice/website
 *   on the internet before importing—never guess or invent defaults.
 */

import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(path.resolve(process.cwd(), 'package.json'));
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require(
  path.resolve(process.cwd(), 'generated/prisma'),
);
const { publishPendingSourceOutbox, recordSourceSyncOutbox } =
  await import('../src/lib/sync-outbox.js');
const { buildJobSlug } = await import('../src/lib/job-slug.js');
const { normalizeOptionalExamKey, mergeReviewedDetails } =
  await import('../src/lib/researched-jobs-validation.js');
const { resolvePostVacancyFields, prepareMergedPostVacancies } =
  await import('../src/lib/vacancy-normalization.js');

const cliArgs = process.argv.slice(2);
const dryRun = cliArgs.includes('--dry-run');
const allowEmpty = cliArgs.includes('--allow-empty');
// For unattended runs: nobody is there to correct a label, and the server refuses the whole job for one.
const dropBadCategories = cliArgs.includes('--drop-bad-categories');
const httpFlagIndex = cliArgs.indexOf('--http');
const batchSizeFlagIndex = cliArgs.indexOf('--batch-size');
const httpFlagEnabled = httpFlagIndex !== -1;
const httpBaseUrlArg =
  httpFlagEnabled &&
  cliArgs[httpFlagIndex + 1] &&
  !cliArgs[httpFlagIndex + 1].startsWith('--')
    ? cliArgs[httpFlagIndex + 1]
    : null;
const batchSizeArg =
  batchSizeFlagIndex !== -1 ? Number(cliArgs[batchSizeFlagIndex + 1]) : 100;
const httpBatchSize =
  Number.isInteger(batchSizeArg) && batchSizeArg >= 1 && batchSizeArg <= 500
    ? batchSizeArg
    : 100;

const skipIndices = new Set();
if (httpBaseUrlArg) skipIndices.add(httpFlagIndex + 1);
if (batchSizeFlagIndex !== -1) skipIndices.add(batchSizeFlagIndex + 1);
const positionalArgs = cliArgs.filter(
  (arg, idx) => !arg.startsWith('--') && !skipIndices.has(idx),
);
const inputPath = positionalArgs[0];

if (!inputPath) {
  console.error(
    'Usage: node --import tsx --no-network-family-autoselection [--env-file=.env] scripts/import-researched-jobs.mjs <jobs.json|-> [--dry-run] [--allow-empty] [--http [base-url]] [--batch-size 100]',
  );
  process.exit(1);
}

/**
 * Parses one or more concatenated top-level JSON values (e.g. pasted `[...] [...]`
 * multi-batch outputs) into a flat list of job bundles.
 */
function parseSequentialJsonValues(text) {
  const values = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    while (i < n && /\s/.test(text[i])) i++;
    if (i >= n) break;

    const opener = text[i];
    if (opener !== '[' && opener !== '{') {
      throw new SyntaxError(
        `Unexpected token '${opener}' at offset ${i}; expected '[' or '{'.`,
      );
    }

    const start = i;
    const stack = [opener];
    let inString = false;
    let escaped = false;
    i++;

    while (i < n && stack.length > 0) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else if (ch === '"') {
        inString = true;
      } else if (ch === '{' || ch === '[') {
        stack.push(ch);
      } else if (ch === '}' || ch === ']') {
        const expected = ch === '}' ? '{' : '[';
        if (stack[stack.length - 1] !== expected) {
          throw new SyntaxError(`Mismatched '${ch}' at offset ${i}.`);
        }
        stack.pop();
      }
      i++;
    }

    if (stack.length > 0) {
      throw new SyntaxError(
        `Unterminated JSON value starting at offset ${start}.`,
      );
    }

    values.push(JSON.parse(text.slice(start, i)));
  }

  return values;
}

function collectBundles(parsedValues) {
  const result = [];
  for (const raw of parsedValues) {
    if (Array.isArray(raw)) {
      result.push(...raw);
    } else if (raw && typeof raw === 'object') {
      if (
        Array.isArray(raw.currentlyOpenVerifiedRecruitments) ||
        Array.isArray(raw.applicationsNotYetOpen)
      ) {
        if (Array.isArray(raw.currentlyOpenVerifiedRecruitments)) {
          result.push(...raw.currentlyOpenVerifiedRecruitments);
        }
        if (Array.isArray(raw.applicationsNotYetOpen)) {
          result.push(...raw.applicationsNotYetOpen);
        }
      } else if (Array.isArray(raw.bundles)) {
        result.push(...raw.bundles);
      } else if (raw.source || Array.isArray(raw.posts)) {
        result.push(raw);
      }
    }
  }
  return result;
}

const rawText =
  inputPath === '-'
    ? fs.readFileSync(0, 'utf8')
    : fs.readFileSync(path.resolve(inputPath), 'utf8');
const bundles = collectBundles(parseSequentialJsonValues(rawText));

let prisma;

// Policy: Official links only — never store third-party/competitor job portals.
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
];

function isBlockedAggregatorUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    return BLOCKED_AGGREGATOR_HOSTS.some((blocked) => host.includes(blocked));
  } catch {
    const lower = url.toLowerCase();
    return BLOCKED_AGGREGATOR_HOSTS.some((blocked) => lower.includes(blocked));
  }
}

function sanitizeOfficialUrl(url, label = 'url') {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (isBlockedAggregatorUrl(trimmed)) {
    console.warn(`[policy] Blocked third-party ${label}: ${trimmed}`);
    return null;
  }
  return trimmed;
}

function sanitizeSourceName(name) {
  if (typeof name !== 'string') return name;
  const cleaned = name
    .replace(
      /^(sarkariresult|freejobalert|rojgarresult|jagranjosh|adda247|testbook)\s*:\s*/i,
      '',
    )
    .trim();
  if (cleaned !== name.trim()) {
    console.warn(
      `[policy] Stripped third-party prefix from source.name: "${name}" -> "${cleaned}"`,
    );
  }
  return cleaned;
}

function toHttpsYoutube(url) {
  if (typeof url !== 'string') return url;
  return url.trim().replace(/^http:\/\//i, 'https://');
}

function isEmbeddableYoutubeUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be')
      return /^[A-Za-z0-9_-]{11}$/.test(u.pathname.slice(1));
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host))
      return false;
    if (u.pathname === '/watch')
      return /^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v') ?? '');
    if (u.pathname === '/playlist')
      return /^[A-Za-z0-9_-]{10,100}$/.test(u.searchParams.get('list') ?? '');
    return false;
  } catch {
    return false;
  }
}

function normalizeYoutubeList(list = []) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const url = toHttpsYoutube(item.url);
    if (!url || !isEmbeddableYoutubeUrl(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({ ...item, url });
  }
  return out;
}

function normalizeOfficialSyllabus(syl) {
  if (!syl) return null;
  if (Array.isArray(syl)) return syl;
  if (typeof syl === 'object') {
    const stage = Array.isArray(syl.examPattern)
      ? syl.examPattern
          .map((p) => (typeof p === 'string' ? p : p?.stage || null))
          .filter(Boolean)
          .join(' → ')
      : null;
    const subjects = Array.isArray(syl.subjects) ? syl.subjects : [];
    return subjects.map((item) => {
      if (item && typeof item === 'object') {
        return {
          stage: item.stage ?? stage,
          subject: String(item.subject ?? ''),
          marks: item.marks != null ? String(item.marks) : null,
          topics: Array.isArray(item.topics) ? item.topics : null,
        };
      }
      return {
        stage,
        subject: String(item),
        marks: null,
        topics: null,
      };
    });
  }
  return null;
}

function normalizeHistoricalCutoffs(list = []) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    if (!item || typeof item !== 'object') return item;
    if (item.cutoffs && typeof item.cutoffs === 'object') return item;
    if (item.cutoffsByCategory && typeof item.cutoffsByCategory === 'object') {
      const yearMatch =
        typeof item.examYear === 'string'
          ? item.examYear.match(/\b(20\d{2})\b/)
          : null;
      const examYear =
        typeof item.examYear === 'number'
          ? item.examYear
          : yearMatch
            ? Number(yearMatch[1])
            : null;
      const stageParts = [item.stage, item.zoneOrRegion].filter(Boolean);
      return {
        examYear,
        post: item.post ?? null,
        stage: stageParts.length ? stageParts.join(' — ') : null,
        isOfficial: Boolean(item.officialSourceNote),
        cutoffs: item.cutoffsByCategory,
        sourceUrl: item.sourceUrl ?? null,
        notes: item.officialSourceNote ?? item.notes ?? null,
      };
    }
    const cat = item.category || 'UR';
    const score =
      item.marks !== undefined && item.marks !== null
        ? item.outOf
          ? `${item.marks} / ${item.outOf}`
          : String(item.marks)
        : null;
    const examYear = typeof item.year === 'number' ? item.year : null;
    const notesParts = [
      typeof item.year === 'string' ? item.year : null,
      item.source || null,
    ].filter(Boolean);
    return {
      examYear,
      post: item.post ?? null,
      stage: item.stage ?? null,
      isOfficial: false,
      cutoffs: score ? { [cat]: score } : null,
      notes: notesParts.length ? notesParts.join(' — ') : null,
    };
  });
}

function dateOrNull(val) {
  if (!val || typeof val !== 'string') return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function buildReviewedDetails(bundle, post, postIndex) {
  const src = bundle.source || {};
  const enr = bundle.enrichment || {};
  const rd = bundle.researchDetails || {};
  const existingRd =
    post.reviewedDetails && typeof post.reviewedDetails === 'object'
      ? post.reviewedDetails
      : {};
  const postRes = Array.isArray(enr.postResources)
    ? enr.postResources.find((r) => r.postIndex === postIndex) ||
      enr.postResources[0] ||
      {}
    : {};

  const rawSyllabus =
    (Array.isArray(existingRd.official_syllabus) &&
    existingRd.official_syllabus.length > 0
      ? existingRd.official_syllabus
      : null) ||
    postRes.officialSyllabus ||
    enr.officialSyllabus ||
    null;
  const officialSyllabus = normalizeOfficialSyllabus(rawSyllabus);
  const youtubeResources = normalizeYoutubeList([
    ...(Array.isArray(existingRd.youtube_resources)
      ? existingRd.youtube_resources
      : []),
    ...(Array.isArray(postRes.youtubeResources)
      ? postRes.youtubeResources
      : []),
    ...(Array.isArray(enr.youtubeResources) ? enr.youtubeResources : []),
  ]);
  const rawCutoffs = [
    ...(Array.isArray(existingRd.historical_cutoffs)
      ? existingRd.historical_cutoffs
      : []),
    ...(Array.isArray(postRes.historicalCutoffs)
      ? postRes.historicalCutoffs
      : []),
    ...(Array.isArray(enr.historicalCutoffs) ? enr.historicalCutoffs : []),
  ];
  const historicalCutoffs = normalizeHistoricalCutoffs(rawCutoffs);
  const selectionProcess =
    existingRd.selection_process ||
    rd.selectionProcess ||
    (Array.isArray(rawSyllabus?.examPattern)
      ? rawSyllabus.examPattern
          .map((p) => (typeof p === 'string' ? p : p?.stage))
          .filter(Boolean)
      : null);

  const totalPostsInBundle = Array.isArray(bundle.posts)
    ? bundle.posts.length
    : 1;
  const resolvedVacancies = resolvePostVacancyFields({
    postVacancies: post.vacancies,
    reviewedDetails: existingRd,
    researchDetails: rd,
    postIndex,
    totalPostsInBundle,
  });

  return {
    ...existingRd,
    post_name: post.postName,
    recruiting_body:
      existingRd.recruiting_body ?? post.organization ?? src.name,
    post_group: existingRd.post_group ?? post.postGroup ?? null,
    pay_level: existingRd.pay_level ?? post.payLevel ?? null,
    pay: existingRd.pay ?? rd.pay ?? null,
    min_age: existingRd.min_age ?? post.minAge ?? null,
    max_age: existingRd.max_age ?? post.maxAge ?? null,
    vacancies: resolvedVacancies.vacancies,
    category_wise_vacancies: resolvedVacancies.categoryWiseVacancies,
    application_last_date:
      existingRd.application_last_date ??
      post.applicationLastDate ??
      rd.applicationLastDate ??
      null,
    official_posted_date:
      existingRd.official_posted_date ??
      post.officialPostedDate ??
      rd.officialPostedDate ??
      rd.officialPublicationDate ??
      src.officialJobPublicationDate ??
      src.officialPublicationDate ??
      null,
    application_start_date:
      existingRd.application_start_date ?? rd.applicationStartDate ?? null,
    age_as_on_date: existingRd.age_as_on_date ?? post.ageAsOnDate ?? null,
    education_required:
      existingRd.education_required ?? post.educationRequired ?? null,
    min_education_level:
      existingRd.min_education_level ?? post.minEducationLevel ?? null,
    min_marks_percent:
      existingRd.min_marks_percent ?? post.minMarksPercent ?? null,
    category_relaxation_applies:
      existingRd.category_relaxation_applies ??
      post.categoryRelaxationApplies ??
      null,
    category_relaxation_rules:
      existingRd.category_relaxation_rules ??
      post.categoryRelaxationRules ??
      null,
    advertisement_number:
      existingRd.advertisement_number ?? rd.advertisementNumber ?? null,
    fresher_eligibility_status:
      existingRd.fresher_eligibility_status ??
      rd.fresherEligibilityStatus ??
      null,
    locations: existingRd.locations ?? rd.locations ?? null,
    domicile_requirement:
      existingRd.domicile_requirement ?? rd.domicileRequirement ?? null,
    employment_type: existingRd.employment_type ?? rd.employmentType ?? null,
    fee_rules: existingRd.fee_rules ?? rd.feeRules ?? null,
    payment_methods: existingRd.payment_methods ?? rd.paymentMethods ?? null,
    selection_process: selectionProcess,
    merit_rule: existingRd.merit_rule ?? rd.meritRule ?? null,
    exam_pattern: existingRd.exam_pattern ?? rd.examPattern ?? null,
    documents_required:
      existingRd.documents_required ?? rd.documentsRequired ?? null,
    application_steps:
      existingRd.application_steps ?? rd.applicationSteps ?? null,
    application_instructions:
      existingRd.application_instructions ?? rd.applicationInstructions ?? null,
    vacancy_breakdown: resolvedVacancies.vacancyBreakdown,
    reader_summary: existingRd.reader_summary ?? enr.readerSummary ?? null,
    official_syllabus: officialSyllabus,
    youtube_resources: youtubeResources,
    historical_cutoffs: historicalCutoffs,
    audience_classification:
      existingRd.audience_classification ??
      (Array.isArray(rd.audienceClassification)
        ? rd.audienceClassification.find((a) => a.postIndex === postIndex) ||
          rd.audienceClassification[0] ||
          null
        : null),
    official_site_url:
      sanitizeOfficialUrl(
        existingRd.official_site_url ?? src.officialSiteUrl,
        'official_site_url',
      ) ?? null,
    apply_url:
      sanitizeOfficialUrl(existingRd.apply_url ?? src.applyUrl, 'apply_url') ??
      null,
  };
}

function isStubPost(post) {
  const edu =
    typeof post?.educationRequired === 'string'
      ? post.educationRequired.trim()
      : '';
  return (
    post?.vacancies == null &&
    post?.applicationLastDate == null &&
    !edu &&
    post?.minAge == null &&
    post?.maxAge == null
  );
}

function normalizedHost(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl.trim()).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function normalizePostTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function warnPotentialDuplicates(
  source,
  sourceUrls,
  postName,
  advertisementNumber,
) {
  const hosts = [...new Set(sourceUrls.map(normalizedHost).filter(Boolean))];
  const adNo =
    typeof advertisementNumber === 'string' && advertisementNumber.trim()
      ? advertisementNumber.trim().toLowerCase()
      : null;
  if (!source?.id && hosts.length === 0) return;

  const hostFilters = hosts.flatMap((host) => [
    { url: { contains: host, mode: 'insensitive' } },
    { officialSiteUrl: { contains: host, mode: 'insensitive' } },
  ]);
  const candidates = await prisma.post.findMany({
    where: {
      source: {
        OR: [...(source?.id ? [{ id: source.id }] : []), ...hostFilters],
      },
    },
    select: {
      id: true,
      postName: true,
      reviewedDetails: true,
      source: { select: { id: true, name: true, url: true } },
    },
  });

  const normalizedIncoming = normalizePostTitle(postName);
  for (const cand of candidates) {
    if (
      source?.id &&
      cand.source.id === source.id &&
      cand.postName === postName
    ) {
      continue;
    }
    const candAdNo =
      typeof cand.reviewedDetails?.advertisement_number === 'string'
        ? cand.reviewedDetails.advertisement_number.trim().toLowerCase()
        : null;
    const sameAd = adNo && candAdNo && adNo === candAdNo;
    const candTitle = normalizePostTitle(cand.postName);
    const similarTitle =
      normalizedIncoming &&
      candTitle &&
      (candTitle === normalizedIncoming ||
        (normalizedIncoming.length >= 12 &&
          candTitle.length >= 12 &&
          (candTitle.includes(normalizedIncoming) ||
            normalizedIncoming.includes(candTitle))));
    if (sameAd || similarTitle) {
      console.warn(
        `  [WARN duplicate-candidate] "${postName}" matches existing post ${cand.id} ("${cand.postName}"${sameAd ? `, ad=${cand.reviewedDetails.advertisement_number}` : ''}, source=${cand.source.url})`,
      );
    }
  }
}

async function withoutBadCategories() {
  const { normalizeCategoryWiseVacancies } =
    await import('../src/lib/vacancy-normalization.ts');
  for (const post of bundles.flatMap((bundle) => bundle?.posts ?? [])) {
    const details = post?.reviewedDetails;
    if (!details?.category_wise_vacancies) continue;
    try {
      normalizeCategoryWiseVacancies(details.category_wise_vacancies);
    } catch (error) {
      delete details.category_wise_vacancies;
      console.warn(
        `  [WARN category-breakdown-dropped] "${post.postName}": ${error.message}`,
      );
    }
  }
}

async function runHttpImport() {
  const baseUrl = (
    httpBaseUrlArg ||
    process.env.APTUS_API_URL ||
    process.env.BASE_URL ||
    'http://127.0.0.1:8080'
  ).replace(/\/+$/, '');
  const token = process.env.INGEST_TOKEN?.trim();
  if (!token) {
    throw new Error('INGEST_TOKEN is required for --http import mode.');
  }

  let totalSucceeded = 0;
  let totalFailed = 0;
  let chunkIndex = 0;
  let currentBundles = [];
  let currentItemCount = 0;

  const flushChunk = async () => {
    if (currentBundles.length === 0) return;
    const payload = { bundles: currentBundles, allowEmpty };
    const bodyText = JSON.stringify(payload);
    const keyDigest = createHash('sha256')
      .update(bodyText)
      .digest('hex')
      .slice(0, 24);
    const idempotencyKey = `cli-${chunkIndex}-${keyDigest}`;
    chunkIndex += 1;

    if (dryRun) {
      console.log(
        `[DRY-RUN] WOULD POST ${currentItemCount} items (${currentBundles.length} bundles) to ${baseUrl}/api/admin/import-jobs [key=${idempotencyKey}]`,
      );
      currentBundles = [];
      currentItemCount = 0;
      return;
    }

    const res = await fetch(`${baseUrl}/api/admin/import-jobs`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'idempotency-key': idempotencyKey,
      },
      body: bodyText,
    });
    const result = await res.json();
    if (!res.ok) {
      throw new Error(
        `HTTP ${res.status} on batch ${chunkIndex}: ${result.error || 'Import failed'}`,
      );
    }
    totalSucceeded += result.succeeded ?? 0;
    totalFailed += result.failed ?? 0;
    console.log(
      `Batch ${chunkIndex}: succeeded=${result.succeeded} failed=${result.failed} replayed=${result.replayed}`,
    );
    for (const item of result.items ?? []) {
      if (item.status === 'FAILED') {
        console.warn(
          `  [FAILED item=${item.itemIndex}] ${item.errorCode}: ${item.error}`,
        );
      }
    }
    currentBundles = [];
    currentItemCount = 0;
  };

  for (const bundle of bundles) {
    const postCount = Math.max(
      1,
      Array.isArray(bundle?.posts) ? bundle.posts.length : 1,
    );
    if (
      currentBundles.length > 0 &&
      currentItemCount + postCount > httpBatchSize
    ) {
      await flushChunk();
    }
    currentBundles.push(bundle);
    currentItemCount += postCount;
  }
  await flushChunk();

  console.log(
    `HTTP import complete: succeeded=${totalSucceeded}, failed=${totalFailed}`,
  );
  if (totalFailed > 0) process.exitCode = 1;
}

async function main() {
  if (httpFlagEnabled) {
    if (dropBadCategories) await withoutBadCategories();
    await runHttpImport();
    return;
  }

  const dbUrl = new URL(process.env.DATABASE_URL);
  const schema = dbUrl.searchParams.get('schema') || undefined;
  prisma = new PrismaClient({
    adapter: new PrismaPg(
      { connectionString: process.env.DATABASE_URL },
      schema ? { schema } : undefined,
    ),
  });

  console.log(
    `[policy] Official-only mode active${dryRun ? ' (DRY RUN)' : ''}: third-party/competitor links and prefixes are stripped automatically.`,
  );
  const touchedIds = [];

  for (const bundle of bundles) {
    const src = bundle.source || {};
    const sourceName = sanitizeSourceName(src.name);
    const officialSiteUrl = sanitizeOfficialUrl(
      src.officialSiteUrl,
      'source.officialSiteUrl',
    );
    const applyUrl = sanitizeOfficialUrl(src.applyUrl, 'source.applyUrl');
    const notificationPdfUrl = sanitizeOfficialUrl(
      src.notificationPdfUrl,
      'source.notificationPdfUrl',
    );
    const sourceUrl =
      sanitizeOfficialUrl(src.url, 'source.url') ||
      officialSiteUrl ||
      applyUrl ||
      notificationPdfUrl;
    if (!sourceName || !sourceUrl) {
      console.warn(
        'SKIP bundle missing source.name or official url:',
        sourceName,
      );
      continue;
    }

    let source = await prisma.source.findFirst({
      where: { OR: [{ name: sourceName }, { url: sourceUrl }] },
    });

    if (!source) {
      if (dryRun) {
        console.log(
          `[DRY-RUN] WOULD CREATE SOURCE: ${sourceName} (${sourceUrl})`,
        );
      } else {
        source = await prisma.source.create({
          data: {
            name: sourceName,
            url: sourceUrl,
            notificationPdfUrl,
            officialSiteUrl,
            applyUrl,
          },
        });
        console.log(`CREATED SOURCE: ${source.id} (${source.name})`);
      }
    } else {
      const srcPatch = {};
      if (isBlockedAggregatorUrl(source.url) && sourceUrl) {
        srcPatch.url = sourceUrl;
      }
      if (notificationPdfUrl && !source.notificationPdfUrl) {
        srcPatch.notificationPdfUrl = notificationPdfUrl;
      }
      if (officialSiteUrl && !source.officialSiteUrl) {
        srcPatch.officialSiteUrl = officialSiteUrl;
      }
      if (applyUrl && !source.applyUrl) {
        srcPatch.applyUrl = applyUrl;
      }
      if (Object.keys(srcPatch).length > 0 && !dryRun) {
        await prisma.source.update({
          where: { id: source.id },
          data: srcPatch,
        });
      }
      console.log(
        `${dryRun ? '[DRY-RUN] WOULD REUSE' : 'REUSED'} SOURCE:  ${source.id} (${source.name})`,
      );
    }

    const posts = Array.isArray(bundle.posts) ? bundle.posts : [];
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      if (!allowEmpty && isStubPost(p)) {
        console.warn(
          `  [SKIP empty-stub] "${p?.postName || '(unnamed)'}" has all null vacancies/deadline/education/age (pass --allow-empty to force).`,
        );
        continue;
      }
      const details = buildReviewedDetails(bundle, p, i);
      const missingGscFields = [];
      if (!details.official_posted_date) {
        missingGscFields.push('officialPostedDate');
      }
      if (!Array.isArray(details.locations) || details.locations.length === 0) {
        missingGscFields.push('locations');
      }
      if (!details.employment_type) {
        missingGscFields.push('employment_type');
      }
      if (!details.pay) {
        missingGscFields.push('pay');
      }
      if (!details.application_last_date) {
        missingGscFields.push('applicationLastDate');
      }
      if (missingGscFields.length > 0) {
        console.warn(
          `  [gsc/completeness] "${p.postName}" missing ${missingGscFields.join(', ')} — verify from official sources online if available.`,
        );
      }

      const rawExamKey =
        p.examKey !== undefined ? p.examKey : bundle.researchDetails?.examKey;
      const examKey = normalizeOptionalExamKey(rawExamKey);

      const existing = source?.id
        ? await prisma.post.findFirst({
            where: { sourceId: source.id, postName: p.postName },
          })
        : null;

      if (existing) {
        const mergedRd = mergeReviewedDetails(
          existing.reviewedDetails,
          details,
        );
        const reconciledVacancies = prepareMergedPostVacancies({
          existingVacancies: existing.vacancies,
          existingReviewedDetails: existing.reviewedDetails,
          incomingVacancies: details.vacancies,
          incomingReviewedDetails: details,
          mergedReviewedDetails: mergedRd,
          allowVacancyOverwrite: false,
        });
        const postPatch = {
          reviewedDetails: reconciledVacancies.reviewedDetails,
          reviewedAt: new Date(),
        };
        if (examKey !== null) postPatch.examKey = examKey;
        if (!existing.organization && p.organization)
          postPatch.organization = p.organization;
        if (!existing.postGroup && p.postGroup)
          postPatch.postGroup = p.postGroup;
        if (reconciledVacancies.vacancies !== null)
          postPatch.vacancies = reconciledVacancies.vacancies;
        if (!existing.payLevel && p.payLevel) postPatch.payLevel = p.payLevel;
        if (existing.minAge == null && p.minAge != null)
          postPatch.minAge = p.minAge;
        if (existing.maxAge == null && p.maxAge != null)
          postPatch.maxAge = p.maxAge;
        if (!existing.applicationLastDate && p.applicationLastDate)
          postPatch.applicationLastDate = dateOrNull(p.applicationLastDate);
        const officialPostedDate = dateOrNull(
          p.officialPostedDate ??
            bundle.researchDetails?.officialPostedDate ??
            bundle.researchDetails?.officialPublicationDate ??
            src.officialJobPublicationDate ??
            src.officialPublicationDate,
        );
        if (!existing.officialPostedDate && officialPostedDate)
          postPatch.officialPostedDate = officialPostedDate;
        if (!existing.ageAsOnDate && p.ageAsOnDate)
          postPatch.ageAsOnDate = dateOrNull(p.ageAsOnDate);
        if (!existing.educationRequired && p.educationRequired)
          postPatch.educationRequired = p.educationRequired;
        if (!existing.minEducationLevel && p.minEducationLevel)
          postPatch.minEducationLevel = p.minEducationLevel;
        if (existing.minMarksPercent == null && p.minMarksPercent != null)
          postPatch.minMarksPercent = p.minMarksPercent;
        if (
          existing.categoryRelaxationApplies == null &&
          typeof p.categoryRelaxationApplies === 'boolean'
        ) {
          postPatch.categoryRelaxationApplies = p.categoryRelaxationApplies;
        }
        if (!existing.categoryRelaxationRules && p.categoryRelaxationRules) {
          postPatch.categoryRelaxationRules = p.categoryRelaxationRules;
        }
        if (!existing.publishedAt) {
          postPatch.publishedAt = new Date();
        }
        if (!existing.slug) {
          postPatch.slug = buildJobSlug({
            id: existing.id,
            postName: existing.postName,
            officialPostedDate:
              postPatch.officialPostedDate ?? existing.officialPostedDate,
            applicationLastDate:
              postPatch.applicationLastDate ?? existing.applicationLastDate,
            publishedAt: postPatch.publishedAt ?? existing.publishedAt,
          });
        }
        if (dryRun) {
          console.log(
            `  [DRY-RUN] WOULD UPDATE POST: ${existing.id} (${existing.postName})`,
          );
        } else {
          await prisma.$transaction(async (tx) => {
            await tx.post.update({
              where: { id: existing.id },
              data: postPatch,
            });
            await recordSourceSyncOutbox(tx, source.id);
          });
          console.log(`  UPDATED POST: ${existing.id} (${existing.postName})`);
          touchedIds.push(existing.id);
        }
      } else {
        await warnPotentialDuplicates(
          source,
          [sourceUrl, officialSiteUrl, applyUrl],
          p.postName,
          details.advertisement_number,
        );
        if (dryRun) {
          console.log(`  [DRY-RUN] WOULD CREATE POST: (${p.postName})`);
        } else {
          const publishedAt = new Date();
          const created = await prisma.$transaction(async (tx) => {
            const row = await tx.post.create({
              data: {
                sourceId: source.id,
                postName: p.postName,
                examKey,
                organization: p.organization ?? null,
                postGroup: p.postGroup ?? null,
                payLevel: p.payLevel ?? null,
                minAge: p.minAge ?? null,
                maxAge: p.maxAge ?? null,
                vacancies: details.vacancies ?? null,
                applicationLastDate: dateOrNull(p.applicationLastDate),
                officialPostedDate: dateOrNull(
                  p.officialPostedDate ??
                    bundle.researchDetails?.officialPostedDate ??
                    bundle.researchDetails?.officialPublicationDate ??
                    src.officialJobPublicationDate ??
                    src.officialPublicationDate,
                ),
                ageAsOnDate: dateOrNull(p.ageAsOnDate),
                educationRequired: p.educationRequired ?? null,
                minEducationLevel: p.minEducationLevel ?? null,
                minMarksPercent: p.minMarksPercent ?? null,
                categoryRelaxationApplies:
                  typeof p.categoryRelaxationApplies === 'boolean'
                    ? p.categoryRelaxationApplies
                    : null,
                categoryRelaxationRules: p.categoryRelaxationRules ?? null,
                eligibilityRules: p.eligibilityRules ?? null,
                reviewedDetails: details,
                reviewedAt: publishedAt,
                publishedAt,
                reviewNote:
                  p.reviewNote || 'Imported via import-researched-jobs.mjs',
              },
            });
            const slug = buildJobSlug(row);
            await tx.post.update({
              where: { id: row.id },
              data: { slug },
            });
            await recordSourceSyncOutbox(tx, source.id);
            return { ...row, slug };
          });
          console.log(
            `  CREATED POST: ${created.id} (${created.postName}) [${created.slug}]`,
          );
          touchedIds.push(created.id);
        }
      }
    }
  }

  if (dryRun) {
    console.log('[DRY-RUN] Skipped Neon writes and slave-db sync queueing.');
    await prisma.$disconnect();
    return;
  }

  const outboxResult = await publishPendingSourceOutbox({ database: prisma });
  console.log(
    outboxResult.synced
      ? `Queued slave-db sync (${outboxResult.distinctSources} sources, ${outboxResult.markedSent} outbox rows sent).`
      : `slave-db sync pending (${outboxResult.remainingPending} outbox rows pending; retry via POST /api/admin/sync/retry).`,
  );

  console.log('\n--- AUDIT ---');
  const rows = await prisma.post.findMany({
    where: { id: { in: touchedIds } },
    include: { source: true },
  });
  for (const r of rows) {
    const d = r.reviewedDetails || {};
    console.log(
      [
        r.id,
        r.postName.slice(0, 42),
        `site=${r.source.officialSiteUrl ? 'Y' : 'N'}`,
        `apply=${r.source.applyUrl ? 'Y' : 'N'}`,
        `pdf=${r.source.notificationPdfUrl ? 'Y' : 'N'}`,
        `syl=${d.official_syllabus ? 'Y' : 'N'}`,
        `yt=${Array.isArray(d.youtube_resources) ? d.youtube_resources.length : 0}`,
        `cut=${Array.isArray(d.historical_cutoffs) ? d.historical_cutoffs.length : 0}`,
        `sel=${Array.isArray(d.selection_process) ? d.selection_process.length : 0}`,
      ].join(' | '),
    );
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
