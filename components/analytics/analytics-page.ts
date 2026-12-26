const PRIVATE_PATHS = [
  '/admin',
  '/advertise/my-ads',
  '/auth',
  '/profile',
  '/results',
  '/saved',
  '/sign-in',
];

export function isMeasuredPath(pathname: string): boolean {
  return !PRIVATE_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

export function externalReferrer(referrer: string, siteOrigin: string): string {
  try {
    const { origin, protocol } = new URL(referrer);
    return protocol.startsWith('http') && origin !== siteOrigin
      ? `${origin}/`
      : '';
  } catch {
    return '';
  }
}
