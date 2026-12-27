'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { rememberSignInReturn } from '../../../frontend/google-sign-in';

export function CorporateSignInLink({
  className,
  ariaLabel,
  children,
}: {
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href="/sign-in"
      className={className}
      aria-label={ariaLabel}
      onClick={() => rememberSignInReturn()}
    >
      {children}
    </Link>
  );
}
