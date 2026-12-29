import React from 'react';
import type { AttemptState } from './use-attempt-state';

export function SaveStatus({ status }: { status: AttemptState['saveStatus'] }) {
  return (
    <span role="status" className="small muted">
      {status}
    </span>
  );
}
