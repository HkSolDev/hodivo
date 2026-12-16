import paperStyles from '../../components/papers/papers.module.css';
import skeletonStyles from '../../components/jobs/job-list-skeleton.module.css';
import styles from '../../components/mock-tests/mock-tests.module.css';

export default function MockTestsLoading() {
  return (
    <div
      className={paperStyles.page}
      role="status"
      aria-label="Loading mock tests"
    >
      <header className={paperStyles.indexHeader}>
        <h1>Mock tests</h1>
        <p className="muted">Loading practice sets…</p>
      </header>
      <div className={styles.setGrid} aria-hidden="true">
        <div
          className={`skeleton-card ${skeletonStyles.card} ${styles.skeletonCard}`}
        >
          <span className={`${skeletonStyles.bar} ${skeletonStyles.pill}`} />
          <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
          <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
          <span className={`${skeletonStyles.bar} ${skeletonStyles.button}`} />
        </div>
      </div>
    </div>
  );
}
