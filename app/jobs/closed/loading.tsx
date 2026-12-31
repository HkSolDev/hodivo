import { JobListSkeleton } from '@/components/jobs/job-list-skeleton';
import styles from '@/components/jobs/catalogue-grid.module.css';

export default function ClosedJobsLoading() {
  return (
    <div className="home-page">
      <section className={styles.catalogue} aria-labelledby="closed-jobs-title">
        <div className={styles.hubHeader}>
          {/* Not a heading: this stays in the page beside the real one. */}
          <p id="closed-jobs-title" className={styles.hubTitle}>
            Closed Government Jobs Archive
          </p>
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
