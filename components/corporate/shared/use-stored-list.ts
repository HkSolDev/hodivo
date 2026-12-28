'use client';

// Browser-only string list stored in localStorage and kept in sync across tabs.
import { useCallback, useSyncExternalStore } from 'react';

const EMPTY = '[]';

function parseList(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

export function useStoredList(key: string, maxItems = 500) {
  const eventName = `${key}:change`;

  const subscribe = useCallback(
    (changed: () => void) => {
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === key) changed();
      };
      window.addEventListener(eventName, changed);
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(eventName, changed);
        window.removeEventListener('storage', onStorage);
      };
    },
    [key, eventName],
  );

  const read = useCallback(() => {
    try {
      return localStorage.getItem(key) ?? EMPTY;
    } catch {
      return EMPTY;
    }
  }, [key]);

  const items = parseList(useSyncExternalStore(subscribe, read, () => EMPTY));

  const write = useCallback(
    (next: string[]) => {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        return false;
      }
      window.dispatchEvent(new Event(eventName));
      return true;
    },
    [key, eventName],
  );

  const remove = useCallback(
    (entries: string[]) =>
      write(parseList(read()).filter((item) => !entries.includes(item))),
    [read, write],
  );

  const toggle = useCallback(
    (entry: string) => {
      const current = parseList(read());
      const next = current.includes(entry)
        ? current.filter((item) => item !== entry)
        : [...current, entry].slice(-maxItems);
      return write(next);
    },
    [maxItems, read, write],
  );

  return { items, toggle, remove };
}
