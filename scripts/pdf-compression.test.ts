import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  PDF_COMPRESSION_THRESHOLD_BYTES,
  checkPdfLinearized,
  compressPdfBuffer,
  compressPdfFile,
  detectPdfTools,
  optimizePaperPdfBuffer,
  resolvePdfBinary,
  type PdfCommandRunner,
} from '../src/lib/pdf-compression.js';
import {
  createPdfToolSpyDir,
  createSyntheticPdf,
} from '../tests/e2e/helpers/pdf-fixtures.js';

const execFileAsync = promisify(execFile);

function makeFakePdfBuffer(sizeBytes: number): Buffer {
  const header = Buffer.from('%PDF-1.4\n%fake\n', 'binary');
  if (sizeBytes <= header.length) {
    return header.subarray(0, sizeBytes);
  }
  const pad = Buffer.alloc(sizeBytes - header.length, 0x20);
  return Buffer.concat([header, pad]);
}

async function listTempCompressionDirs(): Promise<string[]> {
  const entries = await readdir(tmpdir());
  return entries.filter((name) => name.startsWith('aptus-pdf-compress-'));
}

test('PDF_COMPRESSION_THRESHOLD_BYTES equals 2 MiB', () => {
  assert.equal(PDF_COMPRESSION_THRESHOLD_BYTES, 2 * 1024 * 1024);
});

test('small PDFs (< 2 MB) run qpdf --linearize ONLY and work without ocrmypdf or gs', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());

  await rm(path.join(spy.dir, 'ocrmypdf'));
  await rm(path.join(spy.dir, 'gs'));

  const smallPdf = createSyntheticPdf(2);
  assert.ok(smallPdf.length < PDF_COMPRESSION_THRESHOLD_BYTES);

  const beforeDirs = new Set(await listTempCompressionDirs());
  const result = await compressPdfBuffer(smallPdf, {
    env: { PATH: spy.dir },
    binaries: { qpdf: path.join(spy.dir, 'qpdf') },
  });
  const afterDirs = await listTempCompressionDirs();
  const leaked = afterDirs.filter((d) => !beforeDirs.has(d));
  assert.deepEqual(leaked, []);

  assert.equal(result.mode, 'linearize-only');
  assert.equal(result.linearized, true);
  assert.equal(result.keptOriginal, false);
  assert.equal(result.inputSizeBytes, smallPdf.length);
  assert.equal(result.outputSizeBytes, result.buffer.length);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(
    result.commandsExecuted.map((c) => c.tool),
    ['qpdf', 'qpdf'],
  );
  assert.equal(result.commandsExecuted[0].args[0], '--linearize');
  assert.equal(result.commandsExecuted[1].args[0], '--check');
});

test('large PDFs (>= 2 MB, exact threshold & above) with color: false run ocrmypdf lossless + qpdf --linearize and never gs or lossy JBIG2', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());

  const exactBoundary = makeFakePdfBuffer(PDF_COMPRESSION_THRESHOLD_BYTES);
  const result = await compressPdfBuffer(exactBoundary, {
    env: spy.envWithSpyPath(),
  });

  assert.equal(result.mode, 'bw-ocr');
  assert.equal(result.linearized, true);
  assert.equal(result.keptOriginal, false);
  assert.ok(result.outputSizeBytes < exactBoundary.length);

  const invocations = spy.getInvocations();
  assert.equal(
    invocations.some((c) => c.tool === 'gs'),
    false,
  );

  const ocrCalls = invocations.filter((c) => c.tool === 'ocrmypdf');
  assert.equal(ocrCalls.length, 2); // --version probe + compression run
  assert.deepEqual(ocrCalls[0].args, ['--version']);
  const compressArgs = ocrCalls[1].args;
  assert.ok(compressArgs.includes('--optimize'));
  assert.equal(compressArgs[compressArgs.indexOf('--optimize') + 1], '3');
  assert.ok(compressArgs.includes('--skip-text'));
  assert.ok(compressArgs.includes('--jbig2-lossless'));
  assert.equal(compressArgs.includes('--jbig2-lossy'), false);
  assert.equal(compressArgs.includes('--jbig2-threshold'), false);

  const qpdfCalls = invocations.filter((c) => c.tool === 'qpdf');
  assert.equal(qpdfCalls.length, 2);
  assert.equal(qpdfCalls[0].args[0], '--linearize');
  assert.equal(qpdfCalls[1].args[0], '--check');
});

test('ocrmypdf 17.x omits removed --jbig2-lossless flag and never passes lossy JBIG2 flags', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());
  const calls: Array<{ binary: string; args: string[] }> = [];
  const runner: PdfCommandRunner = async (binary, args) => {
    calls.push({ binary, args });
    if (binary.endsWith('ocrmypdf')) {
      if (args.includes('--version')) {
        return { exitCode: 0, stdout: '17.14.2\n', stderr: '' };
      }
      const outputPath = args[args.length - 1];
      await writeFile(outputPath, makeFakePdfBuffer(1024));
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    if (binary.endsWith('qpdf')) {
      if (args[0] === '--check') {
        return { exitCode: 0, stdout: 'File is linearized\n', stderr: '' };
      }
      const outputPath = args[args.length - 1];
      await writeFile(outputPath, makeFakePdfBuffer(900));
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    throw new Error(`Unexpected binary ${binary}`);
  };

  const largePdf = makeFakePdfBuffer(PDF_COMPRESSION_THRESHOLD_BYTES + 1024);
  const result = await compressPdfBuffer(largePdf, {
    binaries: {
      qpdf: path.join(spy.dir, 'qpdf'),
      ocrmypdf: path.join(spy.dir, 'ocrmypdf'),
    },
    runCommand: runner,
  });

  assert.equal(result.mode, 'bw-ocr');
  assert.equal(result.linearized, true);

  const ocrRun = calls.find(
    (c) => c.binary.endsWith('ocrmypdf') && !c.args.includes('--version'),
  );
  assert.ok(ocrRun);
  assert.ok(ocrRun.args.includes('--optimize'));
  assert.equal(ocrRun.args[ocrRun.args.indexOf('--optimize') + 1], '3');
  assert.ok(ocrRun.args.includes('--skip-text'));
  assert.equal(ocrRun.args.includes('--jbig2-lossless'), false);
  assert.equal(ocrRun.args.includes('--jbig2-lossy'), false);
  assert.equal(ocrRun.args.includes('--jbig2-threshold'), false);
});

test('large PDFs (>= 2 MB) with color: true run Ghostscript /ebook + qpdf --linearize and never ocrmypdf', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());

  const largePdf = makeFakePdfBuffer(PDF_COMPRESSION_THRESHOLD_BYTES + 50_000);
  const result = await compressPdfBuffer(largePdf, {
    color: true,
    env: spy.envWithSpyPath(),
  });

  assert.equal(result.mode, 'color-gs');
  assert.equal(result.linearized, true);
  assert.equal(result.keptOriginal, false);

  const invocations = spy.getInvocations();
  assert.equal(
    invocations.some((c) => c.tool === 'ocrmypdf'),
    false,
  );

  const gsCalls = invocations.filter((c) => c.tool === 'gs');
  assert.equal(gsCalls.length, 1);
  assert.ok(gsCalls[0].args.includes('-sDEVICE=pdfwrite'));
  assert.ok(gsCalls[0].args.includes('-dCompatibilityLevel=1.4'));
  assert.ok(gsCalls[0].args.includes('-dPDFSETTINGS=/ebook'));
  assert.ok(gsCalls[0].args.includes('-dNOPAUSE'));
  assert.ok(gsCalls[0].args.includes('-dBATCH'));
  assert.ok(gsCalls[0].args.some((a) => a.startsWith('-sOutputFile=')));
});

test('keeps original when compressed >= original and original is already linearized', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());
  const original = makeFakePdfBuffer(PDF_COMPRESSION_THRESHOLD_BYTES + 4096);
  const runner: PdfCommandRunner = async (binary, args) => {
    if (binary.endsWith('ocrmypdf')) {
      if (args.includes('--version')) {
        return { exitCode: 0, stdout: '17.14.2\n', stderr: '' };
      }
      const outPath = args[args.length - 1];
      await writeFile(outPath, makeFakePdfBuffer(original.length + 10_000));
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    if (binary.endsWith('qpdf')) {
      if (args[0] === '--check') {
        return { exitCode: 0, stdout: 'File is linearized\n', stderr: '' };
      }
      const outPath = args[args.length - 1];
      await writeFile(outPath, makeFakePdfBuffer(original.length + 12_000));
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    throw new Error(`Unexpected binary ${binary}`);
  };

  const result = await compressPdfBuffer(original, {
    binaries: {
      qpdf: path.join(spy.dir, 'qpdf'),
      ocrmypdf: path.join(spy.dir, 'ocrmypdf'),
    },
    runCommand: runner,
  });

  assert.equal(result.keptOriginal, true);
  assert.equal(result.linearized, true);
  assert.equal(result.outputSizeBytes, original.length);
  assert.deepEqual(result.buffer, original);
});

test('when compressed >= original and original is not linearized, linearizes original and picks smaller linearized output', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());
  spy.setMode('larger');

  const inputSize = PDF_COMPRESSION_THRESHOLD_BYTES + 4096;
  const original = makeFakePdfBuffer(inputSize);
  let checkCount = 0;

  // Use real spy binaries via PATH, but verify via a deterministic runner for non-linearized input vs linearized outputs.
  const runner: PdfCommandRunner = async (binary, args) => {
    if (binary.endsWith('gs')) {
      const outArg = args.find((a) => a.startsWith('-sOutputFile='));
      assert.ok(outArg);
      await writeFile(
        outArg.slice('-sOutputFile='.length),
        makeFakePdfBuffer(inputSize + 50_000),
      );
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    if (binary.endsWith('qpdf')) {
      if (args[0] === '--check') {
        checkCount += 1;
        // First check is on compressedLinearizedPath? No, check on inputPath returns not linearized!
        const target = args[1];
        if (target.endsWith('input.pdf')) {
          return {
            exitCode: 0,
            stdout: 'File is not linearized\n',
            stderr: '',
          };
        }
        return { exitCode: 0, stdout: 'File is linearized\n', stderr: '' };
      }
      const inPath = args[1];
      const outPath = args[2];
      const inBuf = await readFile(inPath);
      const outLen = inPath.endsWith('input.pdf')
        ? inputSize + 128 // linearized original is slightly bigger than raw original, but much smaller than gs bloated output
        : inBuf.length + 500;
      await writeFile(outPath, makeFakePdfBuffer(outLen));
      return { exitCode: 0, stdout: '', stderr: '' };
    }
    throw new Error(`Unexpected binary ${binary}`);
  };

  const result = await compressPdfBuffer(original, {
    color: true,
    binaries: {
      qpdf: path.join(spy.dir, 'qpdf'),
      gs: path.join(spy.dir, 'gs'),
    },
    runCommand: runner,
  });

  assert.equal(result.keptOriginal, true);
  assert.equal(result.linearized, true);
  assert.equal(result.outputSizeBytes, inputSize + 128);
  assert.ok(checkCount >= 2);
});

test('rejects when qpdf --check fails or reports "File is not linearized" with exitCode 0', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());
  spy.setMode('fail-check');

  const smallPdf = createSyntheticPdf(1);
  await assert.rejects(
    () => compressPdfBuffer(smallPdf, { env: spy.envWithSpyPath() }),
    /linearized|qpdf --check/i,
  );

  const nonLinearRunner: PdfCommandRunner = async () => ({
    exitCode: 0,
    stdout: 'checking test.pdf\nFile is not linearized\n',
    stderr: '',
  });
  const checkRes = await checkPdfLinearized('/tmp/ignored.pdf', {
    qpdfBinary: path.join(spy.dir, 'qpdf'),
    runCommand: nonLinearRunner,
  });
  assert.equal(checkRes.valid, true);
  assert.equal(checkRes.linearized, false);

  await assert.rejects(
    () =>
      compressPdfBuffer(smallPdf, {
        binaries: { qpdf: path.join(spy.dir, 'qpdf') },
        runCommand: async (binary, args) => {
          if (args[0] === '--check') {
            return {
              exitCode: 0,
              stdout: 'File is not linearized\n',
              stderr: '',
            };
          }
          await writeFile(args[args.length - 1], smallPdf);
          return { exitCode: 0, stdout: '', stderr: '' };
        },
      }),
    /not linearized/i,
  );
});

test('cleans up temp directories on binary failure and rejects missing binaries cleanly', async (t) => {
  const spy = createPdfToolSpyDir();
  t.after(() => spy.cleanup());
  spy.setMode('fail');

  const beforeDirs = new Set(await listTempCompressionDirs());
  await assert.rejects(
    () =>
      compressPdfBuffer(createSyntheticPdf(1), {
        env: spy.envWithSpyPath(),
      }),
    /qpdf/i,
  );
  const afterDirs = await listTempCompressionDirs();
  assert.deepEqual(
    afterDirs.filter((d) => !beforeDirs.has(d)),
    [],
  );

  assert.throws(
    () =>
      resolvePdfBinary('qpdf', {
        override: '/nonexistent/path/to/qpdf-missing',
      }),
    /qpdf/i,
  );
});

test('real binaries (qpdf, ocrmypdf, gs) are installed and compress + linearize < 2 MB and >= 2 MB PDFs with qpdf --check passing', async (t) => {
  const tools = detectPdfTools();
  assert.ok(
    tools.qpdf,
    'Expected real qpdf binary on PATH or /opt/homebrew/bin',
  );
  assert.ok(
    tools.ocrmypdf,
    'Expected real ocrmypdf binary on PATH or /opt/homebrew/bin',
  );
  assert.ok(tools.gs, 'Expected real gs binary on PATH or /opt/homebrew/bin');
  assert.equal(tools.allAvailable, true);

  const workDir = await mkdtemp(path.join(tmpdir(), 'aptus-real-pdf-test-'));
  t.after(() => rm(workDir, { recursive: true, force: true }));

  // 1. Real < 2 MB PDF -> qpdf --linearize only
  const smallPdf = createSyntheticPdf({
    pageCount: 3,
    title: 'Real Small Answer Key Fixture',
  });
  assert.ok(smallPdf.length < PDF_COMPRESSION_THRESHOLD_BYTES);
  const smallInPath = path.join(workDir, 'small.pdf');
  await writeFile(smallInPath, smallPdf);

  const smallRes = await compressPdfFile(smallInPath);
  assert.equal(smallRes.mode, 'linearize-only');
  assert.equal(smallRes.linearized, true);
  assert.deepEqual(
    smallRes.commandsExecuted.map((c) => c.tool),
    ['qpdf', 'qpdf'],
  );

  const smallOutPath = path.join(workDir, 'small-out.pdf');
  await writeFile(smallOutPath, smallRes.buffer);
  const smallCheck = await execFileAsync(tools.qpdf, ['--check', smallOutPath]);
  assert.match(smallCheck.stdout, /\bFile is linearized\b/i);
  assert.doesNotMatch(smallCheck.stdout, /\bFile is not linearized\b/i);

  // 2. Real >= 2 MB PDF (color: true -> Ghostscript /ebook + qpdf --linearize)
  const largePdf = createSyntheticPdf({
    pageCount: 2,
    targetMinBytes: 2_200_000,
    title: 'Real Large Question Paper Fixture',
  });
  assert.ok(largePdf.length >= PDF_COMPRESSION_THRESHOLD_BYTES);

  const colorRes = await compressPdfBuffer(largePdf, { color: true });
  assert.equal(colorRes.mode, 'color-gs');
  assert.equal(colorRes.linearized, true);
  assert.equal(colorRes.keptOriginal, false);
  assert.ok(
    colorRes.outputSizeBytes < largePdf.length,
    `Expected color-gs output (${colorRes.outputSizeBytes}) < input (${largePdf.length})`,
  );

  const colorOutPath = path.join(workDir, 'color-out.pdf');
  await writeFile(colorOutPath, colorRes.buffer);
  const colorCheck = await execFileAsync(tools.qpdf, ['--check', colorOutPath]);
  assert.match(colorCheck.stdout, /\bFile is linearized\b/i);
  assert.doesNotMatch(colorCheck.stdout, /\bFile is not linearized\b/i);

  // 3. Real >= 2 MB PDF (color: false -> ocrmypdf --optimize 3 --skip-text + qpdf --linearize)
  const bwRes = await compressPdfBuffer(largePdf, { color: false });
  assert.equal(bwRes.mode, 'bw-ocr');
  assert.equal(bwRes.linearized, true);
  assert.ok(
    bwRes.outputSizeBytes < largePdf.length,
    `Expected bw-ocr output (${bwRes.outputSizeBytes}) < input (${largePdf.length})`,
  );
  for (const cmd of bwRes.commandsExecuted) {
    assert.equal(cmd.args.includes('--jbig2-lossy'), false);
    assert.equal(cmd.args.includes('--jbig2-threshold'), false);
  }

  const bwOutPath = path.join(workDir, 'bw-out.pdf');
  await writeFile(bwOutPath, bwRes.buffer);
  const bwCheck = await execFileAsync(tools.qpdf, ['--check', bwOutPath]);
  assert.match(bwCheck.stdout, /\bFile is linearized\b/i);
  assert.doesNotMatch(bwCheck.stdout, /\bFile is not linearized\b/i);
});

test('paper import optimization keeps the smallest validated candidate and checks page count', async () => {
  const calls: string[][] = [];
  let candidatePageCount = '2';
  const runner: PdfCommandRunner = async (_binary, args) => {
    calls.push(args);
    if (args[0] === '--check') {
      return { exitCode: 0, stdout: 'File is linearized\n', stderr: '' };
    }
    if (args[0] === '--show-npages') {
      return {
        exitCode: 0,
        stdout: args[1].endsWith('optimized.pdf') ? candidatePageCount : '2',
        stderr: '',
      };
    }
    assert.equal(args[0], '--linearize');
    const optimized = args.includes('--recompress-flate');
    await writeFile(args.at(-1)!, makeFakePdfBuffer(optimized ? 500 : 900));
    return { exitCode: 0, stdout: '', stderr: '' };
  };

  const result = await optimizePaperPdfBuffer(makeFakePdfBuffer(1024), {
    runCommand: runner,
    binaries: { qpdf: process.execPath },
  });

  assert.equal(result.outputSizeBytes, 500);
  assert.equal(result.mode, 'lossless-qpdf');
  assert.equal(calls.filter((args) => args[0] === '--show-npages').length, 2);

  candidatePageCount = '1';
  const fallback = await optimizePaperPdfBuffer(makeFakePdfBuffer(1024), {
    runCommand: runner,
    binaries: { qpdf: process.execPath },
  });
  assert.equal(fallback.outputSizeBytes, 900);
  assert.equal(fallback.mode, 'linearize-only');
});
