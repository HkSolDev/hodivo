import styles from '../../../components/jobs/job-detail-content.module.css';
import skeletonStyles from '../../../components/jobs/job-list-skeleton.module.css';

export default function JobDetailLoading() {
  return (
    <div className={styles.page} role="status" aria-label="Loading job details">
      <span className="sr-only">Loading job details…</span>
      <header className={styles.header} aria-hidden="true">
        <div className={styles.heroBadges}>
          <span className={`${skeletonStyles.bar} ${skeletonStyles.pill}`} />
          <span
            className={`${skeletonStyles.bar} ${skeletonStyles.deadline}`}
          />
        </div>
        <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
        <span
          className={`${skeletonStyles.bar} ${skeletonStyles.titleShort}`}
        />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
      </header>
      <div
        className={`skeleton-card ${skeletonStyles.card}`}
        aria-hidden="true"
      >
        <span
          className={`${skeletonStyles.bar} ${skeletonStyles.titleShort}`}
        />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.body}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
        <div className={skeletonStyles.actions}>
          <span className={`${skeletonStyles.bar} ${skeletonStyles.button}`} />
          <span className={`${skeletonStyles.bar} ${skeletonStyles.button}`} />
        </div>
      </div>
    </div>
  );
}
