// The worker side: one photo in, one result out. Stopping is done by terminating.
import { shrink, type ShrinkJob } from './shrink';

self.onmessage = async ({ data }: MessageEvent<ShrinkJob>) => {
  try {
    self.postMessage({
      result: await shrink(data, new AbortController().signal),
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
