import { JobListSkeleton } from '@/components/jobs/job-list-skeleton';
import styles from '@/components/results/saved-jobs-view.module.css';

export default function SavedLoading() {
  return (
    <section className={styles.page} aria-labelledby="saved-loading-title">
      <header className={styles.intro}>
        <p className="eyebrow">YOUR SHORTLIST</p>
        <h1 id="saved-loading-title">Saved jobs</h1>
      </header>
      <JobListSkeleton
        count={3}
        className={styles.grid}
        label="Loading your saved jobs…"
        showActions
      />
    </section>
  );
}
