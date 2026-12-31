// The corner-finding model (1.7 MB), fetched quietly from our own site.
import { vendorRoot } from './vendor';

type Connection = {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
};

export function goodConnection(connection: Connection | undefined) {
  // Only Chrome-based browsers report this, and their speed is a rough guess.
  if (!connection) return true;
  const { saveData, effectiveType = '4g', downlink = 10 } = connection;
  return !saveData && effectiveType === '4g' && downlink >= 1;
}

let model: ArrayBuffer | undefined;
let request: Promise<void> | undefined;

/** The model if it has arrived; auto-crop uses edge detection until then. */
export const loadedModel = () => model;

export function prefetchModel() {
  const { connection } = navigator as Navigator & { connection?: Connection };
  if (request || !goodConnection(connection)) return;
  // Browsers keep this file for a year. A new model needs a new folder or file
  // name, or returning visitors keep the old one.
  request = fetch(`${vendorRoot}/scanic-ml/doccornernet_lean.bin`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      model = await response.arrayBuffer();
    })
    .catch((error) => {
      // Edge detection still works; try again with the next photos.
      console.warn('Could not fetch the auto-crop model.', error);
      request = undefined;
    });
}

/** Starts the download once the page has loaded and the browser has a moment. */
export function prefetchWhenIdle() {
  let timer = 0;
  const later = () => {
    // Safari has no requestIdleCallback.
    if (window.requestIdleCallback) window.requestIdleCallback(prefetchModel);
    else timer = window.setTimeout(prefetchModel, 1000);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
  return () => {
    window.removeEventListener('load', later);
    window.clearTimeout(timer);
  };
}
