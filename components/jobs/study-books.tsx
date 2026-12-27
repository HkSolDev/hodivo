import styles from '../recommendations/affiliate-recommendation-card.module.css';

export interface StudyBook {
  title: string;
  reason: string;
  url: string;
}

export function StudyBooks({ books }: { books: StudyBook[] }) {
  return (
    <details className={styles.accordion} open>
      <summary className={styles.summary}>Preparation picks</summary>
      {books.map((book) => (
        <div key={book.url} className={styles.accordionBody}>
          <div className={styles.row}>
            <div className={styles.rowContent}>
              <p className={styles.title}>{book.title}</p>
              <p className={styles.subtitle}>{book.reason}</p>
            </div>
            <a
              className={styles.cta}
              href={book.url}
              target="_blank"
              rel="noopener noreferrer sponsored"
            >
              {book.url.includes('/s?k=')
                ? 'Search on Amazon →'
                : 'Check price on Amazon →'}
            </a>
          </div>
        </div>
      ))}
    </details>
  );
}
