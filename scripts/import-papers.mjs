#!/usr/bin/env node
/**
 * Offline previous year papers & answer keys importer.
 *
 * Usage:
 *   node --import tsx --no-network-family-autoselection [--env-file=.env] scripts/import-papers.mjs <papers.json|-> [--dry-run] [--http [base-url]] [--batch-size 100] [--color]
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const { slugifySegment } = await import('../src/lib/job-slug.js');
const { compressPdfBuffer } = await import('../src/lib/pdf-compression.js');
const {
  assertOfficialPdfUrl,
  buildPaperR2Key,
  buildR2PublicUrl,
  headR2Object,
  resolveR2Config,
  sha256Hex,
  uploadPdfToR2,
} = await import('../src/lib/r2-client.js');

const USAGE =
  'Usage: node --import tsx --no-network-family-autoselection [--env-file=.env] scripts/import-papers.mjs <papers.json|-> [--dry-run] [--http [base-url]] [--batch-size 100] [--color] [--precompressed]';

function parseCliArgs(argv) {
  let dryRun = false;
  let color = false;
  let precompressed = false;
  let httpEnabled = false;
  let httpBaseUrl = null;
  let batchSize = 100;
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--color') {
      color = true;
    } else if (arg === '--precompressed') {
      precompressed = true;
    } else if (arg === '--http') {
      httpEnabled = true;
      const next = argv[i + 1];
      if (
        next &&
        !next.startsWith('--') &&
        (positional.length > 0 || /^https?:\/\//i.test(next))
      ) {
        httpBaseUrl = next;
        i += 1;
      }
    } else if (arg.startsWith('--http=')) {
      httpEnabled = true;
      httpBaseUrl = arg.slice('--http='.length);
    } else if (arg === '--batch-size') {
      const raw = argv[i + 1];
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
        throw new Error(
          `Invalid --batch-size '${raw ?? ''}': must be an integer between 1 and 500.`,
        );
      }
      batchSize = parsed;
      i += 1;
    } else if (arg.startsWith('--batch-size=')) {
      const raw = arg.slice('--batch-size='.length);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
        throw new Error(
          `Invalid --batch-size '${raw}': must be an integer between 1 and 500.`,
        );
      }
      batchSize = parsed;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  return {
    inputPath: positional[0] ?? null,
    dryRun,
    color,
    precompressed,
    httpEnabled,
    httpBaseUrl,
    batchSize,
  };
}

function parseSequentialJsonValues(text) {
  const values = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    while (i < n && /\s/.test(text[i])) i += 1;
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
    i += 1;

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
      i += 1;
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

function collectPaperItems(parsedValues) {
  const items = [];
  for (const raw of parsedValues) {
    if (Array.isArray(raw)) {
      items.push(...raw);
    } else if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.papers)) {
        items.push(...raw.papers);
      } else if (Array.isArray(raw.items)) {
        items.push(...raw.items);
      } else {
        items.push(raw);
      }
    }
  }
  return items;
}

function readIngestToken() {
  const direct = process.env.INGEST_TOKEN?.trim();
  if (direct) return direct;
  const tokenFile = process.env.INGEST_TOKEN_FILE?.trim();
  if (tokenFile) {
    const fileToken = fs.readFileSync(path.resolve(tokenFile), 'utf8').trim();
    if (fileToken) return fileToken;
  }
  return null;
}

function resolveLocalPath(rawPath, inputBaseDir) {
  if (path.isAbsolute(rawPath)) return rawPath;
  return path.resolve(inputBaseDir, rawPath);
}

async function fetchOfficialPdfBuffer(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(
      `Failed to download official PDF (${res.status}) from ${url}`,
    );
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 5 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new Error(`Downloaded asset from ${url} is not a valid PDF.`);
  }
  return buf;
}

async function processAsset({
  item,
  kind,
  examKey,
  slug,
  inputBaseDir,
  cliColor,
  cliPrecompressed,
  dryRun,
  getR2Config,
}) {
  const isQuestionPaper = kind === 'question-paper';
  const localPathRaw = isQuestionPaper
    ? (item.questionPaperPath ?? item.questionPaperLocalPath)
    : (item.answerKeyPath ?? item.answerKeyLocalPath);
  const officialUrlRaw = isQuestionPaper
    ? item.questionPaperOfficialUrl
    : item.answerKeyOfficialUrl;
  const readerUrl = isQuestionPaper
    ? item.questionPaperReaderUrl
    : item.answerKeyReaderUrl;
  const existingR2Url = isQuestionPaper
    ? item.questionPaperR2Url
    : item.answerKeyR2Url;

  const validatedOfficialUrl =
    officialUrlRaw !== undefined && officialUrlRaw !== null
      ? assertOfficialPdfUrl(
          officialUrlRaw,
          isQuestionPaper ? 'questionPaperOfficialUrl' : 'answerKeyOfficialUrl',
        )
      : undefined;

  const hasLocalPath =
    typeof localPathRaw === 'string' && localPathRaw.trim().length > 0;
  const needsFetchUpload =
    !existingR2Url &&
    (hasLocalPath || (readerUrl == null && Boolean(validatedOfficialUrl)));

  const r2Key = buildPaperR2Key(examKey, slug, kind);

  if (dryRun) {
    if (hasLocalPath) {
      const resolvedLocal = resolveLocalPath(localPathRaw.trim(), inputBaseDir);
      const localBuf = fs.readFileSync(resolvedLocal);
      const localSha = sha256Hex(localBuf);
      console.log(
        `[DRY-RUN] WOULD compress & upload ${kind} for ${examKey}/${slug} (localSha=${localSha.slice(0, 12)}, bytes=${localBuf.length}) -> ${r2Key}`,
      );
    } else if (validatedOfficialUrl && needsFetchUpload) {
      console.log(
        `[DRY-RUN] WOULD fetch, compress & upload ${kind} for ${examKey}/${slug} from ${validatedOfficialUrl} -> ${r2Key}`,
      );
    }
    const publicBase =
      process.env.R2_PUBLIC_BASE_URL?.trim() || 'https://files.hodivo.app';
    return {
      officialUrl: validatedOfficialUrl,
      r2Url:
        typeof existingR2Url === 'string'
          ? existingR2Url
          : needsFetchUpload
            ? buildR2PublicUrl(r2Key, publicBase)
            : undefined,
      hash: isQuestionPaper ? item.questionPaperHash : item.answerKeyHash,
      sizeBytes: isQuestionPaper
        ? item.questionPaperSizeBytes
        : item.answerKeySizeBytes,
    };
  }

  if (!needsFetchUpload) {
    return {
      officialUrl: validatedOfficialUrl,
      r2Url: typeof existingR2Url === 'string' ? existingR2Url : undefined,
      hash: isQuestionPaper ? item.questionPaperHash : item.answerKeyHash,
      sizeBytes: isQuestionPaper
        ? item.questionPaperSizeBytes
        : item.answerKeySizeBytes,
    };
  }

  const rawBuf = hasLocalPath
    ? fs.readFileSync(resolveLocalPath(localPathRaw.trim(), inputBaseDir))
    : await fetchOfficialPdfBuffer(validatedOfficialUrl);

  const rawSha256 = sha256Hex(rawBuf);
  const config = getR2Config();
  const stored = await headR2Object(config, r2Key);
  if (
    stored.exists &&
    stored.sourceSha256 === rawSha256 &&
    stored.sha256 &&
    stored.contentLength !== null &&
    stored.contentLength > 0
  ) {
    console.log(
      `[R2] SKIP (hash match) ${r2Key} (${stored.contentLength} bytes)`,
    );
    return {
      officialUrl: validatedOfficialUrl,
      r2Url: buildR2PublicUrl(r2Key, config.publicBaseUrl),
      hash: stored.sha256,
      sizeBytes: stored.contentLength,
    };
  }
  const usePrecompressed =
    hasLocalPath && Boolean(item.precompressed ?? cliPrecompressed);
  if (
    usePrecompressed &&
    (rawBuf.length < 5 || rawBuf.subarray(0, 5).toString('latin1') !== '%PDF-')
  ) {
    throw new Error(
      `Precompressed local asset for ${r2Key} is not a valid PDF.`,
    );
  }
  const useColor = Boolean(item.color ?? cliColor);
  const compressed = usePrecompressed
    ? {
        buffer: rawBuf,
        sha256: rawSha256,
        mode: 'precompressed',
      }
    : await compressPdfBuffer(rawBuf, { color: useColor });
  const uploaded = await uploadPdfToR2({
    config,
    key: r2Key,
    body: compressed.buffer,
    sha256: compressed.sha256,
    sourceSha256: rawSha256,
  });

  console.log(
    `[R2] ${uploaded.skipped ? 'SKIP (hash match)' : 'UPLOADED'} ${r2Key} (${compressed.mode}, ${uploaded.sizeBytes} bytes)`,
  );

  return {
    officialUrl: validatedOfficialUrl,
    r2Url: uploaded.publicUrl,
    hash: uploaded.sha256,
    sizeBytes: uploaded.sizeBytes,
  };
}

const OPTIONAL_METADATA_FIELDS = [
  'jobId',
  'seoTitle',
  'questionPaperReaderUrl',
  'answerKeyReaderUrl',
  'stageOrPaper',
  'language',
  'questionCount',
  'durationMinutes',
  'maxMarks',
  'answerKeyStatus',
  'previewQuestions',
  'autoCheckEnabled',
  'isPublished',
];

function buildNormalizedPaperPayload(item, examKey, slug, qpAsset, akAsset) {
  const payload = {
    examKey,
    slug,
    examName: String(item.examName).trim(),
    title: String(item.title).trim(),
    year: item.year,
  };

  for (const field of OPTIONAL_METADATA_FIELDS) {
    if (item[field] !== undefined) {
      payload[field] = item[field];
    }
  }

  if (qpAsset.r2Url !== undefined) {
    payload.questionPaperR2Url = qpAsset.r2Url;
  }
  if (qpAsset.officialUrl !== undefined) {
    payload.questionPaperOfficialUrl = qpAsset.officialUrl;
  }
  if (qpAsset.hash !== undefined) {
    payload.questionPaperHash = qpAsset.hash;
  }
  if (qpAsset.sizeBytes !== undefined) {
    payload.questionPaperSizeBytes = qpAsset.sizeBytes;
  }

  if (akAsset.r2Url !== undefined) {
    payload.answerKeyR2Url = akAsset.r2Url;
  }
  if (akAsset.officialUrl !== undefined) {
    payload.answerKeyOfficialUrl = akAsset.officialUrl;
  }
  if (akAsset.hash !== undefined) {
    payload.answerKeyHash = akAsset.hash;
  }
  if (akAsset.sizeBytes !== undefined) {
    payload.answerKeySizeBytes = akAsset.sizeBytes;
  }

  return payload;
}

async function main() {
  let cli;
  try {
    cli = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error(USAGE);
    process.exit(1);
  }

  if (!cli.inputPath) {
    console.error(USAGE);
    process.exit(1);
  }

  const rawText =
    cli.inputPath === '-'
      ? fs.readFileSync(0, 'utf8')
      : fs.readFileSync(path.resolve(cli.inputPath), 'utf8');
  const inputBaseDir =
    cli.inputPath === '-'
      ? process.cwd()
      : path.dirname(path.resolve(cli.inputPath));

  const items = collectPaperItems(parseSequentialJsonValues(rawText));
  if (items.length === 0) {
    throw new Error('Input JSON contained zero paper items.');
  }

  const baseUrl = (
    cli.httpBaseUrl ||
    process.env.APTUS_API_URL ||
    process.env.BASE_URL ||
    'http://127.0.0.1:8080'
  ).replace(/\/+$/, '');

  const token = cli.dryRun ? null : readIngestToken();
  if (!cli.dryRun && !token) {
    throw new Error(
      'INGEST_TOKEN (or INGEST_TOKEN_FILE) is required for non-dry-run imports.',
    );
  }

  let cachedR2Config = null;
  const getR2Config = () => {
    if (!cachedR2Config) {
      cachedR2Config = resolveR2Config();
    }
    return cachedR2Config;
  };

  const normalizedPapers = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item || typeof item !== 'object') {
      throw new Error(`Paper item at index ${i} must be an object.`);
    }
    if (
      typeof item.examKey !== 'string' ||
      typeof item.examName !== 'string' ||
      typeof item.title !== 'string' ||
      typeof item.year !== 'number' ||
      !Number.isInteger(item.year)
    ) {
      throw new Error(
        `Paper item at index ${i} must include examKey, examName, title, and integer year.`,
      );
    }

    const examKey = slugifySegment(item.examKey);
    const slugSource =
      typeof item.slug === 'string' && item.slug.trim()
        ? item.slug
        : `${item.year}-${item.title}`;
    const slug = slugifySegment(slugSource, { maxLength: 100 });
    if (!examKey || !slug) {
      throw new Error(
        `Paper item at index ${i} produced empty examKey or slug after normalization.`,
      );
    }

    const qpAsset = await processAsset({
      item,
      kind: 'question-paper',
      examKey,
      slug,
      inputBaseDir,
      cliColor: cli.color,
      cliPrecompressed: cli.precompressed,
      dryRun: cli.dryRun,
      getR2Config,
    });
    const akAsset = await processAsset({
      item,
      kind: 'answer-key',
      examKey,
      slug,
      inputBaseDir,
      cliColor: cli.color,
      cliPrecompressed: cli.precompressed,
      dryRun: cli.dryRun,
      getR2Config,
    });

    normalizedPapers.push(
      buildNormalizedPaperPayload(item, examKey, slug, qpAsset, akAsset),
    );
  }

  let totalSucceeded = 0;
  let totalFailed = 0;
  let chunkIndex = 0;

  for (let i = 0; i < normalizedPapers.length; i += cli.batchSize) {
    const chunk = normalizedPapers.slice(i, i + cli.batchSize);
    const bodyText = JSON.stringify({ papers: chunk });
    const keyDigest = createHash('sha256')
      .update(bodyText)
      .digest('hex')
      .slice(0, 24);
    const idempotencyKey = `papers-cli-${chunkIndex}-${keyDigest}`;
    chunkIndex += 1;

    if (cli.dryRun) {
      console.log(
        `[DRY-RUN] WOULD POST ${chunk.length} papers to ${baseUrl}/api/admin/import-papers [key=${idempotencyKey}]`,
      );
      continue;
    }

    const res = await fetch(`${baseUrl}/api/admin/import-papers`, {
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
        `HTTP ${res.status} on batch ${chunkIndex}: ${result?.error || 'Import failed'}`,
      );
    }
    const succeeded = Number(result?.succeeded ?? 0);
    const failed = Number(result?.failed ?? 0);
    totalSucceeded += succeeded;
    totalFailed += failed;
    console.log(
      `Batch ${chunkIndex}: succeeded=${succeeded} failed=${failed} replayed=${Boolean(result?.replayed)}`,
    );
    for (const itemResult of result?.items ?? []) {
      if (itemResult?.status === 'FAILED') {
        console.warn(
          `  [FAILED item=${itemResult.itemIndex}] ${itemResult.errorCode}: ${itemResult.error}`,
        );
      }
    }
  }

  if (!cli.dryRun) {
    console.log(
      `Paper import complete: succeeded=${totalSucceeded}, failed=${totalFailed}`,
    );
    if (totalFailed > 0) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
