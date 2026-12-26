/**
 * Extracts and trims the signed-in user's email from a `/api/auth/get-session`
 * payload, returning `undefined` when missing or blank.
 */
export function extractSessionEmail(session: unknown): string | undefined {
  if (!session || typeof session !== 'object' || !('user' in session)) {
    return undefined;
  }
  const { user } = session;
  if (!user || typeof user !== 'object' || !('email' in user)) {
    return undefined;
  }
  if (typeof user.email !== 'string') {
    return undefined;
  }
  const email = user.email.trim();
  return email.length > 0 ? email : undefined;
}

/**
 * Reads the incoming Cookie header for optional email prefill, returning `null`
 * only when called directly outside a Next.js request scope (e.g. unit tests).
 */
export async function readOptionalCookie(
  readHeaders: () => Promise<{ get(name: string): string | null }>,
): Promise<string | null> {
  try {
    return (await readHeaders()).get('cookie');
  } catch (error) {
    if (
      error instanceof Error &&
      /outside a request scope/i.test(error.message)
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * Fetches the signed-in user's email from the backend session endpoint using
 * the incoming request cookie. Returns `undefined` on any failure so optional
 * checkout prefill never blocks page rendering.
 */
export async function fetchSignedInEmail(
  cookie: string | null,
  backendUrl?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | undefined> {
  if (!cookie) return undefined;
  try {
    const baseUrl =
      backendUrl ??
      (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081');
    const response = await fetchImpl(`${baseUrl}/api/auth/get-session`, {
      headers: { cookie },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return undefined;
    return extractSessionEmail(await response.json());
  } catch {
    // Optional prefill must never break page rendering.
    return undefined;
  }
}
