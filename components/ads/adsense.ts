export const ADSENSE_PUBLISHER_ID = 'ca-pub-5030362193091967';

export function isAdSenseServingEnabled(
  hostname: string,
  nodeEnv = process.env.NODE_ENV,
): boolean {
  return nodeEnv === 'production' && hostname === 'hodivo.app';
}
