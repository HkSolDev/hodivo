import { JobListSkeleton } from '@/components/jobs/job-list-skeleton';
import styles from '@/components/jobs/catalogue-grid.module.css';

export default function ClosedJobsLoading() {
  return (
    <div className="home-page">
      <section className={styles.catalogue} aria-labelledby="closed-jobs-title">
        <div className={styles.hubHeader}>
          <h1 id="closed-jobs-title" className={styles.hubTitle}>
            Closed Government Jobs Archive
          </h1>
          <p className={styles.hubCount}>
            Past notifications whose application deadline has passed.
          </p>
        </div>
        <JobListSkeleton
          count={6}
          className={styles.grid}
          label="Loading closed jobs archive…"
        />
      </section>
    </div>
  );
}
