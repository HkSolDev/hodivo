#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../..');
const e2eDir = __dirname;

const VALID_TIERS = new Set(['1', '2', '3', '4', 'all']);

function printUsage() {
  console.log(`Usage: node tests/e2e/run-e2e.mjs [options]

Options:
  --tier=1|2|3|4|all   Select E2E tier to run (default: all)
  --filter=<pattern>   Filter discovered tier*.test.ts files by substring or regex
  --skip-build         Skip 'pnpm build:web && pnpm next:build' when Next.js build is required
  --skip-preflight     Skip prerequisite availability checks
  --preflight-only     Print prerequisite status report and exit 0
  --list               List matching E2E test files and exit 0
  --help, -h           Show this help message and exit 0
`);
}

function parseArgs(argv) {
  const opts = {
    tier: 'all',
    filter: null,
    skipBuild: false,
    skipPreflight: false,
    preflightOnly: false,
    list: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--skip-build') {
      opts.skipBuild = true;
    } else if (arg === '--skip-preflight') {
      opts.skipPreflight = true;
    } else if (arg === '--preflight-only') {
      opts.preflightOnly = true;
    } else if (arg === '--list') {
      opts.list = true;
    } else if (arg.startsWith('--tier=')) {
      opts.tier = arg.slice('--tier='.length).trim().toLowerCase();
    } else if (arg === '--tier') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --tier');
      }
      opts.tier = next.trim().toLowerCase();
      i += 1;
    } else if (arg.startsWith('--filter=')) {
      opts.filter = arg.slice('--filter='.length);
    } else if (arg === '--filter') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --filter');
      }
      opts.filter = next;
      i += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!VALID_TIERS.has(opts.tier)) {
    throw new Error(
      `Invalid --tier '${opts.tier}'. Expected one of: 1, 2, 3, 4, all.`,
    );
  }

  return opts;
}

function whichBinary(name) {
  const result = spawnSync('which', [name], { encoding: 'utf8' });
  if (result.status !== 0) return null;
  const resolved = result.stdout.trim().split('\n')[0]?.trim();
  return resolved || null;
}

async function resolveChromeBinary() {
  const fromEnv = process.env.APTUS_TEST_BROWSER?.trim();
  if (fromEnv && existsSync(fromEnv)) {
    return fromEnv;
  }

  try {
    const { chromium } = await import('playwright');
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // Fall back to system Chrome check below.
  }

  const macChrome =
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(macChrome)) {
    return macChrome;
  }

  return null;
}

async function checkTcpReachable(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    return { reachable: false, reason: 'Invalid URL syntax' };
  }
  const host = parsed.hostname || '127.0.0.1';
  const port = Number(parsed.port || '5432');
  return await new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: 1500 });
    socket.once('connect', () => {
      socket.destroy();
      resolve({ reachable: true, reason: `${host}:${port}` });
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve({
        reachable: false,
        reason: `Timed out connecting to ${host}:${port}`,
      });
    });
    socket.once('error', (error) => {
      socket.destroy();
      resolve({ reachable: false, reason: error.message });
    });
  });
}

async function collectPreflightStatus() {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim() || null;
  const postgresReachability = testDatabaseUrl
    ? await checkTcpReachable(testDatabaseUrl)
    : { reachable: false, reason: 'TEST_DATABASE_URL is not set' };
  const qpdf = whichBinary('qpdf');
  const ocrmypdf = whichBinary('ocrmypdf');
  const gs = whichBinary('gs');
  const chrome = await resolveChromeBinary();
  const nextBuildReady = existsSync(path.join(repoRoot, '.next', 'BUILD_ID'));

  return {
    testDatabaseUrl,
    postgresReachability,
    qpdf,
    ocrmypdf,
    gs,
    chrome,
    nextBuildReady,
  };
}

function printPreflightReport(status) {
  console.log('E2E Prerequisite Check:');
  console.log(
    `  - TEST_DATABASE_URL / Postgres: ${
      status.testDatabaseUrl && status.postgresReachability.reachable
        ? `OK (${status.postgresReachability.reason})`
        : `MISSING (${status.postgresReachability.reason})`
    }`,
  );
  console.log(`  - qpdf: ${status.qpdf ?? 'MISSING (not on PATH)'}`);
  console.log(`  - ocrmypdf: ${status.ocrmypdf ?? 'MISSING (not on PATH)'}`);
  console.log(`  - gs (Ghostscript): ${status.gs ?? 'MISSING (not on PATH)'}`);
  console.log(`  - Chrome / Chromium: ${status.chrome ?? 'MISSING'}`);
  console.log(
    `  - Next.js build (.next/BUILD_ID): ${status.nextBuildReady ? 'PRESENT' : 'NOT BUILT'}`,
  );
}

function discoverTestFiles(tier, filterPattern) {
  const entries = readdirSync(e2eDir, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /^tier\d+.*\.test\.ts$/.test(entry.name),
    )
    .map((entry) => entry.name)
    .sort();

  const byTier =
    tier === 'all'
      ? entries
      : entries.filter((name) => name.startsWith(`tier${tier}`));

  if (!filterPattern) {
    return byTier.map((name) => path.posix.join('tests/e2e', name));
  }

  let regex = null;
  try {
    regex = new RegExp(filterPattern, 'i');
  } catch {
    regex = null;
  }

  return byTier
    .filter((name) => {
      const rel = path.posix.join('tests/e2e', name);
      if (rel.toLowerCase().includes(filterPattern.toLowerCase())) return true;
      return regex ? regex.test(rel) : false;
    })
    .map((name) => path.posix.join('tests/e2e', name));
}

function runCommandSync(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) {
    throw result.error;
  }
  return result.status ?? 1;
}

async function runNodeTests(files) {
  return await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        './tests/css-module-hook.mjs',
        '--import',
        'tsx',
        '--test',
        '--test-concurrency=1',
        ...files,
      ],
      {
        cwd: repoRoot,
        stdio: 'inherit',
        env: process.env,
      },
    );
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (typeof code === 'number') {
        resolve(code);
        return;
      }
      console.error(`Test runner terminated by signal: ${signal ?? 'unknown'}`);
      resolve(1);
    });
  });
}

function computeRequirements(opts, files) {
  const requirePdfBinariesFlag = process.env.E2E_REQUIRE_PDF_BINARIES === '1';

  if (files.length > 0) {
    const needsDb = files.some(
      (file) =>
        /backend|frontend|tier3|tier4/i.test(file) || !/r2-cli/i.test(file),
    );
    const needsBrowserAndNext = files.some((file) =>
      /frontend|tier3|tier4/i.test(file),
    );
    const needsPdfBinaries =
      requirePdfBinariesFlag &&
      files.some((file) => /r2-cli|tier4/i.test(file));
    return { needsDb, needsBrowserAndNext, needsPdfBinaries };
  }

  const filter = opts.filter ?? '';
  const isR2CliOnlyFilter =
    Boolean(filter) &&
    /r2-cli/i.test(filter) &&
    !/backend|frontend|tier3|tier4/i.test(filter);
  const isBackendOnlyFilter =
    Boolean(filter) &&
    /backend/i.test(filter) &&
    !/frontend|tier3|tier4/i.test(filter);

  const needsDb = !isR2CliOnlyFilter;
  const needsBrowserAndNext = !isR2CliOnlyFilter && !isBackendOnlyFilter;
  const needsPdfBinaries =
    requirePdfBinariesFlag &&
    (isR2CliOnlyFilter ||
      opts.tier === 'all' ||
      opts.tier === '1' ||
      opts.tier === '2' ||
      opts.tier === '4');

  return { needsDb, needsBrowserAndNext, needsPdfBinaries };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    printUsage();
    process.exitCode = 1;
    return;
  }

  if (opts.help) {
    printUsage();
    return;
  }

  const files = discoverTestFiles(opts.tier, opts.filter);

  if (opts.list) {
    if (files.length === 0) {
      console.log('No matching E2E test files found.');
    } else {
      for (const file of files) {
        console.log(file);
      }
    }
    return;
  }

  if (opts.preflightOnly) {
    const status = await collectPreflightStatus();
    printPreflightReport(status);
    return;
  }

  const { needsDb, needsBrowserAndNext, needsPdfBinaries } =
    computeRequirements(opts, files);

  if (!opts.skipPreflight) {
    const status = await collectPreflightStatus();
    printPreflightReport(status);

    const failures = [];
    if (
      needsDb &&
      (!status.testDatabaseUrl || !status.postgresReachability.reachable)
    ) {
      failures.push(
        `Postgres prerequisite missing (${status.postgresReachability.reason}). Start Docker Postgres and set TEST_DATABASE_URL.`,
      );
    }
    if (needsBrowserAndNext && !status.chrome) {
      failures.push(
        'Chrome/Chromium binary not found. Install Google Chrome, Playwright Chromium, or set APTUS_TEST_BROWSER.',
      );
    }
    if (needsBrowserAndNext && opts.skipBuild && !status.nextBuildReady) {
      failures.push(
        '.next/BUILD_ID not found while --skip-build was passed. Run pnpm build:web && pnpm next:build first.',
      );
    }
    if (needsPdfBinaries && (!status.qpdf || !status.ocrmypdf || !status.gs)) {
      failures.push(
        'E2E_REQUIRE_PDF_BINARIES=1 is set, but qpdf/ocrmypdf/gs are not all available on PATH.',
      );
    }
    if (failures.length > 0) {
      for (const msg of failures) {
        console.error(`ERROR: ${msg}`);
      }
      process.exitCode = 1;
      return;
    }
  }

  if (files.length === 0) {
    console.error(
      `ERROR: No E2E test files matched --tier=${opts.tier}${opts.filter ? ` --filter=${opts.filter}` : ''}.`,
    );
    process.exitCode = 1;
    return;
  }

  if (needsBrowserAndNext && !opts.skipBuild) {
    console.log(
      'Building frontend assets and Next.js app (pnpm build:web && pnpm next:build)...',
    );
    const buildWebCode = runCommandSync('pnpm', ['build:web'], repoRoot);
    if (buildWebCode !== 0) {
      process.exitCode = buildWebCode;
      return;
    }
    const nextBuildCode = runCommandSync('pnpm', ['next:build'], repoRoot);
    if (nextBuildCode !== 0) {
      process.exitCode = nextBuildCode;
      return;
    }
  }

  console.log(`Executing ${files.length} E2E test file(s):`);
  for (const file of files) {
    console.log(`  - ${file}`);
  }
  const testCode = await runNodeTests(files);
  process.exitCode = testCode;
}

await main();
