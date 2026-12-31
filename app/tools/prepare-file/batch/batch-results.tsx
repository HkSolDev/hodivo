'use client';

// One card per shrunk photo: tap it to preview, or save it on its own.
import { useId } from 'react';
import { PublicResourceLink } from '@/components/auth/public-resource-link';
import type { BatchItem } from '@/lib/prepare-file/batch';
import { formatBytes } from '@/lib/prepare-file/file-types';
import { Thumbnail } from '../image-order/thumbnail';
import { useObjectUrl } from '../use-object-url';
import styles from './batch-results.module.css';

type Rules = { maximumKB: number; allowResize: boolean };

// What happened to this photo, in words a person can act on.
function note(item: BatchItem, { maximumKB, allowResize }: Rules) {
  if (item.overLimit) {
    return `Can’t reach ${maximumKB} KB${allowResize ? '' : ' at full size'}`;
  }
  if (item.kept) return `Already under ${maximumKB} KB, left as it is`;
  const saved = Math.round((1 - item.blob.size / item.originalBytes) * 100);
  return `${Math.max(1, saved)}% smaller`;
}

function Row({
  item,
  rules,
  onOpen,
}: {
  item: BatchItem;
  rules: Rules;
  onOpen: () => void;
}) {
  const url = useObjectUrl(item.blob);
  const about = useId();
  const message = note(item, rules);
  return (
    <li data-over={item.overLimit}>
      <button
        type="button"
        className={styles.open}
        aria-label={`Preview ${item.name}`}
        aria-describedby={about}
        onClick={onOpen}
      >
        <Thumbnail file={item.blob} />
        <span id={about} className={styles.info}>
          <span className={styles.source}>{item.source}</span>
          <strong>
            {formatBytes(item.originalBytes)} → {formatBytes(item.blob.size)}
          </strong>
          <small>
            {item.width} × {item.height} px
          </small>
          <small className={styles.note}>
            {item.cropped && 'Cropped · '}
            {message}
          </small>
        </span>
      </button>
      {url && (
        <PublicResourceLink
          className="button button-primary button-auto"
          href={url}
          download={item.name}
          aria-label={`Download ${item.name}`}
          preparedFile
        >
          Download
        </PublicResourceLink>
      )}
    </li>
  );
}

export function BatchResults({
  items,
  onOpen,
  ...rules
}: Rules & {
  items: BatchItem[];
  onOpen: (index: number) => void;
}) {
  return (
    <ul className={styles.list} aria-label="Smaller photos">
      {items.map((item, index) => (
        <Row
          key={item.name}
          item={item}
          rules={rules}
          onOpen={() => onOpen(index)}
        />
      ))}
    </ul>
  );
}
