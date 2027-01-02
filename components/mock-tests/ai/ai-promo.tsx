'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PROMO_DELAY_MS, promoAllowed } from './promo-rules';
import styles from './ai.module.css';

const CLOSED_KEY = 'hodivo:ai-tutor-promo';
const ARRIVED_KEY = 'hodivo:ai-tutor-arrived';

/** How long until the visitor has been here long enough. Null once closed. */
function wait() {
  try {
    if (localStorage.getItem(CLOSED_KEY)) return null;
    const arrived = Number(sessionStorage.getItem(ARRIVED_KEY)) || Date.now();
    sessionStorage.setItem(ARRIVED_KEY, String(arrived));
    return Math.max(0, arrived + PROMO_DELAY_MS - Date.now());
  } catch {
    // Without storage it could not stay closed, so leave people alone.
    return null;
  }
}

/** A temporary popover telling visitors that the AI tutor exists. */
export function AiPromo() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  const allowed = promoAllowed(pathname);

  useEffect(() => {
    const delay = wait();
    if (delay === null) return;
    const timer = setTimeout(() => setShow(true), delay);
    return () => clearTimeout(timer);
  }, []);

  if (!show || !allowed) return null;

  function close() {
    setShow(false);
    try {
      localStorage.setItem(CLOSED_KEY, 'closed');
    } catch {
      // It stays closed for this visit.
    }
  }

  return (
    <aside className={styles.promo} aria-label="New: AI tutor">
      <div>
        <strong>
          Got one wrong? See why. <span className="badge">New</span>
        </strong>
        <p>
          After a mock test, tap “Explain this”: a picture you can imagine, then
          small steps. Still stuck? Ask your own question.
        </p>
        <Link href="/mock-tests" onClick={close}>
          Try a mock test
        </Link>
      </div>
      <button
        type="button"
        className={styles.close}
        aria-label="Close notice"
        onClick={close}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </aside>
  );
}
