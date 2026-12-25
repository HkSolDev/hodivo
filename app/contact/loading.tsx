import skeletonStyles from '@/components/jobs/job-list-skeleton.module.css';
import styles from '../privacy/legal.module.css';

export default function ContactLoading() {
  return (
    <article
      className={styles.page}
      role="status"
      aria-label="Loading contact page"
    >
      <header className={styles.skeletonHeader} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${styles.skeletonTitle}`} />
        <span className={`${skeletonStyles.bar} ${styles.skeletonSubtitle}`} />
      </header>
      <div className={styles.sections} aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <section key={index} className={styles.card}>
            <span
              className={`${skeletonStyles.bar} ${styles.skeletonHeading}`}
            />
            <span className={`${skeletonStyles.bar} ${styles.skeletonLine}`} />
            <span
              className={`${skeletonStyles.bar} ${styles.skeletonLineShort}`}
            />
          </section>
        ))}
      </div>
    </article>
  );
}
