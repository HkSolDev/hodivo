import styles from '../../components/papers/papers.module.css';

export default function PapersLoading() {
  return (
    <div className={styles.page} role="status">
      <header className={styles.indexHeader}>
        <h1>Previous year papers</h1>
        <p className="muted">Loading papers…</p>
      </header>
      <div className={styles.hubGrid} aria-hidden="true">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className={`${styles.card} ${styles.paperPlaceholder}`}
          />
        ))}
      </div>
    </div>
  );
}
