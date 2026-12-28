'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import React, {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

interface NavModeItem {
  readonly href: string;
  readonly label: string;
  readonly description: string;
}

const TYPING_MODES: readonly NavModeItem[] = [
  {
    href: '/typing',
    label: 'Practice Mode',
    description: 'Timed 1m, 2m, 3m speed & accuracy practice',
  },
  {
    href: '/typing/exam',
    label: 'Exam Mode',
    description: 'Official SSC / Govt benchmark simulation',
  },
  {
    href: '/typing/leaderboard',
    label: 'Leaderboard',
    description: 'Top speed and accuracy rankings per passage',
  },
  {
    href: '/typing/progress',
    label: 'Progress',
    description: 'Your past passages, speeds, and exam validity',
  },
];

export const PAPER_MODES: readonly NavModeItem[] = [
  {
    href: '/papers',
    label: 'Previous Year Papers',
    description: 'Official question papers & answer keys',
  },
  {
    href: '/mock-tests',
    label: 'Mock Tests',
    description: 'Interactive practice sets with instant review',
  },
];

function isTypingModeActive(pathname: string, modeHref: string): boolean {
  if (modeHref === '/typing/exam') return pathname.startsWith('/typing/exam');
  if (modeHref === '/typing/leaderboard') {
    return pathname.startsWith('/typing/leaderboard');
  }
  if (modeHref === '/typing/progress') {
    return pathname.startsWith('/typing/progress');
  }
  return (
    pathname === '/typing' ||
    (pathname.startsWith('/typing/') &&
      !pathname.startsWith('/typing/exam') &&
      !pathname.startsWith('/typing/leaderboard') &&
      !pathname.startsWith('/typing/progress'))
  );
}

// One "Prepare" entry holds every way to study, so the bar stays at five.
export const PREPARE_MODES: readonly NavModeItem[] = [
  {
    href: '/prepare/government',
    label: 'Government Exams',
    description: 'Syllabus, videos and practice by exam',
  },
  {
    href: '/corporate/prepare',
    label: 'Corporate Roles',
    description: 'Learning paths for company jobs',
  },
  ...PAPER_MODES,
];

function isPrepareModeActive(pathname: string, modeHref: string): boolean {
  return pathname === modeHref || pathname.startsWith(`${modeHref}/`);
}

export function isPaperModeActive(pathname: string, modeHref: string): boolean {
  if (modeHref === '/mock-tests') {
    return pathname === '/mock-tests' || pathname.startsWith('/mock-tests/');
  }
  return pathname === '/papers' || pathname.startsWith('/papers/');
}

const destinations = [
  {
    href: '/',
    label: 'Home',
    wideSuffix: '',
    icon: (
      <>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
      </>
    ),
  },
  {
    href: '/exam-updates',
    label: 'Exam Updates',
    wideSuffix: '',
    icon: (
      <>
        <rect x="4" y="5" width="16" height="15" rx="2" />
        <path d="M8 3v4m8-4v4M4 10h16m-12 4h8m-8 3h5" />
      </>
    ),
  },
  {
    href: '/typing',
    label: 'Typing',
    wideSuffix: ' Practice',
    icon: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h8" />
      </>
    ),
  },
  {
    href: '/prepare',
    label: 'Prepare',
    wideSuffix: '',
    icon: (
      <>
        <rect x="7" y="3" width="13" height="15" rx="2" />
        <path d="M4 7v12a2 2 0 0 0 2 2h10M10 8h7m-7 4h5" />
      </>
    ),
  },
  {
    href: '/tools/prepare-file',
    label: 'Resize',
    wideSuffix: ' Files',
    icon: (
      <>
        <path d="M6 3h8l4 4v14H6zM14 3v5h4" />
        <path d="M9 13h6m-6 4h6" />
      </>
    ),
  },
];

function NavLinkContent({
  label,
  wideSuffix,
  icon,
  hasDropdown,
}: {
  label: ReactNode;
  wideSuffix?: string;
  icon: ReactNode;
  hasDropdown?: boolean;
}) {
  const { pending } = useLinkStatus();
  return (
    <>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {icon}
      </svg>
      <span>
        {label}
        {wideSuffix && (
          <span className="navigation-wide-label">{wideSuffix}</span>
        )}
      </span>
      {hasDropdown && (
        <svg
          className="nav-dropdown-chevron"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      )}
      <span
        className="nav-pending-dot"
        data-pending={pending}
        aria-hidden="true"
      />
    </>
  );
}

export function resolveActiveNavHref(
  pathname: string | null | undefined,
): string | undefined {
  const safePath = pathname ?? '';
  if (
    safePath === '/' ||
    safePath === '/jobs' ||
    safePath.startsWith('/jobs/') ||
    safePath === '/results'
  ) {
    return '/';
  }
  if (/^\/(papers|mock-tests)(\/|$)/.test(safePath)) {
    return '/prepare';
  }
  return destinations.find(
    ({ href }) => safePath === href || safePath.startsWith(`${href}/`),
  )?.href;
}

export function HeaderModeBreadcrumb() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isTypingRoute =
    pathname === '/typing' || pathname.startsWith('/typing/');
  const isPapersRoute =
    pathname === '/papers' ||
    pathname.startsWith('/papers/') ||
    pathname === '/mock-tests' ||
    pathname.startsWith('/mock-tests/');

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (!isTypingRoute && !isPapersRoute) return null;

  const modes = isTypingRoute ? TYPING_MODES : PAPER_MODES;
  const isActive = isTypingRoute ? isTypingModeActive : isPaperModeActive;
  const menuLabel = isTypingRoute
    ? 'Switch typing mode'
    : 'Switch papers section';
  const currentLabel =
    modes.find((mode) => isActive(pathname, mode.href))?.label ??
    modes[0].label;

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="header-mode-switcher">
      <div
        className="mode-switcher-wrap"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      >
        <button
          type="button"
          className="mode-switcher-pill"
          aria-expanded={open}
          aria-haspopup="true"
          onClick={() => setOpen((prev) => !prev)}
        >
          <span className="mode-switcher-dot" aria-hidden="true" />
          <span>{currentLabel}</span>
          <svg
            className={`mode-switcher-chevron${open ? ' mode-switcher-chevron-open' : ''}`}
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        {open && (
          <div className="mode-switcher-menu" aria-label={menuLabel}>
            {modes.map((mode) => {
              const selected = isActive(pathname, mode.href);
              return (
                <Link
                  key={mode.href}
                  href={mode.href}
                  className={`mode-switcher-option${selected ? ' mode-switcher-option-active' : ''}`}
                  onClick={() => setOpen(false)}
                >
                  <div className="mode-switcher-option-top">
                    <span className="mode-switcher-option-title">
                      {mode.label}
                    </span>
                    {selected && (
                      <span className="mode-switcher-active-tag">Active</span>
                    )}
                  </div>
                  <span className="mode-switcher-option-desc">
                    {mode.description}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function NavDisclosureMenu({
  id,
  ariaLabel,
  menuLabel,
  label,
  icon,
  pathname,
  active,
  modes,
  isModeActive,
}: {
  id: string;
  ariaLabel: string;
  menuLabel: string;
  label: ReactNode;
  icon: ReactNode;
  pathname: string;
  active: boolean;
  modes: readonly NavModeItem[];
  isModeActive: (pathname: string, modeHref: string) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearHoverTimer();
    setOpen(false);
  }, [pathname]);

  useEffect(() => () => clearHoverTimer(), []);

  const handleMouseEnter = () => {
    clearHoverTimer();
    if (typeof window !== 'undefined' && window.innerWidth >= 760) {
      hoverTimerRef.current = setTimeout(() => {
        hoverTimerRef.current = null;
        setOpen(true);
      }, 120);
    }
  };

  const handleMouseLeave = () => {
    clearHoverTimer();
    setOpen(false);
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      clearHoverTimer();
      setOpen(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      clearHoverTimer();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div
      className="nav-typing-group nav-disclosure-group"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        className="nav-disclosure-trigger"
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={id}
        aria-label={ariaLabel}
        data-active={active ? 'true' : undefined}
        onClick={() => {
          clearHoverTimer();
          setOpen((prev) => !prev);
        }}
      >
        <NavLinkContent label={label} icon={icon} hasDropdown />
      </button>
      {open && (
        <div
          id={id}
          className="nav-typing-dropdown nav-disclosure-dropdown"
          aria-label={menuLabel}
        >
          {modes.map((mode) => {
            const isCurrentMode = isModeActive(pathname, mode.href);
            return (
              <Link
                key={mode.href}
                href={mode.href}
                prefetch={
                  mode.href === '/papers' || mode.href === '/typing'
                    ? true
                    : undefined
                }
                className={`nav-typing-dropdown-item${isCurrentMode ? ' nav-typing-dropdown-item-active' : ''}`}
                onClick={() => setOpen(false)}
              >
                <div className="mode-switcher-option-top">
                  <span className="mode-switcher-option-title">
                    {mode.label}
                  </span>
                  {isCurrentMode && (
                    <span className="mode-switcher-active-tag">Active</span>
                  )}
                </div>
                <span className="mode-switcher-option-desc">
                  {mode.description}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Only job pages say which jobs someone is after; privacy, sign-in and the like
// leave the last answer alone.
const GOVERNMENT_PATH =
  /^\/($|(jobs|exam-updates|results|papers|mock-tests|prepare|typing)(\/|$))/;

function sectionForPathname(
  pathname: string,
): 'government' | 'corporate' | null {
  if (/^\/corporate(\/|$)/.test(pathname)) return 'corporate';
  return GOVERNMENT_PATH.test(pathname) ? 'government' : null;
}

export function PrimaryNavigation() {
  const pathname = usePathname() ?? '';
  const active = resolveActiveNavHref(pathname);
  const isPapersPage = isPaperModeActive(pathname, '/papers');

  useEffect(() => {
    const section = sectionForPathname(pathname);
    if (!section) return;
    document.cookie = `hodivo_section=${section}; path=/; max-age=3600; samesite=lax`;
  }, [pathname]);

  // Corporate jobs are worldwide; the government links are India only, so they
  // are not shown here.
  if (pathname.startsWith('/corporate')) {
    const prepareActive =
      pathname === '/corporate/prepare' ||
      pathname.startsWith('/corporate/prepare/');
    const savedActive =
      pathname === '/corporate/saved' ||
      pathname.startsWith('/corporate/saved/');
    const jobsActive = !prepareActive && !savedActive;
    return (
      <nav
        className="primary-navigation corp-navigation"
        aria-label="Main navigation"
      >
        <Link
          href="/corporate/jobs"
          aria-current={jobsActive ? 'page' : undefined}
        >
          Jobs
        </Link>
        <Link
          href="/corporate/prepare"
          aria-current={prepareActive ? 'page' : undefined}
        >
          Prepare
        </Link>
        <Link
          href="/corporate/saved"
          aria-current={savedActive ? 'page' : undefined}
        >
          Saved
        </Link>
      </nav>
    );
  }

  return (
    <nav className="primary-navigation" aria-label="Main navigation">
      {destinations.map(({ href, label, wideSuffix, icon }) => {
        if (href === '/typing') {
          return (
            <NavDisclosureMenu
              key={href}
              id="nav-typing-menu"
              ariaLabel="Typing menu"
              menuLabel="Typing modes"
              pathname={pathname}
              active={active === href}
              modes={TYPING_MODES}
              isModeActive={isTypingModeActive}
              icon={icon}
              label={
                <>
                  <span className="desktop-label">
                    {label}
                    <span className="navigation-wide-label">{wideSuffix}</span>
                  </span>
                  <span className="mobile-label">Practice</span>
                </>
              }
            />
          );
        }

        if (href === '/prepare') {
          return (
            <NavDisclosureMenu
              key={href}
              id="nav-prepare-menu"
              ariaLabel="Prepare menu"
              menuLabel="Ways to prepare"
              pathname={pathname}
              active={active === href}
              modes={PREPARE_MODES}
              isModeActive={isPrepareModeActive}
              icon={icon}
              label={label}
            />
          );
        }

        return (
          <Link
            key={href}
            href={href}
            prefetch={
              href === '/exam-updates' || (href === '/' && isPapersPage)
                ? true
                : undefined
            }
            aria-current={active === href ? 'page' : undefined}
          >
            <NavLinkContent
              label={
                href === '/exam-updates' ? (
                  <>
                    <span className="desktop-label">{label}</span>
                    <span className="mobile-label">Updates</span>
                  </>
                ) : (
                  label
                )
              }
              wideSuffix={wideSuffix}
              icon={icon}
            />
          </Link>
        );
      })}
    </nav>
  );
}
