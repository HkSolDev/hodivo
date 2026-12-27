'use client';

import { useEffect, useId, useState } from 'react';

interface InterestPrefs {
  government: boolean;
  corporate: boolean;
}

function readPrefs(value: unknown): InterestPrefs | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.government !== 'boolean' ||
    typeof record.corporate !== 'boolean'
  ) {
    return null;
  }
  return { government: record.government, corporate: record.corporate };
}

function readError(value: unknown, fallback: string): string {
  if (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'string'
  ) {
    return value.error;
  }
  return fallback;
}

export function EmailInterests() {
  const headingId = useId();
  const [prefs, setPrefs] = useState<InterestPrefs>({
    government: false,
    corporate: false,
  });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch('/api/interests', {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        });
        const data: unknown = await response.json().catch(() => null);
        if (!active) return;
        if (!response.ok) {
          setError(
            readError(data, 'Could not load your email choices. Please retry.'),
          );
          return;
        }
        const parsed = readPrefs(data);
        if (!parsed) {
          setError('Could not load your email choices. Please retry.');
          return;
        }
        setPrefs(parsed);
        setLoaded(true);
      } catch {
        if (!active) return;
        setError('Could not load your email choices. Please retry.');
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const update = async (key: keyof InterestPrefs, checked: boolean) => {
    const previous = prefs;
    const next = { ...prefs, [key]: checked };
    setPrefs(next);
    setError(null);
    setSaving(true);
    try {
      const response = await fetch('/api/interests', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(next),
        signal: AbortSignal.timeout(10000),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setPrefs(previous);
        setError(
          readError(
            data,
            'Could not save your email choices. Please try again.',
          ),
        );
        return;
      }
      const parsed = readPrefs(data);
      if (!parsed) {
        setPrefs(previous);
        setError('Could not save your email choices. Please try again.');
        return;
      }
      setPrefs(parsed);
    } catch {
      setPrefs(previous);
      setError('Could not save your email choices. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel" aria-labelledby={headingId}>
      <div className="section-heading">
        <p className="eyebrow">EMAILS</p>
        <h2 id={headingId}>Email me about</h2>
      </div>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={prefs.government}
          disabled={!loaded || saving}
          onChange={(event) => void update('government', event.target.checked)}
        />
        Government jobs and exams
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={prefs.corporate}
          disabled={!loaded || saving}
          onChange={(event) => void update('corporate', event.target.checked)}
        />
        Corporate jobs
      </label>
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
    </section>
  );
}
