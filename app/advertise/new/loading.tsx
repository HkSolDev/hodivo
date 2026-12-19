import React from 'react';
import pageStyles from '../advertise.module.css';
import styles from './ad-editor.module.css';

export default function AdEditorLoading() {
  return (
    <div
      className={pageStyles.page}
      role="status"
      aria-label="Loading ad editor"
    >
      <header aria-hidden="true">
        <span className={`${styles.skeletonBar} ${styles.skeletonTitle}`} />
        <span className={`${styles.skeletonBar} ${styles.skeletonSubtitle}`} />
      </header>

      <div className={styles.editorLayout} aria-hidden="true">
        <div className={styles.editorFormColumn}>
          <div className={styles.sectionCard}>
            <span
              className={`${styles.skeletonBar} ${styles.skeletonHeading}`}
            />
            <div className={styles.fieldPair}>
              <span
                className={`${styles.skeletonBar} ${styles.skeletonInput}`}
              />
              <span
                className={`${styles.skeletonBar} ${styles.skeletonInput}`}
              />
            </div>
            <span className={`${styles.skeletonBar} ${styles.skeletonInput}`} />
            <span
              className={`${styles.skeletonBar} ${styles.skeletonTextarea}`}
            />
          </div>
        </div>

        <div className={styles.previewControls}>
          <div className={styles.sectionCard}>
            <span
              className={`${styles.skeletonBar} ${styles.skeletonHeading}`}
            />
            <div className={styles.sizeTiles}>
              <span
                className={`${styles.skeletonBar} ${styles.skeletonTile}`}
              />
              <span
                className={`${styles.skeletonBar} ${styles.skeletonTile}`}
              />
              <span
                className={`${styles.skeletonBar} ${styles.skeletonTile}`}
              />
            </div>
          </div>
          <div className={`${styles.sectionCard} ${styles.previewColumn}`}>
            <span
              className={`${styles.skeletonBar} ${styles.skeletonHeading}`}
            />
            <span className={`${styles.skeletonBar} ${styles.skeletonInput}`} />
            <span
              className={`${styles.skeletonBar} ${styles.skeletonPreview}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
