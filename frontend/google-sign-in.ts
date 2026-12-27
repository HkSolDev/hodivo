const FAILED_SIGN_IN = 'Sign-in could not be completed. Please try again.';

export const PENDING_APPLY_STORAGE_KEY = 'hodivo:pending-apply';
export const GUEST_APPLY_STORAGE_KEY = 'hodivo:apply-guest';
const SIGN_IN_RETURN_KEY = 'hodivo:sign-in-return';

export function rememberSignInReturn(
  path = location.pathname + location.search,
): void {
  try {
    sessionStorage.setItem(SIGN_IN_RETURN_KEY, path);
  } catch {
    // Sign-in still works when browser storage is unavailable.
  }
}

export async function signInAndReturnToResource(path?: string): Promise<void> {
  rememberSignInReturn(path);
  try {
    await startGoogleSignIn();
  } catch (error) {
    takeResourceReturnPath();
    throw error;
  }
}

export function takeResourceReturnPath(): string | null {
  try {
    const path = sessionStorage.getItem(SIGN_IN_RETURN_KEY);
    sessionStorage.removeItem(SIGN_IN_RETURN_KEY);
    if (path === null || !isSafeReturnPath(path)) return null;
    const target = new URL(path, location.origin);
    if (target.origin !== location.origin) return null;
    if (
      !/^\/(?:advertise(?:\/new)?\/?$|(?:papers|exam-updates|results|corporate)\/)/.test(
        target.pathname,
      )
    ) {
      return null;
    }
    return target.pathname + target.search;
  } catch {
    return null;
  }
}

export interface PendingApplyIntent {
  jobId: string;
  returnPath: string;
}

export function isGuestApplyPreferred(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(GUEST_APPLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberGuestApply(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(GUEST_APPLY_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSafeReturnPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('\\')
  );
}

export function savePendingApplyIntent(
  jobId: string,
  returnPath: string,
): void {
  if (typeof window === 'undefined' || !isSafeReturnPath(returnPath)) return;
  try {
    window.sessionStorage.setItem(
      PENDING_APPLY_STORAGE_KEY,
      JSON.stringify({ jobId, returnPath }),
    );
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function readPendingApplyIntent(): PendingApplyIntent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_APPLY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      typeof parsed.jobId !== 'string' ||
      !parsed.jobId ||
      !isSafeReturnPath(parsed.returnPath)
    ) {
      return null;
    }
    return { jobId: parsed.jobId, returnPath: parsed.returnPath };
  } catch {
    return null;
  }
}

export function clearPendingApplyIntent(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_APPLY_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export async function startGoogleSignIn(): Promise<void> {
  let response: Response;
  try {
    response = await fetch('/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google' }),
      credentials: 'same-origin',
      signal: AbortSignal.timeout(15000),
    });
  } catch (networkError) {
    if (
      networkError instanceof DOMException &&
      networkError.name === 'TimeoutError'
    ) {
      throw new Error(
        'The sign-in request took too long. Check your connection and try again.',
      );
    }
    throw new Error(
      'Couldn’t reach Hodivo. Check your connection and try again.',
    );
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      isRecord(data) && typeof data.error === 'string'
        ? data.error
        : FAILED_SIGN_IN;
    throw new Error(message);
  }

  if (!isRecord(data) || typeof data.url !== 'string') {
    throw new Error(FAILED_SIGN_IN);
  }

  let target: URL;
  try {
    target = new URL(data.url);
  } catch {
    throw new Error(FAILED_SIGN_IN);
  }

  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    throw new Error(FAILED_SIGN_IN);
  }

  window.location.assign(target.href);
}
