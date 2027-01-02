'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MyAdsLink } from './my-ads-link';
import { useAiUsage } from '../profile/use-ai-usage';

export function AccountMenu({
  name,
  image,
  loading,
  onSignOut,
  errorId,
  isOperator = false,
}: {
  name: string;
  image?: string | null;
  loading: boolean;
  onSignOut: () => void;
  errorId?: string;
  isOperator?: boolean;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  // Asked only when the menu opens, not on every page.
  const [opened, setOpened] = useState(false);
  const usage = useAiUsage(opened);
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase();
  // Remembers which picture failed, so a new one is still tried.
  const [broken, setBroken] = useState<string | null>(null);
  const letters = initials || (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
    </svg>
  );
  const avatar =
    image && image !== broken ? (
      // Already small, from Google; no referrer so it learns no page address.
      <img
        className="account-photo"
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(image)}
      />
    ) : (
      letters
    );

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !disclosure.current?.contains(event.target)
      ) {
        disclosure.current?.removeAttribute('open');
      }
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);

  return (
    <details
      className="account-menu"
      ref={disclosure}
      onToggle={(event) => setOpened(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          disclosure.current?.removeAttribute('open');
          disclosure.current?.querySelector('summary')?.focus();
        }
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          disclosure.current?.removeAttribute('open');
        }
      }}
    >
      <summary className="account-avatar" aria-label="Your account">
        <span aria-hidden="true">{avatar}</span>
      </summary>
      <div className="account-popover">
        <div className="account-identity">
          <div>
            <span className="small muted">User name</span>
            <p className="account-name">{name || 'Your account'}</p>
          </div>
        </div>
        <Link
          href="/profile"
          onClick={() => disclosure.current?.removeAttribute('open')}
        >
          Your profile
        </Link>
        <Link
          href="/profile/mock-test-history"
          prefetch={false}
          onClick={() => disclosure.current?.removeAttribute('open')}
        >
          Mock test history
        </Link>
        <Link
          href="/saved"
          onClick={() => disclosure.current?.removeAttribute('open')}
        >
          Saved jobs
        </Link>
        {usage && (
          <Link
            href="/profile#ai-tutor"
            onClick={() => disclosure.current?.removeAttribute('open')}
          >
            AI chat: {usage.left} of {usage.perDay} left
          </Link>
        )}
        <MyAdsLink
          onClick={() => disclosure.current?.removeAttribute('open')}
        />
        <Link
          href="/sign-in"
          onClick={() => disclosure.current?.removeAttribute('open')}
        >
          Sign-in &amp; security
        </Link>
        {isOperator && (
          <Link
            href="/admin/review"
            onClick={() => disclosure.current?.removeAttribute('open')}
          >
            Review jobs
          </Link>
        )}
        <button
          id="sign-out"
          type="button"
          disabled={loading}
          onClick={onSignOut}
          aria-describedby={errorId}
          aria-busy={loading}
        >
          {loading ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </details>
  );
}
