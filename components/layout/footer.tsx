import React from 'react';
import {
  COMMUNITY_PLATFORMS,
  type CommunityPlatformId,
} from '../../frontend/community-links';
import Link from 'next/link';
import { SocialIcon } from '../community/social-icon';
import styles from './footer.module.css';

type FooterItem = {
  href: string;
  label: string;
  external?: boolean;
  prefetch?: false;
  platform?: CommunityPlatformId;
};

type FooterColumn = {
  id: string;
  title: string;
  items: readonly FooterItem[];
};

const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    id: 'jobs',
    title: 'Explore jobs',
    items: [
      { href: '/jobs', label: 'Jobs directory' },
      { href: '/jobs/closed', label: 'Closed jobs archive' },
      { href: '/jobs/graduate', label: 'Graduate jobs' },
      { href: '/jobs/12th-pass', label: '12th pass jobs' },
      { href: '/jobs/10th-pass', label: '10th pass jobs' },
      { href: '/corporate/jobs', label: 'Corporate jobs' },
    ],
  },
  {
    id: 'prep',
    title: 'Exam tools',
    items: [
      { href: '/prepare/government', label: 'Government exam preparation' },
      { href: '/corporate/prepare', label: 'Corporate job preparation' },
      { href: '/papers', label: 'Previous year papers' },
      { href: '/typing', label: 'Typing practice' },
      { href: '/typing/exam', label: 'Typing exam simulation' },
      { href: '/typing/leaderboard', label: 'Typing leaderboard' },
      { href: '/typing/progress', label: 'Typing progress' },
      { href: '/tools/prepare-file', label: 'Resize files', prefetch: false },
    ],
  },
  {
    id: 'guide',
    title: 'Guide',
    items: [
      { href: '/advertise', label: 'Advertise on Hodivo' },
      { href: '/', label: 'Latest job alerts' },
      { href: '/jobs/diploma', label: 'Diploma jobs' },
      { href: '/jobs/postgraduate', label: 'Postgraduate jobs' },
    ],
  },
  {
    id: 'connect',
    title: 'Connect',
    items: COMMUNITY_PLATFORMS.map(({ href, label, platform }) => ({
      href,
      label,
      external: true,
      platform,
    })),
  },
];

function FooterLinkItem({ item }: { item: FooterItem }) {
  const content = (
    <>
      {item.platform && (
        <SocialIcon platform={item.platform} className={styles.socialIcon} />
      )}
      <span>{item.label}</span>
    </>
  );

  if (item.external) {
    return (
      <a
        href={item.href}
        className={styles.link}
        target="_blank"
        rel="me noopener noreferrer"
      >
        {content}
      </a>
    );
  }

  return (
    <Link href={item.href} className={styles.link} prefetch={item.prefetch}>
      {content}
    </Link>
  );
}

export function Footer() {
  return (
    <footer
      id="site-footer"
      tabIndex={-1}
      className={`site-footer ${styles.footer}`}
    >
      <div className="page-width">
        <p className={styles.notice}>
          Check the recruitment notice before applying. Always verify age
          cutoffs, category rules, and corrigenda directly on the official board
          website. As an Amazon Associate, Hodivo earns from qualifying
          purchases.
        </p>

        <nav className={styles.directory} aria-label="Footer navigation">
          {FOOTER_COLUMNS.map((column) => (
            <div key={column.id} aria-labelledby={`footer-col-${column.id}`}>
              <p id={`footer-col-${column.id}`} className={styles.groupTitle}>
                {column.title}
              </p>
              <ul className={styles.linkList}>
                {column.items.map((item) => (
                  <li key={item.href}>
                    <FooterLinkItem item={item} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className={styles.bottomBar}>
          <div className={styles.brandMeta}>
            <Link href="/" className={styles.wordmark}>
              Hodivo
              <span className="brand-dot" aria-hidden="true" />
            </Link>
            <span>Government &amp; corporate jobs, preparation and tools.</span>
          </div>
          <div className={styles.brandMeta}>
            <FooterLinkItem item={{ href: '/about', label: 'About' }} />
            <FooterLinkItem item={{ href: '/contact', label: 'Contact' }} />
            <FooterLinkItem item={{ href: '/privacy', label: 'Privacy' }} />
            <FooterLinkItem
              item={{ href: '/privacy#analytics', label: 'Cookie choice' }}
            />
            <FooterLinkItem item={{ href: '/terms', label: 'Terms' }} />
            <FooterLinkItem
              item={{ href: '/terms#advertising', label: 'Advertising policy' }}
            />
            <span>hodivo.app · India</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
