import React, { type ReactNode } from 'react';
import styles from './advertise.module.css';

export function PaymentAlert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className={styles.paymentAlert}>
      <svg
        className={styles.alertIcon}
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="8"
          cy="8"
          r="6.25"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M8 4.75V8.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="8" cy="11.25" r="0.85" fill="currentColor" />
      </svg>
      <span>{children}</span>
    </div>
  );
}
