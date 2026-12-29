import { fetchSession } from '../auth/server-session';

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

type IncomingHeaders = { get(name: string): string | null };

/**
 * Reads the incoming request headers for optional email prefill, returning
 * `null` only when called directly outside a Next.js request scope (e.g. unit
 * tests).
 */
export async function readOptionalHeaders(
  readHeaders: () => Promise<IncomingHeaders>,
): Promise<IncomingHeaders | null> {
  try {
    return await readHeaders();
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
 * the incoming request's cookie. Returns `undefined` on any failure so optional
 * checkout prefill never blocks page rendering.
 */
export async function fetchSignedInEmail(
  incoming: IncomingHeaders | null,
  backendUrl?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | undefined> {
  if (!incoming?.get('cookie')) return undefined;
  try {
    const response = await fetchSession(incoming, { backendUrl, fetchImpl });
    if (!response.ok) return undefined;
    return extractSessionEmail(await response.json());
  } catch {
    // Optional prefill must never break page rendering.
    return undefined;
  }
}
