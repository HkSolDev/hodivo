export function isLiveSite(
  hostname: string,
  nodeEnv = process.env.NODE_ENV,
): boolean {
  return nodeEnv === 'production' && hostname === 'hodivo.app';
}
