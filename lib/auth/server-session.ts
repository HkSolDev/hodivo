/**
 * Asks the API who is signed in, on behalf of the visitor who sent `incoming`.
 * Server only. Every server-side sign-in check must go through here.
 *
 * Why the visitor's address is passed on: this call leaves our website server,
 * so without it the API sees one address for everybody. All visitors then share
 * one limit of 120 checks a minute, and past it signed-in people look signed
 * out. Cloudflare sets cf-connecting-ip and overwrites any value a visitor
 * sends. See docs/RATE_LIMIT_PLAN.md.
 */
export function fetchSession(
  incoming: { get(name: string): string | null },
  {
    backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081',
    fetchImpl = fetch,
  }: { backendUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<Response> {
  const sent: Record<string, string> = {};
  for (const name of ['cookie', 'cf-connecting-ip']) {
    const value = incoming.get(name);
    if (value) sent[name] = value;
  }
  return fetchImpl(`${backendUrl}/api/auth/get-session`, {
    headers: sent,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
}

/**
 * True only for a confirmed signed-in user. Any doubt, including an API error
 * or a reached limit, counts as signed out so private content stays hidden.
 */
export async function hasSession(incoming: {
  get(name: string): string | null;
}): Promise<boolean> {
  if (!incoming.get('cookie')) return false;
  try {
    const response = await fetchSession(incoming);
    if (!response.ok) return false;
    const body = (await response.json()) as {
      user?: { id?: unknown } | null;
    } | null;
    return typeof body?.user?.id === 'string';
  } catch {
    return false;
  }
}
