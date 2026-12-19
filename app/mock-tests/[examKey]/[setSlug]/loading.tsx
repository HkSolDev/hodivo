import paperStyles from '../../../../components/papers/papers.module.css';
import skeletonStyles from '../../../../components/jobs/job-list-skeleton.module.css';
import styles from '../../../../components/mock-tests/mock-tests.module.css';

export default function MockTestPracticeLoading() {
  return (
    <div
      className={paperStyles.page}
      role="status"
      aria-label="Loading practice question"
    >
      <div className={styles.previewBanner} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
      </div>
      <div
        className={`skeleton-card ${skeletonStyles.card} ${styles.skeletonQuestion}`}
        aria-hidden="true"
      >
        <span className={`${skeletonStyles.bar} ${skeletonStyles.pill}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.body}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.body}`} />
      </div>
    </div>
  );
}
