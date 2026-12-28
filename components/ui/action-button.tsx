import Link from 'next/link';
import type { ReactNode } from 'react';

// The site's own button look, so every main action matches.
type Props = {
  variant?: 'primary' | 'secondary';
  children: ReactNode;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

export function ActionButton({
  variant = 'primary',
  children,
  ...props
}: Props) {
  const className = `button button-${variant} button-auto`;
  return props.href !== undefined ? (
    <Link className={className} href={props.href}>
      {children}
    </Link>
  ) : (
    <button type="button" className={className} onClick={props.onClick}>
      {children}
    </button>
  );
}
