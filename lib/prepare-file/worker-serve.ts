// The worker side of worker-pool: one job in, its result or error out.
export function serve<Job, Result>(task: (job: Job) => Promise<Result>) {
  self.onmessage = async ({ data }: MessageEvent<Job>) => {
    try {
      self.postMessage({ result: await task(data) });
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
  };
}
