import Link from 'next/link';
import styles from './footer.module.css';

type SocialPlatform = 'youtube' | 'x' | 'instagram';

type FooterItem = {
  href: string;
  label: string;
  external?: boolean;
  prefetch?: false;
  platform?: SocialPlatform;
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
    ],
  },
  {
    id: 'prep',
    title: 'Exam tools',
    items: [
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
      { href: '/how-it-works', label: 'How Hodivo works' },
      { href: '/', label: 'Latest job alerts' },
      { href: '/jobs/diploma', label: 'Diploma jobs' },
      { href: '/jobs/postgraduate', label: 'Postgraduate jobs' },
    ],
  },
  {
    id: 'connect',
    title: 'Connect',
    items: [
      {
        href: 'https://www.youtube.com/@Hodivo',
        label: 'YouTube',
        external: true,
        platform: 'youtube',
      },
      {
        href: 'https://x.com/HodivoApp',
        label: 'X',
        external: true,
        platform: 'x',
      },
      {
        href: 'https://www.instagram.com/hodivo.app/',
        label: 'Instagram',
        external: true,
        platform: 'instagram',
      },
      {
        href: 'https://whatsapp.com/channel/0029Vb9zB6RA2pLFvJbVpY3w',
        label: 'WhatsApp',
        external: true,
      },
      {
        href: 'https://t.me/HodivoJobAlerts',
        label: 'Telegram',
        external: true,
      },
    ],
  },
];

function SocialIcon({ platform }: { platform: SocialPlatform }) {
  return (
    <svg
      className={styles.socialIcon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {platform === 'youtube' && (
        <>
          <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
          <path d="m10 9.5 5 2.5-5 2.5z" fill="currentColor" stroke="none" />
        </>
      )}
      {platform === 'x' && (
        <path
          d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
          fill="currentColor"
          stroke="none"
        />
      )}
      {platform === 'instagram' && (
        <>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  );
}

function FooterLinkItem({ item }: { item: FooterItem }) {
  const content = (
    <>
      {item.platform && <SocialIcon platform={item.platform} />}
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
            <span>Indian government jobs &amp; preparation tools.</span>
          </div>
          <span>hodivo.app · India</span>
        </div>
      </div>
    </footer>
  );
}
