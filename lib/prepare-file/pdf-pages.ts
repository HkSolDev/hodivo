// Draws every page of a prepared PDF as a picture, so it can be looked at.
import { jpegBlob, makeCanvas } from './canvas';
import { loadVendorScript, vendorRoot } from './vendor';
import './pdf';

export async function renderPdfPages(pdf: Blob, signal: AbortSignal) {
  await loadVendorScript('pdfjs/pdf.min.js');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${vendorRoot}/pdfjs/pdf.worker.min.js`;
  const data = await pdf.arrayBuffer();
  signal.throwIfAborted();
  const task = window.pdfjsLib.getDocument({ data, isEvalSupported: false });
  try {
    const document = await task.promise;
    const pages: Blob[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      signal.throwIfAborted();
      const page = await document.getPage(number);
      // Twice the page's own size for zooming, within what phones can draw.
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2, Math.sqrt(8e6 / (base.width * base.height)));
      const viewport = page.getViewport({ scale });
      const { canvas, context } = makeCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      const render = page.render({ canvasContext: context, viewport });
      const stop = () => render.cancel();
      signal.addEventListener('abort', stop, { once: true });
      await render.promise;
      signal.removeEventListener('abort', stop);
      pages.push(await jpegBlob(canvas, 0.95));
      canvas.width = 0;
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
