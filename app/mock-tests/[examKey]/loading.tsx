import paperStyles from '../../../components/papers/papers.module.css';
import skeletonStyles from '../../../components/jobs/job-list-skeleton.module.css';
import styles from '../../../components/mock-tests/mock-tests.module.css';

export default function MockTestExamLoading() {
  return (
    <div
      className={paperStyles.page}
      role="status"
      aria-label="Loading exam practice sets"
    >
      <header className={paperStyles.header}>
        <span
          className={`${skeletonStyles.bar} ${skeletonStyles.title}`}
          aria-hidden="true"
        />
        <span
          className={`${skeletonStyles.bar} ${skeletonStyles.meta}`}
          aria-hidden="true"
        />
      </header>
      <div className={styles.setGrid} aria-hidden="true">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className={`skeleton-card ${skeletonStyles.card} ${styles.skeletonCard}`}
          >
            <span className={`${skeletonStyles.bar} ${skeletonStyles.pill}`} />
            <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
            <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
            <span
              className={`${skeletonStyles.bar} ${skeletonStyles.button}`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
