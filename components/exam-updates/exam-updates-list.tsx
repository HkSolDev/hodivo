import Link from 'next/link';
import { SearchSubmitButton } from '../jobs/search-submit-button';
import {
  examUpdateKindLabel,
  examUpdatePublicationDate,
  examUpdateStageLabel,
  examUpdateStatusLabel,
  type ExamUpdateListFilter,
  type ExamUpdateSummary,
} from './exam-updates-data';
import styles from './exam-updates.module.css';

export interface ExamUpdatesTab {
  value: 'results' | 'admit-cards';
  label: string;
  kind: ExamUpdateListFilter;
}

export const EXAM_UPDATE_TABS: readonly ExamUpdatesTab[] = [
  { value: 'results', label: 'Results', kind: 'RESULTS' },
  { value: 'admit-cards', label: 'Admit Cards', kind: 'ADMIT_CARDS' },
];

export function readExamUpdatesTab(
  raw: string | string[] | undefined,
): ExamUpdatesTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (
    EXAM_UPDATE_TABS.find((tab) => tab.value === value) ?? EXAM_UPDATE_TABS[0]
  );
}

export function readExamUpdatesQuery(
  raw: string | string[] | undefined,
): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

export function examUpdatesTabHref(tab: ExamUpdatesTab, q: string): string {
  const params = new URLSearchParams();
  params.set('tab', tab.value);
  if (q) params.set('q', q);
  return `/exam-updates?${params.toString()}`;
}

function ExamUpdateCard({
  update,
  showKindBadge,
  titleTag: Title = 'h2',
}: {
  update: ExamUpdateSummary;
  showKindBadge: boolean;
  titleTag?: 'h2' | 'h3';
}) {
  const stage = examUpdateStageLabel(update.stage);
  const publicationDate = examUpdatePublicationDate(update);
  const showBadges = showKindBadge || update.status !== 'PUBLISHED';

  return (
    <li className={styles.card}>
      <Link
        href={`/exam-updates/${encodeURIComponent(update.slug)}`}
        className={styles.rowLink}
      >
        <div className={styles.rowMain}>
          {showBadges && (
            <div className={styles.cardHeader}>
              {showKindBadge && (
                <span className={styles.kind}>
                  {examUpdateKindLabel(update.kind)}
                </span>
              )}
              {update.status !== 'PUBLISHED' && (
                <span className={styles.status}>
                  {examUpdateStatusLabel(update.status)}
                </span>
              )}
            </div>
          )}
          <Title className={styles.title}>{update.title}</Title>
          {stage && <span className={styles.stage}>{stage}</span>}
        </div>
        {publicationDate && (
          <span className={styles.cardDate}>
            {stage && (
              <span className={styles.mobileSep} aria-hidden="true">
                {' · '}
              </span>
            )}
            {publicationDate.text}
          </span>
        )}
      </Link>
    </li>
  );
}

export function ExamUpdatesPreview({
  tab,
  items,
}: {
  tab: ExamUpdatesTab;
  items?: ExamUpdateSummary[];
}) {
  const titleId = `home-${tab.value}-title`;
  return (
    <section id={tab.value} aria-labelledby={titleId}>
      <header>
        <h2 id={titleId}>{tab.label}</h2>
        <Link
          href={examUpdatesTabHref(tab, '')}
          aria-label={`View all ${tab.label.toLowerCase()}`}
        >
          View all
        </Link>
      </header>
      {items?.length ? (
        <ul className={`${styles.list} ${styles.previewList}`}>
          {items.map((update) => (
            <ExamUpdateCard
              key={update.id}
              update={update}
              titleTag="h3"
              showKindBadge={update.kind === 'CITY_DETAILS'}
            />
          ))}
        </ul>
      ) : (
        <p className="muted">
          {items
            ? `No ${tab.label.toLowerCase()} published yet.`
            : 'Updates are temporarily unavailable.'}
        </p>
      )}
    </section>
  );
}

export function ExamUpdatesList({
  activeTab,
  q,
  items,
  unavailable,
}: {
  activeTab: ExamUpdatesTab;
  q: string;
  items: ExamUpdateSummary[];
  unavailable: boolean;
}) {
  return (
    <div className={`${styles.page} ${styles.index}`}>
      <header className={styles.header}>
        <h1>
          <span className="desktop-label">Exam updates</span>
          <span className="mobile-label">Updates</span>
        </h1>
      </header>

      <nav className={styles.tabs} aria-label="Exam update sections">
        {EXAM_UPDATE_TABS.map((tab) => (
          <Link
            key={tab.value}
            href={examUpdatesTabHref(tab, q)}
            className="control-pill"
            aria-current={tab.value === activeTab.value ? 'page' : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <form action="/exam-updates" method="get" className={styles.search}>
        <input type="hidden" name="tab" value={activeTab.value} />
        <label htmlFor="exam-updates-q" className="sr-only">
          Search exam updates
        </label>
        <input
          id="exam-updates-q"
          name="q"
          type="search"
          defaultValue={q}
          maxLength={100}
          placeholder="Exam, cycle or advert no."
        />
        <SearchSubmitButton />
      </form>

      {unavailable ? (
        <div className="notice notice-error" role="status">
          <p>Exam updates are temporarily unavailable. Please try again.</p>
        </div>
      ) : items.length === 0 ? (
        <div className="panel">
          <h2>No {activeTab.label.toLowerCase()} published yet</h2>
          <p className="muted">
            {q
              ? 'No updates match this search. Try a different exam or cycle.'
              : 'Verified updates will appear here after publication.'}
          </p>
        </div>
      ) : (
        <ul className={styles.list}>
          {items.map((update) => (
            <ExamUpdateCard
              key={update.id}
              update={update}
              showKindBadge={update.kind === 'CITY_DETAILS'}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
