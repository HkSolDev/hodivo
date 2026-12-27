'use client';

// "Hide" is the person's own choice, kept only in this browser. The card itself
// is rendered on the server and passed in, so search engines still read it.
import { useSyncExternalStore } from 'react';
import { Icon } from '../shared/icons';

const KEY = 'hodivo_corp_hidden';
const EVENT = 'hodivo-corp-hidden';

const stored = () => {
  try {
    return localStorage.getItem(KEY) ?? '[]';
  } catch {
    return '[]';
  }
};
const parse = (text: string): string[] => {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
};
const subscribe = (changed: () => void) => {
  window.addEventListener(EVENT, changed);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(EVENT, changed);
    window.removeEventListener('storage', changed);
  };
};

export function HideableCard({
  cardKey,
  title,
  save,
  children,
}: {
  cardKey: string;
  title: string;
  save: React.ReactNode;
  children: React.ReactNode;
}) {
  const hidden = parse(useSyncExternalStore(subscribe, stored, () => '[]'));
  const isHidden = hidden.includes(cardKey);
  const toggle = () => {
    const next = isHidden
      ? hidden.filter((key) => key !== cardKey)
      : [...hidden, cardKey].slice(-500);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      return;
    }
    window.dispatchEvent(new Event(EVENT));
  };

  if (isHidden) {
    return (
      <div className="corp-card corp-card-hidden">
        <span className="corp-muted">Hidden: {title}</span>
        <button type="button" className="corp-hide corp-undo" onClick={toggle}>
          Undo
        </button>
      </div>
    );
  }
  return (
    <article className="corp-card corp-job-card">
      <div className="corp-card-body">{children}</div>
      <div className="corp-card-actions">
        {save}
        <button
          type="button"
          className="corp-hide"
          aria-label={`Hide ${title}`}
          title="Hide job"
          onClick={toggle}
        >
          <Icon name="eyeOff" />
        </button>
      </div>
    </article>
  );
}
