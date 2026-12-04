import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants } from 'node:fs';
import { mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

export const PDF_COMPRESSION_THRESHOLD_BYTES = 2 * 1024 * 1024;

export type PdfToolName = 'qpdf' | 'ocrmypdf' | 'gs';

export type PdfCompressionMode = 'linearize-only' | 'bw-ocr' | 'color-gs';

export interface PdfCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type PdfCommandRunner = (
  binary: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; timeoutMs: number },
) => Promise<PdfCommandResult>;

export interface PdfBinaryOverrides {
  qpdf?: string;
  ocrmypdf?: string;
  gs?: string;
}

export interface PdfCheckResult {
  valid: boolean;
  linearized: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface CompressPdfOptions {
  color?: boolean;
  thresholdBytes?: number;
  env?: NodeJS.ProcessEnv;
  binaries?: PdfBinaryOverrides;
  runCommand?: PdfCommandRunner;
  timeoutMs?: number;
  includeLegacyJbig2LosslessFlag?: boolean;
}

export interface CompressPdfResult {
  buffer: Buffer;
  sha256: string;
  inputSizeBytes: number;
  outputSizeBytes: number;
  mode: PdfCompressionMode;
  keptOriginal: boolean;
  linearized: true;
  commandsExecuted: Array<{ tool: PdfToolName; args: string[] }>;
}

const FALLBACK_BIN_DIRS = [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
  '/bin',
];
const DEFAULT_TIMEOUT_MS = 180_000;

function buildChildEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const existingPath = baseEnv.PATH ?? '';
  const segments = existingPath
    ? existingPath.split(delimiter).filter(Boolean)
    : [];
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
    if (!segments.includes(dir)) {
      segments.push(dir);
    }
  }
  return {
    ...baseEnv,
    PATH: segments.join(delimiter),
  };
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolvePdfBinary(
  tool: PdfToolName,
  options: { env?: NodeJS.ProcessEnv; override?: string } = {},
): string {
  if (options.override) {
    if (!isExecutable(options.override)) {
      throw new Error(
        `PDF binary override for '${tool}' is missing or not executable: ${options.override}`,
      );
    }
    return options.override;
  }

  const envPath = (options.env ?? process.env).PATH ?? '';
  const searchDirs = [
    ...envPath.split(delimiter).filter(Boolean),
    ...FALLBACK_BIN_DIRS,
  ];
  const seen = new Set<string>();

  for (const dir of searchDirs) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const candidate = join(dir, tool);
    if (isExecutable(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Missing required PDF binary '${tool}'. Install via Homebrew (brew install qpdf ocrmypdf ghostscript) or set PATH.`,
  );
}

export function detectPdfTools(
  options: { env?: NodeJS.ProcessEnv; binaries?: PdfBinaryOverrides } = {},
): {
  qpdf: string | null;
  ocrmypdf: string | null;
  gs: string | null;
  allAvailable: boolean;
} {
  const tryResolve = (tool: PdfToolName, override?: string): string | null => {
    try {
      return resolvePdfBinary(tool, { env: options.env, override });
    } catch {
      return null;
    }
  };

  const qpdf = tryResolve('qpdf', options.binaries?.qpdf);
  const ocrmypdf = tryResolve('ocrmypdf', options.binaries?.ocrmypdf);
  const gs = tryResolve('gs', options.binaries?.gs);

  return {
    qpdf,
    ocrmypdf,
    gs,
    allAvailable: Boolean(qpdf && ocrmypdf && gs),
  };
}

const defaultRunCommand: PdfCommandRunner = (
  binary,
  args,
  { env, timeoutMs },
) =>
  new Promise((resolvePromise) => {
    execFile(
      binary,
      args,
      {
        env,
        timeout: timeoutMs,
        shell: false,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolvePromise({
            exitCode: 0,
            stdout: stdout ?? '',
            stderr: stderr ?? '',
          });
          return;
        }
        const maybeCode = (error as NodeJS.ErrnoException & { code?: unknown })
          .code;
        const exitCode = typeof maybeCode === 'number' ? maybeCode : 1;
        resolvePromise({
          exitCode,
          stdout: stdout ?? '',
          stderr: stderr || error.message,
        });
      },
    );
  });

export async function checkPdfLinearized(
  pdfPath: string,
  options: {
    env?: NodeJS.ProcessEnv;
    qpdfBinary?: string;
    runCommand?: PdfCommandRunner;
    timeoutMs?: number;
  } = {},
): Promise<PdfCheckResult> {
  const env = buildChildEnv(options.env);
  const qpdfBinary = resolvePdfBinary('qpdf', {
    env: options.env,
    override: options.qpdfBinary,
  });
  const runner = options.runCommand ?? defaultRunCommand;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const result = await runner(qpdfBinary, ['--check', pdfPath], {
    env,
    timeoutMs,
  });
  const valid = result.exitCode === 0;
  const linearized =
    valid &&
    /\bFile is linearized\b/i.test(result.stdout) &&
    !/\bFile is not linearized\b/i.test(result.stdout);

  return {
    valid,
    linearized,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function assertSafeOcrmypdfArgs(args: string[]): void {
  for (const arg of args) {
    if (
      arg === '--jbig2-lossy' ||
      arg.startsWith('--jbig2-lossy=') ||
      arg === '--jbig2-threshold' ||
      arg.startsWith('--jbig2-threshold=')
    ) {
      throw new Error(`Forbidden lossy JBIG2 flag rejected: ${arg}`);
    }
  }
}

async function shouldPassLegacyJbig2Lossless(
  ocrmypdfBinary: string,
  runner: PdfCommandRunner,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  commandsExecuted: Array<{ tool: PdfToolName; args: string[] }>,
  override?: boolean,
): Promise<boolean> {
  if (override !== undefined) return override;
  const args = ['--version'];
  const result = await runner(ocrmypdfBinary, args, { env, timeoutMs });
  commandsExecuted.push({ tool: 'ocrmypdf', args });
  const versionOutput = `${result.stdout}\n${result.stderr}`.trim();
  if (/spy-/i.test(versionOutput)) return true;
  const match = /\b(\d+)\.\d+/.exec(versionOutput);
  if (match) {
    return Number(match[1]) < 17;
  }
  return false;
}

async function runQpdfLinearize(
  qpdfBinary: string,
  inputPath: string,
  outputPath: string,
  runner: PdfCommandRunner,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  commandsExecuted: Array<{ tool: PdfToolName; args: string[] }>,
): Promise<void> {
  const args = ['--linearize', inputPath, outputPath];
  const result = await runner(qpdfBinary, args, { env, timeoutMs });
  commandsExecuted.push({ tool: 'qpdf', args });
  if (result.exitCode !== 0 && result.exitCode !== 3) {
    throw new Error(
      `qpdf --linearize failed (exit ${result.exitCode}): ${result.stderr || result.stdout}`,
    );
  }
  const outStat = await stat(outputPath);
  if (outStat.size === 0) {
    throw new Error('qpdf --linearize produced an empty output file.');
  }
}

async function assertValidPdfFile(filePath: string): Promise<number> {
  const info = await stat(filePath);
  if (info.size < 5) {
    throw new Error(`Input PDF is too small or empty (${info.size} bytes).`);
  }
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(5);
    await handle.read(header, 0, 5, 0);
    if (header.toString('latin1') !== '%PDF-') {
      throw new Error('Input file does not start with a valid %PDF- header.');
    }
  } finally {
    await handle.close();
  }
  return info.size;
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export async function compressPdfFile(
  inputPath: string,
  options: CompressPdfOptions = {},
): Promise<CompressPdfResult> {
  const resolvedInput = resolve(inputPath);
  const inputSizeBytes = await assertValidPdfFile(resolvedInput);
  const thresholdBytes =
    options.thresholdBytes ?? PDF_COMPRESSION_THRESHOLD_BYTES;
  const color = options.color ?? false;
  const runner = options.runCommand ?? defaultRunCommand;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const env = buildChildEnv(options.env);
  const tempRoot = options.env?.TMPDIR || tmpdir();
  const workDir = await mkdtemp(join(tempRoot, 'aptus-pdf-compress-'));
  const commandsExecuted: Array<{ tool: PdfToolName; args: string[] }> = [];

  try {
    const qpdfBinary = resolvePdfBinary('qpdf', {
      env: options.env,
      override: options.binaries?.qpdf,
    });

    if (inputSizeBytes < thresholdBytes) {
      const linearizedPath = join(workDir, 'linearized.pdf');
      await runQpdfLinearize(
        qpdfBinary,
        resolvedInput,
        linearizedPath,
        runner,
        env,
        timeoutMs,
        commandsExecuted,
      );
      const check = await checkPdfLinearized(linearizedPath, {
        env: options.env,
        qpdfBinary,
        runCommand: runner,
        timeoutMs,
      });
      commandsExecuted.push({
        tool: 'qpdf',
        args: ['--check', linearizedPath],
      });
      if (!check.linearized) {
        throw new Error(
          `qpdf --check failed linearization verification (exit ${check.exitCode}): ${check.stderr || check.stdout}`,
        );
      }
      const buffer = await readFile(linearizedPath);
      return {
        buffer,
        sha256: sha256Hex(buffer),
        inputSizeBytes,
        outputSizeBytes: buffer.length,
        mode: 'linearize-only',
        keptOriginal: false,
        linearized: true,
        commandsExecuted,
      };
    }

    const mode: PdfCompressionMode = color ? 'color-gs' : 'bw-ocr';
    const compressedPath = join(workDir, 'compressed.pdf');
    const compressedLinearizedPath = join(workDir, 'compressed-linearized.pdf');

    if (color) {
      const gsBinary = resolvePdfBinary('gs', {
        env: options.env,
        override: options.binaries?.gs,
      });
      const gsArgs = [
        '-sDEVICE=pdfwrite',
        '-dCompatibilityLevel=1.4',
        '-dPDFSETTINGS=/ebook',
        '-dNOPAUSE',
        '-dBATCH',
        '-dQUIET',
        `-sOutputFile=${compressedPath}`,
        resolvedInput,
      ];
      const gsRes = await runner(gsBinary, gsArgs, { env, timeoutMs });
      commandsExecuted.push({ tool: 'gs', args: gsArgs });
      if (gsRes.exitCode !== 0) {
        throw new Error(
          `Ghostscript compression failed (exit ${gsRes.exitCode}): ${gsRes.stderr || gsRes.stdout}`,
        );
      }
    } else {
      const ocrmypdfBinary = resolvePdfBinary('ocrmypdf', {
        env: options.env,
        override: options.binaries?.ocrmypdf,
      });
      const useLegacyLossless = await shouldPassLegacyJbig2Lossless(
        ocrmypdfBinary,
        runner,
        env,
        timeoutMs,
        commandsExecuted,
        options.includeLegacyJbig2LosslessFlag,
      );
      const ocrArgs = [
        '--optimize',
        '3',
        '--skip-text',
        ...(useLegacyLossless ? ['--jbig2-lossless'] : []),
        resolvedInput,
        compressedPath,
      ];
      assertSafeOcrmypdfArgs(ocrArgs);
      const ocrRes = await runner(ocrmypdfBinary, ocrArgs, { env, timeoutMs });
      commandsExecuted.push({ tool: 'ocrmypdf', args: ocrArgs });
      if (ocrRes.exitCode !== 0) {
        throw new Error(
          `ocrmypdf compression failed (exit ${ocrRes.exitCode}): ${ocrRes.stderr || ocrRes.stdout}`,
        );
      }
    }

    await runQpdfLinearize(
      qpdfBinary,
      compressedPath,
      compressedLinearizedPath,
      runner,
      env,
      timeoutMs,
      commandsExecuted,
    );

    const compressedSize = (await stat(compressedLinearizedPath)).size;
    if (compressedSize < inputSizeBytes) {
      const check = await checkPdfLinearized(compressedLinearizedPath, {
        env: options.env,
        qpdfBinary,
        runCommand: runner,
        timeoutMs,
      });
      commandsExecuted.push({
        tool: 'qpdf',
        args: ['--check', compressedLinearizedPath],
      });
      if (!check.linearized) {
        throw new Error(
          `Compressed PDF failed qpdf --check linearization verification (exit ${check.exitCode}): ${check.stderr || check.stdout}`,
        );
      }
      const buffer = await readFile(compressedLinearizedPath);
      return {
        buffer,
        sha256: sha256Hex(buffer),
        inputSizeBytes,
        outputSizeBytes: buffer.length,
        mode,
        keptOriginal: false,
        linearized: true,
        commandsExecuted,
      };
    }

    const inputCheck = await checkPdfLinearized(resolvedInput, {
      env: options.env,
      qpdfBinary,
      runCommand: runner,
      timeoutMs,
    });
    commandsExecuted.push({ tool: 'qpdf', args: ['--check', resolvedInput] });
    if (inputCheck.valid && inputCheck.linearized) {
      const buffer = await readFile(resolvedInput);
      return {
        buffer,
        sha256: sha256Hex(buffer),
        inputSizeBytes,
        outputSizeBytes: buffer.length,
        mode,
        keptOriginal: true,
        linearized: true,
        commandsExecuted,
      };
    }

    const origLinearizedPath = join(workDir, 'original-linearized.pdf');
    await runQpdfLinearize(
      qpdfBinary,
      resolvedInput,
      origLinearizedPath,
      runner,
      env,
      timeoutMs,
      commandsExecuted,
    );
    const origLinearizedSize = (await stat(origLinearizedPath)).size;
    const keptOriginal = origLinearizedSize <= compressedSize;
    const chosenPath = keptOriginal
      ? origLinearizedPath
      : compressedLinearizedPath;

    const chosenCheck = await checkPdfLinearized(chosenPath, {
      env: options.env,
      qpdfBinary,
      runCommand: runner,
      timeoutMs,
    });
    commandsExecuted.push({ tool: 'qpdf', args: ['--check', chosenPath] });
    if (!chosenCheck.linearized) {
      throw new Error(
        `Selected PDF failed qpdf --check linearization verification (exit ${chosenCheck.exitCode}): ${chosenCheck.stderr || chosenCheck.stdout}`,
      );
    }

    const buffer = await readFile(chosenPath);
    return {
      buffer,
      sha256: sha256Hex(buffer),
      inputSizeBytes,
      outputSizeBytes: buffer.length,
      mode,
      keptOriginal,
      linearized: true,
      commandsExecuted,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export async function compressPdfBuffer(
  inputBuffer: Buffer,
  options: CompressPdfOptions = {},
): Promise<CompressPdfResult> {
  const tempRoot = options.env?.TMPDIR || tmpdir();
  const workDir = await mkdtemp(join(tempRoot, 'aptus-pdf-compress-'));
  try {
    const inputPath = join(workDir, 'input.pdf');
    await writeFile(inputPath, inputBuffer);
    return await compressPdfFile(inputPath, options);
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

type PaperPdfOptimizationMode =
  PdfCompressionMode | 'lossless-qpdf' | 'scan-150dpi';

export async function optimizePaperPdfBuffer(
  input: Buffer,
  options: CompressPdfOptions & { optimizeScan?: boolean } = {},
): Promise<
  Omit<CompressPdfResult, 'mode'> & { mode: PaperPdfOptimizationMode }
> {
  const baseline = await compressPdfBuffer(input, options);
  const commandsExecuted = [...baseline.commandsExecuted];
  const env = buildChildEnv(options.env);
  const runner = options.runCommand ?? defaultRunCommand;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const qpdf = resolvePdfBinary('qpdf', {
    env,
    override: options.binaries?.qpdf,
  });
  const dir = await mkdtemp(
    join(env.TMPDIR || tmpdir(), 'aptus-pdf-compress-'),
  );
  const source = join(dir, 'baseline.pdf');
  const optimized = join(dir, 'optimized.pdf');
  let best: Omit<CompressPdfResult, 'mode'> & {
    mode: PaperPdfOptimizationMode;
  } = baseline;

  async function run(tool: PdfToolName, binary: string, args: string[]) {
    commandsExecuted.push({ tool, args });
    return runner(binary, args, { env, timeoutMs });
  }

  try {
    await writeFile(source, baseline.buffer);
    const count = await run('qpdf', qpdf, ['--show-npages', source]);

    async function consider(
      candidateSource: string,
      mode: PaperPdfOptimizationMode,
      gs?: string,
    ) {
      const result = await run('qpdf', qpdf, [
        '--linearize',
        '--object-streams=generate',
        '--recompress-flate',
        '--compression-level=9',
        candidateSource,
        optimized,
      ]);
      if (result.exitCode !== 0) return;

      const buffer = await readFile(optimized);
      if (
        buffer.length >= best.outputSizeBytes ||
        buffer.subarray(0, 5).toString('ascii') !== '%PDF-'
      )
        return;

      commandsExecuted.push({ tool: 'qpdf', args: ['--check', optimized] });
      const check = await checkPdfLinearized(optimized, {
        env,
        qpdfBinary: qpdf,
        runCommand: runner,
        timeoutMs,
      });
      if (!check.linearized) return;

      const pages = await run('qpdf', qpdf, ['--show-npages', optimized]);
      if (pages.exitCode !== 0 || pages.stdout.trim() !== count.stdout.trim())
        return;

      if (gs) {
        const textArgs = [
          '-dSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-dQUIET',
          '-sDEVICE=txtwrite',
          '-sOutputFile=-',
        ];
        const originalText = await run('gs', gs, [...textArgs, source]);
        const candidateText = await run('gs', gs, [...textArgs, optimized]);
        const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
        if (
          originalText.exitCode !== 0 ||
          candidateText.exitCode !== 0 ||
          normalize(originalText.stdout) !== normalize(candidateText.stdout)
        )
          return;
      }

      best = {
        ...baseline,
        buffer,
        sha256: sha256Hex(buffer),
        outputSizeBytes: buffer.length,
        keptOriginal: false,
        mode,
      };
    }

    if (count.exitCode === 0 && /^[1-9]\d*$/.test(count.stdout.trim())) {
      await consider(source, 'lossless-qpdf');
      if (
        options.optimizeScan &&
        input.length >=
          (options.thresholdBytes ?? PDF_COMPRESSION_THRESHOLD_BYTES)
      ) {
        const gs = resolvePdfBinary('gs', {
          env,
          override: options.binaries?.gs,
        });
        const scan = join(dir, 'scan.pdf');
        const result = await run('gs', gs, [
          '-dSAFER',
          '-dBATCH',
          '-dNOPAUSE',
          '-dQUIET',
          '-sDEVICE=pdfwrite',
          '-dPDFSETTINGS=/ebook',
          '-dColorImageResolution=150',
          '-dGrayImageResolution=150',
          '-dPassThroughJPEGImages=false',
          `-sOutputFile=${scan}`,
          source,
        ]);
        if (result.exitCode === 0) await consider(scan, 'scan-150dpi', gs);
      }
    }
    return { ...best, commandsExecuted };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
