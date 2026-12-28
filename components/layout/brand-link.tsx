'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

// The logo goes to the home of the section you are in: corporate pages must not
// drop people onto the government job list.
export function BrandLink({ children }: { children: React.ReactNode }) {
  const corporate = usePathname()?.startsWith('/corporate');
  return (
    <Link
      href={corporate ? '/corporate/jobs' : '/'}
      className="brand"
      aria-label={corporate ? 'Hodivo corporate jobs' : 'Hodivo home'}
    >
      {children}
    </Link>
  );
}
