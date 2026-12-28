'use client';

import { firstUnfinished } from '@/lib/prep/progress';
import { useProgress } from './use-progress';

export function UpNext({ keys, own }: { keys: string[]; own: string }) {
  const { items, ready } = useProgress();
  return ready && firstUnfinished(keys, items) === own ? (
    <span className="gov-up-next">Up next</span>
  ) : null;
}
