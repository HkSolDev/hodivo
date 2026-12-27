'use client';

// One read of the signed-in person's saved list, shared by every Save button on
// a page, so twenty cards do not make twenty requests.
import { createContext, useContext, useEffect, useState } from 'react';
import { useWorkspace } from '@/components/providers/workspace-provider';

export type Mark = { saved?: boolean; applied?: boolean };

export const track = (jobId: string, mark: Mark) =>
  fetch(`/api/corporate/tracking/${jobId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(mark),
    // The apply tab opens at the same moment; the request must still finish.
    keepalive: true,
  });

type Tracking = {
  signedIn: boolean;
  // null while unknown, so a late answer cannot undo a click.
  saved: ReadonlySet<string> | null;
  setSaved: (jobId: string, saved: boolean) => Promise<boolean>;
};

const Context = createContext<Tracking | null>(null);

export function TrackingProvider({ children }: { children: React.ReactNode }) {
  const { accountName } = useWorkspace();
  const signedIn = accountName !== null;
  const [saved, setIds] = useState<ReadonlySet<string> | null>(null);

  useEffect(() => {
    setIds(null);
    if (!signedIn) return;
    let current = true;
    // ponytail: the list holds at most 200; older marks show as not saved.
    fetch('/api/corporate/tracking')
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((body: { data?: { id: string; savedAt: string | null }[] }) => {
        // A failed read is not an empty list: stay unknown, buttons disabled.
        if (!current || !body?.data) return;
        const jobs = body.data.filter((job) => job.savedAt);
        setIds(new Set(jobs.map((job) => job.id)));
      });
    return () => {
      current = false;
    };
  }, [accountName, signedIn]);

  const setSaved = async (jobId: string, value: boolean) => {
    const response = await track(jobId, { saved: value }).catch(() => null);
    if (!response?.ok) return false;
    setIds((ids) => {
      const next = new Set(ids);
      if (value) next.add(jobId);
      else next.delete(jobId);
      return next;
    });
    return true;
  };

  return (
    <Context.Provider value={{ signedIn, saved, setSaved }}>
      {children}
    </Context.Provider>
  );
}

export function useTracking(): Tracking {
  const tracking = useContext(Context);
  if (!tracking) throw new Error('TrackingProvider is missing');
  return tracking;
}
