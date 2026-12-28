'use client';

import { useProgress } from './use-progress';

export function SubjectCount({ keys }: { keys: string[] }) {
  const { items } = useProgress();
  return (
    <span className="gov-count">
      {keys.filter((key) => items.includes(key)).length} of {keys.length}
    </span>
  );
}
