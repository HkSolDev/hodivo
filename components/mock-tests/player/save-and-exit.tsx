'use client';

import React, { useId, useRef, useState } from 'react';
import styles from '../mock-tests.module.css';

// Saves only: a timed test's deadline is fixed by the server and keeps running.
export function SaveAndExit({
  examKey,
  flush,
  onUnsaved,
  timed = false,
}: {
  examKey: string;
  flush: () => Promise<boolean>;
  onUnsaved: () => void;
  timed?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const warned = useRef(false);
  const noteId = useId();

  const leave = async () => {
    setSaving(true);
    // A second press leaves even when saving keeps failing.
    if ((await flush()) || warned.current) {
      window.location.assign(`/mock-tests/${encodeURIComponent(examKey)}`);
      return;
    }
    warned.current = true;
    setSaving(false);
    onUnsaved();
  };

  return (
    <div className={styles.saveExit}>
      <button
        type="button"
        className="button button-secondary button-auto"
        disabled={saving}
        aria-describedby={timed ? noteId : undefined}
        onClick={() => void leave()}
      >
        {saving ? 'Saving…' : 'Save and exit'}
      </button>
      {timed ? (
        <p id={noteId} className="small muted">
          The clock keeps running after you leave.
        </p>
      ) : null}
    </div>
  );
}
