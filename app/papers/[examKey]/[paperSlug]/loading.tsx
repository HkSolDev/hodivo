import styles from '../../../../components/papers/papers.module.css';
import skeletonStyles from '../../../../components/jobs/job-list-skeleton.module.css';

export default function PaperDetailLoading() {
  return (
    <div
      className={styles.page}
      role="status"
      aria-label="Loading question paper"
    >
      <span className="sr-only">Loading question paper…</span>
      <div className={styles.breadcrumb} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
      </div>
      <header className={styles.header} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
        <div className={styles.metaRow}>
          <span className={`${skeletonStyles.bar} ${skeletonStyles.pill}`} />
          <span
            className={`${skeletonStyles.bar} ${skeletonStyles.deadline}`}
          />
        </div>
      </header>
      <div className={styles.facts} aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <div key={index}>
            <span className={`${skeletonStyles.bar} ${skeletonStyles.meta}`} />
          </div>
        ))}
      </div>
      <div className={styles.tabs} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${skeletonStyles.button}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.button}`} />
      </div>
      <div
        className={`${styles.card} ${styles.paperPlaceholder}`}
        aria-hidden="true"
      >
        <span className={`${skeletonStyles.bar} ${skeletonStyles.body}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
        <span
          className={`${skeletonStyles.bar} ${skeletonStyles.titleShort}`}
        />
      </div>
    </div>
  );
}
