import { publicPageMetadata } from '@/components/jobs/job-sharing';
import {
  RESIZE_DESCRIPTION,
  RESIZE_PATH,
  RESIZE_TITLE,
} from '@/lib/prepare-file/seo';
import { CommunityPrompt } from '@/components/community/community-prompt';
import { DisplayAdPlacement } from '@/components/jobs/ad-placement-preview';
import { PrepareFile } from './prepare-file';
import styles from './prepare-file.module.css';

export const metadata = publicPageMetadata({
  title: RESIZE_TITLE,
  description: RESIZE_DESCRIPTION,
  pathname: RESIZE_PATH,
});

export default function PrepareFilePage() {
  return (
    <div className={styles.page}>
      <header className={styles.intro}>
        <div>
          <h1>{RESIZE_TITLE}</h1>
          <p>
            Form says “file too large”? Add one photo or many, then shrink, crop
            or join them, or make one PDF that fits the limit.
          </p>
        </div>
        <p className={styles.privacy}>
          Files stay on your device. Hodivo never uploads or stores them on its
          servers.
        </p>
      </header>
      <noscript>
        Enable JavaScript to prepare files directly in your browser.
      </noscript>
      <PrepareFile />
      <div style={{ maxWidth: '40rem' }}>
        <CommunityPrompt placement="tools-prepare-file" />
      </div>
      <DisplayAdPlacement placement="prepare-file-bottom" slotId="8907046245" />
    </div>
  );
}
