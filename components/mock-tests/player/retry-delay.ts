export function retryDelay(failures: number, status?: number) {
  if (status !== undefined && status < 500 && ![408, 429].includes(status))
    return null;
  return Math.min(8000, 1000 * 2 ** failures);
}
