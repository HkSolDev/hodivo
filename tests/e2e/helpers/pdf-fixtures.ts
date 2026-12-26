import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface SyntheticPdfOptions {
  pageCount: number;
  targetMinBytes?: number;
  title?: string;
  pagesText?: string[];
}

export interface PdfToolAvailability {
  qpdf: string | null;
  ocrmypdf: string | null;
  gs: string | null;
  allAvailable: boolean;
}

export type PdfSpyMode = 'smaller' | 'larger' | 'fail-check' | 'fail';

export interface PdfToolInvocation {
  tool: 'qpdf' | 'ocrmypdf' | 'gs';
  args: string[];
  cwd: string;
  timestamp: string;
}

export interface PdfToolSpyDir {
  dir: string;
  envWithSpyPath: (baseEnv?: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  getInvocations: () => PdfToolInvocation[];
  resetInvocations: () => void;
  setMode: (mode: PdfSpyMode) => void;
  cleanup: () => void;
}

function escapePdfLiteralText(raw: string): string {
  return raw
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)');
}

/**
 * Builds a deterministic, valid multi-page PDF with real Type1 Helvetica text,
 * dark vector rectangles (so canvas rendering produces non-blank pixels),
 * optional byte padding for >= 2 MB compression tests, and exact xref offsets.
 */
export function createSyntheticPdf(
  pageCount: number,
  targetMinBytes?: number,
): Buffer;
export function createSyntheticPdf(options: SyntheticPdfOptions): Buffer;
export function createSyntheticPdf(
  optionsOrPageCount: SyntheticPdfOptions | number,
  targetMinBytesArg?: number,
): Buffer {
  const options: SyntheticPdfOptions =
    typeof optionsOrPageCount === 'number'
      ? { pageCount: optionsOrPageCount, targetMinBytes: targetMinBytesArg }
      : optionsOrPageCount;
  const pageCount = Math.max(1, Math.floor(options.pageCount));
  const title = options.title ?? 'Hodivo Synthetic Exam Paper';

  const catalogObj = '<< /Type /Catalog /Pages 2 0 R >>';
  const kidRefs = Array.from(
    { length: pageCount },
    (_, i) => `${4 + i * 2} 0 R`,
  );
  const pagesObj = `<< /Type /Pages /Kids [${kidRefs.join(' ')}] /Count ${pageCount} >>`;
  const fontObj = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  const objects: string[] = [catalogObj, pagesObj, fontObj];
  const pageContents: string[] = [];

  for (let i = 0; i < pageCount; i += 1) {
    const label = options.pagesText?.[i] ?? `${title} - Page ${i + 1}`;
    const safeLabel = escapePdfLiteralText(label);
    const streamBody = [
      '0.12 0.14 0.18 rg',
      '72 740 468 24 re f',
      '0 0 0 rg',
      'BT',
      '/F1 18 Tf',
      '72 700 Td',
      `(${safeLabel}) Tj`,
      '0 -28 Td',
      '/F1 12 Tf',
      `(Question ${i + 1}: Deterministic official paper fixture content.) Tj`,
      'ET',
      '',
    ].join('\n');
    pageContents.push(streamBody);
  }

  const targetMinBytes = options.targetMinBytes ?? 0;
  if (targetMinBytes > 0) {
    const baseEstimated = pageContents.reduce(
      (sum, content) => sum + Buffer.byteLength(content, 'utf8') + 160,
      512,
    );
    const deficit = targetMinBytes - baseEstimated;
    if (deficit > 0) {
      // Pad with valid off-page repetitive PDF vector operators so the stream
      // remains valid PDF syntax and compresses naturally under Ghostscript/OCR.
      const padLine = '0.98 g -20 -20 4 4 re f\n';
      const repeats = Math.ceil(deficit / Buffer.byteLength(padLine, 'utf8'));
      const chunk = padLine.repeat(repeats);
      pageContents[0] = `${pageContents[0]}${chunk}`;
    }
  }

  for (let i = 0; i < pageCount; i += 1) {
    const pageObjIndex = 4 + i * 2;
    const contentObjIndex = pageObjIndex + 1;
    const content = pageContents[i] ?? '';
    const contentLength = Buffer.byteLength(content, 'utf8');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 ${840 + i}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjIndex} 0 R >>`,
    );
    objects.push(`<< /Length ${contentLength} >>\nstream\n${content}endstream`);
  }

  const chunks: Buffer[] = [
    Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary'),
  ];
  let byteOffset = chunks[0].length;
  const offsets: number[] = [];

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteOffset);
    const entry = Buffer.from(
      `${i + 1} 0 obj\n${objects[i]}\nendobj\n`,
      'binary',
    );
    chunks.push(entry);
    byteOffset += entry.length;
  }

  const xrefOffset = byteOffset;
  const xrefLines = [
    `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map(
      (offset) => `${String(offset).padStart(10, '0')} 00000 n \n`,
    ),
    `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ];
  chunks.push(Buffer.from(xrefLines.join(''), 'binary'));

  let result = Buffer.concat(chunks);
  if (targetMinBytes > 0 && result.length < targetMinBytes) {
    const extra = targetMinBytes - result.length;
    const padComment = Buffer.from(`%${'0'.repeat(extra)}\n`, 'binary');
    result = Buffer.concat([result, padComment]);
  }
  return result;
}

function findExecutableOnPath(binary: string): string | null {
  const result = spawnSync('which', [binary], { encoding: 'utf8' });
  if (result.status !== 0) return null;
  const resolved = result.stdout.trim().split('\n')[0]?.trim();
  return resolved && existsSync(resolved) ? resolved : null;
}

export function detectPdfTools(): PdfToolAvailability {
  const qpdf = findExecutableOnPath('qpdf');
  const ocrmypdf = findExecutableOnPath('ocrmypdf');
  const gs = findExecutableOnPath('gs');
  return {
    qpdf,
    ocrmypdf,
    gs,
    allAvailable: Boolean(qpdf && ocrmypdf && gs),
  };
}

function buildSpyShimSource(): string {
  return `#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const tool = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const dir = path.dirname(process.argv[1]);
const logFile = path.join(dir, 'invocations.jsonl');
const modeFile = path.join(dir, 'mode.txt');

appendFileSync(
  logFile,
  JSON.stringify({
    tool,
    args,
    cwd: process.cwd(),
    timestamp: new Date().toISOString(),
  }) + '\\n',
);

const mode = readFileSync(modeFile, 'utf8').trim();

function makeValidPdf(minBytes = 0) {
  const header = '%PDF-1.4\\n%\\xE2\\xE3\\xCF\\xD3\\n';
  const body =
    '1 0 obj\\n<< /Type /Catalog /Pages 2 0 R >>\\nendobj\\n' +
    '2 0 obj\\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\\nendobj\\n' +
    '3 0 obj\\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>\\nendobj\\n';
  const streamText =
    minBytes > 0
      ? '0.1 g 72 700 100 20 re f\\n' + '%'.repeat(minBytes) + '\\n'
      : '0.1 g 72 700 100 20 re f\\n';
  const streamObj =
    '4 0 obj\\n<< /Length ' + Buffer.byteLength(streamText, 'binary') + ' >>\\nstream\\n' + streamText + 'endstream\\nendobj\\n';
  const o1 = Buffer.byteLength(header, 'binary');
  const o2 = o1 + Buffer.byteLength('1 0 obj\\n<< /Type /Catalog /Pages 2 0 R >>\\nendobj\\n', 'binary');
  const o3 = o2 + Buffer.byteLength('2 0 obj\\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\\nendobj\\n', 'binary');
  const o4 = o3 + Buffer.byteLength('3 0 obj\\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>\\nendobj\\n', 'binary');
  const xrefOffset = o4 + Buffer.byteLength(streamObj, 'binary');
  const trailer =
    'xref\\n0 5\\n0000000000 65535 f \\n' +
    String(o1).padStart(10, '0') + ' 00000 n \\n' +
    String(o2).padStart(10, '0') + ' 00000 n \\n' +
    String(o3).padStart(10, '0') + ' 00000 n \\n' +
    String(o4).padStart(10, '0') + ' 00000 n \\n' +
    'trailer\\n<< /Size 5 /Root 1 0 R >>\\nstartxref\\n' + xrefOffset + '\\n%%EOF\\n';
  return Buffer.from(header + body + streamObj + trailer, 'binary');
}

if (tool === 'ocrmypdf' && args.includes('--help')) {
  console.log('--jbig2-lossless');
  process.exit(0);
}

if (args.includes('--version') || args.includes('-v')) {
  console.log(tool + ' spy-1.0.0');
  process.exit(0);
}

if (mode === 'fail') {
  console.error(tool + ' simulated failure');
  process.exit(2);
}

if (tool === 'qpdf') {
  if (args.includes('--check')) {
    if (mode === 'fail-check') {
      console.error('File is not linearized');
      process.exit(2);
    }
    console.log('File is linearized');
    process.exit(0);
  }
  const positional = args.filter((a) => !a.startsWith('-'));
  const inputPath = positional[0];
  const outputPath = positional[1];
  if (!inputPath || !outputPath) {
    console.error('qpdf spy expected input and output path');
    process.exit(2);
  }
  const inputSize = readFileSync(inputPath).length;
  const outBuf = mode === 'larger' ? makeValidPdf(inputSize + 16384) : makeValidPdf(0);
  writeFileSync(outputPath, outBuf);
  process.exit(0);
}

if (tool === 'ocrmypdf') {
  const valuedFlags = new Set([
    '--optimize',
    '-O',
    '--jobs',
    '-j',
    '--output-type',
    '--language',
    '-l',
    '--tesseract-timeout',
    '--tesseract-oem',
    '--tesseract-pagesegmode',
    '--image-dpi',
    '--oversample',
    '--pdf-renderer',
    '--title',
    '--author',
    '--subject',
    '--keywords',
    '--sidecar',
    '--pages',
    '--max-image-mpixels',
    '--rotate-pages-threshold',
  ]);
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (valuedFlags.has(arg)) {
      i += 1;
      continue;
    }
    if (!arg.startsWith('-')) positional.push(arg);
  }
  const inputPath = positional[0];
  const outputPath = positional[1];
  if (!inputPath || !outputPath) {
    console.error('ocrmypdf spy expected input and output path');
    process.exit(2);
  }
  const inputSize = readFileSync(inputPath).length;
  const outBuf = mode === 'larger' ? makeValidPdf(inputSize + 16384) : makeValidPdf(0);
  writeFileSync(outputPath, outBuf);
  process.exit(0);
}

if (tool === 'gs') {
  const outFlag = args.find((a) => a.startsWith('-sOutputFile='));
  const outputPath = outFlag ? outFlag.slice('-sOutputFile='.length) : null;
  const inputPath = args.filter((a) => !a.startsWith('-')).at(-1);
  if (!inputPath || !outputPath) {
    console.error('gs spy expected -sOutputFile=... and input path');
    process.exit(2);
  }
  const inputSize = readFileSync(inputPath).length;
  const outBuf = mode === 'larger' ? makeValidPdf(inputSize + 16384) : makeValidPdf(0);
  writeFileSync(outputPath, outBuf);
  process.exit(0);
}
`;
}

/**
 * Creates temporary executable shims for qpdf, ocrmypdf, and gs that record
 * exact CLI arguments and emit valid synthetic PDFs for deterministic CLI tests.
 */
export function createPdfToolSpyDir(baseDir?: string): PdfToolSpyDir {
  const root = baseDir ?? tmpdir();
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(path.join(root, 'aptus-pdf-spy-'));
  const logFile = path.join(dir, 'invocations.jsonl');
  const modeFile = path.join(dir, 'mode.txt');

  writeFileSync(logFile, '', 'utf8');
  writeFileSync(modeFile, 'smaller\n', 'utf8');

  const shimSource = buildSpyShimSource();
  for (const tool of ['qpdf', 'ocrmypdf', 'gs'] as const) {
    const toolPath = path.join(dir, tool);
    writeFileSync(toolPath, shimSource, 'utf8');
    chmodSync(toolPath, 0o755);
  }

  return {
    dir,
    envWithSpyPath(baseEnv = process.env) {
      const currentPath = baseEnv.PATH ?? '';
      return {
        ...baseEnv,
        PATH: currentPath ? `${dir}${path.delimiter}${currentPath}` : dir,
      };
    },
    getInvocations() {
      if (!existsSync(logFile)) return [];
      const raw = readFileSync(logFile, 'utf8').trim();
      if (!raw) return [];
      return raw
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as PdfToolInvocation);
    },
    resetInvocations() {
      writeFileSync(logFile, '', 'utf8');
    },
    setMode(mode: PdfSpyMode) {
      writeFileSync(modeFile, `${mode}\n`, 'utf8');
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
