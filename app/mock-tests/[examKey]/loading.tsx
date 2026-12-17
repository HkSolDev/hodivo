import paperStyles from '../../../components/papers/papers.module.css';
import skeletonStyles from '../../../components/jobs/job-list-skeleton.module.css';
import styles from '../../../components/mock-tests/mock-tests.module.css';

const PAPER_SKELETON_VISIBILITY = ['', '', styles.skeletonCardDesktopOnly];
const TOPIC_SKELETON_VISIBILITY = ['', '', styles.skeletonCardDesktopOnly];

export default function MockTestExamLoading() {
  return (
    <div
      className={paperStyles.page}
      role="status"
      aria-label="Loading exam practice sets"
    >
      <span
        className={`${skeletonStyles.bar} ${styles.skeletonBreadcrumb}`}
        aria-hidden="true"
      />
      <header className={paperStyles.header} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${skeletonStyles.title}`} />
        <span className={`${skeletonStyles.bar} ${skeletonStyles.body}`} />
      </header>

      <section aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${styles.skeletonHeading}`} />
        <div className={styles.setGrid}>
          {PAPER_SKELETON_VISIBILITY.map((visibilityClass, index) => (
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
              <span
                className={`${skeletonStyles.bar} ${skeletonStyles.title}`}
              />
              <span
                className={`${skeletonStyles.bar} ${skeletonStyles.meta}`}
              />
              <div className={styles.setActions}>
                <span
                  className={`${skeletonStyles.bar} ${skeletonStyles.button} ${styles.startButton}`}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className={paperStyles.section} aria-hidden="true">
        <span className={`${skeletonStyles.bar} ${styles.skeletonHeading}`} />
        <div className={styles.questionStack}>
          <div className={styles.setCard}>
            <div className={styles.setCardHeader}>
              <div className={styles.skeletonTopicMeta}>
                <span
                  className={`${skeletonStyles.bar} ${skeletonStyles.titleShort}`}
                />
                <span
                  className={`${skeletonStyles.bar} ${skeletonStyles.meta}`}
                />
              </div>
              <span
                className={`${skeletonStyles.bar} ${skeletonStyles.button}`}
              />
            </div>

            <div className={styles.topicGrid}>
              {TOPIC_SKELETON_VISIBILITY.map((visibilityClass, index) => (
                <div
                  key={index}
                  className={`${styles.topicCard} ${visibilityClass}`.trim()}
                >
                  <div className={styles.skeletonTopicMeta}>
                    <span
                      className={`${skeletonStyles.bar} ${skeletonStyles.titleShort}`}
                    />
                    <span
                      className={`${skeletonStyles.bar} ${skeletonStyles.meta}`}
                    />
                  </div>
                  <span
                    className={`${skeletonStyles.bar} ${styles.skeletonTopicPill}`}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
