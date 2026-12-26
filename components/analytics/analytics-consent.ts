export type AnalyticsConsent = 'granted' | 'denied' | 'unset';

const STORAGE_KEY = 'hodivo-analytics-consent';
const listeners = new Set<() => void>();
let unsavedConsent: AnalyticsConsent = 'unset';

export function readAnalyticsConsent(): AnalyticsConsent {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'granted' || value === 'denied' ? value : unsavedConsent;
  } catch {
    return unsavedConsent;
  }
}

export function saveAnalyticsConsent(consent: 'granted' | 'denied'): void {
  unsavedConsent = consent;
  try {
    window.localStorage.setItem(STORAGE_KEY, consent);
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeAnalyticsConsent(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
