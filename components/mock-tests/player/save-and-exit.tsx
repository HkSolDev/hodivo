'use client';

import React, { useRef, useState } from 'react';

// Saves only: a timed test's deadline is fixed by the server and keeps running.
export function SaveAndExit({
  examKey,
  flush,
  onUnsaved,
}: {
  examKey: string;
  flush: () => Promise<boolean>;
  onUnsaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const warned = useRef(false);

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
    <p>
      <button
        type="button"
        className="button button-secondary button-auto"
        disabled={saving}
        onClick={() => void leave()}
      >
        {saving ? 'Saving…' : 'Save and exit'}
      </button>
    </p>
  );
}
