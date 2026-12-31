import paperStyles from '../../components/papers/papers.module.css';
import skeletonStyles from '../../components/jobs/job-list-skeleton.module.css';
import styles from '../../components/mock-tests/mock-tests.module.css';

const SKELETON_VISIBILITY = [
  '',
  '',
  '',
  styles.skeletonCardTabletUp,
  styles.skeletonCardDesktopOnly,
  styles.skeletonCardDesktopOnly,
];

export default function MockTestsLoading() {
  return (
    <div
      className={paperStyles.page}
      role="status"
      aria-label="Loading mock tests"
    >
      <header className={paperStyles.indexHeader}>
        <div className={paperStyles.loadingTitle}>Mock tests</div>
        <p className="muted">
          Better to feel the nerves at home than in the exam hall. Choose your
          exam to practice timed previous-year papers or untimed sections and
          topics
        </p>
      </header>
      <div className={styles.setGrid} aria-hidden="true">
        {SKELETON_VISIBILITY.map((visibilityClass, index) => (
          <div
            key={index}
            className={`skeleton-card ${skeletonStyles.card} ${styles.skeletonCard} ${visibilityClass}`.trim()}
          >
            <div className={styles.setCardHeader}>
              <span
                className={`${skeletonStyles.bar} ${skeletonStyles.pill}`}
              />
              <span
                className={`${skeletonStyles.bar} ${skeletonStyles.pill}`}
              />
            </div>
            <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
            <span className={`${skeletonStyles.bar} ${skeletonStyles.body}`} />
            <div className={styles.setActions}>
              <span
                className={`${skeletonStyles.bar} ${skeletonStyles.button} ${styles.startButton}`}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
