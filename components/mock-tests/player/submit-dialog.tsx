import React, { useEffect, useId, useRef } from 'react';
import styles from '../../auth/sign-in-dialog.module.css';

// A popup, not an inline warning: on phones that sat under the bottom menu,
// so a second tap submitted without the student seeing it.
export function SubmitDialog({
  answered,
  unanswered,
  marked,
  invalid,
  onBack,
}: {
  answered: number;
  unanswered: number;
  marked: number;
  invalid: number;
  onBack: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      aria-describedby={title + '-counts'}
      onClose={onBack}
    >
      <h2 id={title}>Submit your test?</h2>
      <div id={title + '-counts'}>
        <p>
          Answered: <strong>{answered}</strong>
        </p>
        <p>
          Not answered: <strong>{unanswered}</strong>
        </p>
        <p>
          Marked for review: <strong>{marked}</strong>
        </p>
        {invalid > 0 ? (
          <p>
            Incomplete or invalid numbers: <strong>{invalid}</strong>. These
            count as not answered.
          </p>
        ) : null}
        <p>You cannot change your answers after you submit.</p>
      </div>
      {/* "Go back" comes first so it gets the focus when the dialog opens. */}
      <div className={styles.actions}>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => dialog.current?.close()}
        >
          Go back
        </button>
        <button type="submit" className="button button-primary button-auto">
          Submit
        </button>
      </div>
    </dialog>
  );
}
