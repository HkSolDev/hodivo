'use client';

// One row per shrunk photo: before and after size, and its own download.
import { PublicResourceLink } from '@/components/auth/public-resource-link';
import type { BatchItem } from '@/lib/prepare-file/batch';
import { formatBytes } from '@/lib/prepare-file/file-types';
import { Thumbnail } from '../image-order/thumbnail';
import { useObjectUrl } from '../use-object-url';
import styles from './batch-results.module.css';

function Row({ item }: { item: BatchItem }) {
  const url = useObjectUrl(item.blob);
  return (
    <li>
      <Thumbnail file={item.blob} />
      <div className={styles.info}>
        <strong>
          {formatBytes(item.originalBytes)} → {formatBytes(item.blob.size)}
        </strong>
        <small data-over={item.overLimit}>
          {item.width} × {item.height} px{item.overLimit && ' · over limit'}
          {item.kept &&
            ` · original ${item.name.endsWith('png') ? 'PNG' : 'JPG'} kept, a new JPG was not smaller`}
        </small>
      </div>
      {url && (
        <PublicResourceLink
          className="button button-secondary button-auto"
          href={url}
          download={item.name}
          aria-label={`Download ${item.name}`}
          preparedFile
        >
          Save
        </PublicResourceLink>
      )}
    </li>
  );
}

export function BatchResults({ items }: { items: BatchItem[] }) {
  return (
    <ul className={styles.list} aria-label="Smaller photos">
      {items.map((item) => (
        <Row key={item.name} item={item} />
      ))}
    </ul>
  );
}
