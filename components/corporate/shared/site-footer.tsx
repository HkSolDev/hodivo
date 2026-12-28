'use client';

// The normal footer is about Indian government jobs, which the owner does not
// want on the worldwide corporate pages.
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function SiteFooter({ children }: { children: React.ReactNode }) {
  if (!usePathname()?.startsWith('/corporate')) return children;
  return (
    <footer id="site-footer" tabIndex={-1} className="corp-footer">
      <div className="page-width corp-footer-inner">
        <span>Hodivo · Corporate jobs</span>
        <nav aria-label="About and legal" className="corp-footer-nav">
          <Link href="/about">About</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
