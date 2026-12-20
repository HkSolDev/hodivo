import Link from 'next/link';
import { useState } from 'react';
import { deleteAdDraft, type AdSummary } from '@/lib/advertise/ad-draft-client';
import styles from '../advertise.module.css';

export function DraftRow({
  draft: { draftId, headline, expiresAt },
  onDeleted,
}: {
  draft: Extract<AdSummary, { status: 'draft' }>;
  onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    if (deleting || !window.confirm(`Delete the draft “${headline}”?`)) return;
    setDeleting(true);
    setError('');
    try {
      await deleteAdDraft(draftId);
      onDeleted();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Could not delete this draft.',
      );
      setDeleting(false);
    }
  }

  return (
    <li className={styles.adRow}>
      <span>
        <Link href={`/advertise/new?draft=${draftId}`}>
          <strong>{headline}</strong>
        </Link>
        <small>
          Expires{' '}
          <time dateTime={expiresAt}>
            {new Date(expiresAt).toLocaleDateString('en-IN', {
              timeZone: 'Asia/Kolkata',
            })}
          </time>
        </small>
        {error && <small role="alert">{error}</small>}
      </span>
      <button
        className="button button-secondary"
        type="button"
        disabled={deleting}
        onClick={() => void remove()}
        aria-label={`Delete draft: ${headline}`}
      >
        {deleting ? 'Deleting…' : 'Delete draft'}
      </button>
    </li>
  );
}
