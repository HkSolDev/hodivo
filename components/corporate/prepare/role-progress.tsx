'use client';

// Ticks and counts. Where they are stored is use-progress's job.
import { useState } from 'react';
import { ProgressNotice } from '@/components/prep/progress-notice';
import { useProgress } from '@/components/prep/use-progress';
import { plural, stageDoneKey } from '@/lib/corporate/prepare';
import { Icon } from '../shared/icons';

export function RoleProgressNote({ roleId }: { roleId: string }) {
  const { items } = useProgress();
  const prefix = `${roleId}:`;
  const count = items.filter((entry) => entry.startsWith(prefix)).length;
  if (count === 0) return null;
  return <span className="corp-prep-done-note"> · {count} done</span>;
}

export function RoleProgressBar({
  roleId,
  stageKeys,
  unit = 'stage',
}: {
  roleId: string;
  stageKeys: string[];
  unit?: string;
}) {
  const { items } = useProgress();
  const total = stageKeys.length;
  const done = stageKeys.filter((key) =>
    items.includes(stageDoneKey(roleId, key)),
  ).length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <>
      <div className="corp-prep-progress">
        <p className="corp-prep-progress-text">
          {done} of {plural(total, unit)} done
        </p>
        <div
          className="corp-prep-bar"
          role="progressbar"
          aria-label="Role progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
      <ProgressNotice />
    </>
  );
}

export function StageNumber({
  entryKey,
  number,
}: {
  // A list means the number is done only when every entry in it is.
  entryKey: string | string[];
  number: number;
}) {
  const { items } = useProgress();
  const keys = [entryKey].flat();
  const isDone = keys.length > 0 && keys.every((key) => items.includes(key));
  return (
    <span
      className={
        isDone ? 'corp-prep-circle corp-prep-circle-done' : 'corp-prep-circle'
      }
      aria-label={isDone ? `Stage ${number} done` : `Stage ${number}`}
    >
      {isDone ? <Icon name="check" size={16} /> : number}
    </span>
  );
}

export function StageDoneButton({
  entryKey,
  stageTitle,
  className,
  round,
}: {
  entryKey: string;
  stageTitle: string;
  // Replaces the corporate look where another button style is wanted.
  className?: string;
  // Shows only a circle, for a checklist row.
  round?: boolean;
}) {
  const { items, toggle } = useProgress();
  const isDone = items.includes(entryKey);
  const [announcement, setAnnouncement] = useState('');
  return (
    <>
      <button
        type="button"
        className={
          (round
            ? `gov-tick corp-prep-circle${isDone ? ' corp-prep-circle-done' : ''}`
            : className) ??
          (isDone
            ? 'corp-button corp-prep-done-btn is-done'
            : 'corp-button corp-button-quiet corp-prep-done-btn')
        }
        aria-pressed={isDone}
        aria-label={
          isDone
            ? `Mark ${stageTitle} as not done`
            : `Mark ${stageTitle} as done`
        }
        onClick={() => {
          if (toggle(entryKey)) {
            setAnnouncement(
              isDone
                ? `${stageTitle} marked as not done.`
                : `${stageTitle} marked as done.`,
            );
          }
        }}
      >
        {round
          ? isDone && <Icon name="check" size={16} />
          : isDone
            ? 'Done ✓'
            : 'Mark done'}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </>
  );
}
