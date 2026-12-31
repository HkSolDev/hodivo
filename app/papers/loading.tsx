import styles from '../../components/papers/papers.module.css';
import skeletonStyles from '../../components/jobs/job-list-skeleton.module.css';

const HUB_SKELETON_VISIBILITY = [
  '',
  '',
  '',
  styles.paperPlaceholderTabletUp,
  styles.paperPlaceholderDesktopOnly,
  styles.paperPlaceholderDesktopOnly,
];

export default function PapersLoading() {
  return (
    <div
      className={styles.page}
      role="status"
      aria-label="Loading previous year papers"
    >
      <header className={styles.indexHeader}>
        <div className={styles.loadingTitle}>Previous year papers</div>
        <p className="muted">
          Wondering what the exam will really ask? See what it asked before,
          with official PDFs and answer keys.
        </p>
      </header>
      <div
        className={`${skeletonStyles.bar} ${styles.paperBannerPlaceholder}`}
        aria-hidden="true"
      />
      <div className={styles.paperControlsPlaceholder} aria-hidden="true">
        <span
          className={`${skeletonStyles.bar} ${styles.paperSearchPlaceholder}`}
        />
        <span
          className={`${skeletonStyles.bar} ${styles.paperSortPlaceholder}`}
        />
      </div>
      <div className={styles.hubGrid} aria-hidden="true">
        {HUB_SKELETON_VISIBILITY.map((visibilityClass, index) => (
          <div
            key={index}
            className={`${styles.card} ${styles.paperPlaceholder} ${visibilityClass}`.trim()}
          >
            <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
            <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
