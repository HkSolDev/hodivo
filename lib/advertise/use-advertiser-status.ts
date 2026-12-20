import { useEffect, useState } from 'react';

export const ADVERTISER_STATUS_CHANGED = 'hodivo:advertiser-status-changed';

export function useAdvertiserStatus(accountId: string | null) {
  const [advertiserId, setAdvertiserId] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId) return;
    let pending: AbortController | undefined;
    const refresh = () => {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      void fetch('/api/ad-drafts/advertiser-status', { signal: request.signal })
        .then(async (response) => (response.ok ? response.json() : null))
        .then((status) => {
          if (!request.signal.aborted)
            setAdvertiserId(status?.isAdvertiser === true ? accountId : null);
        })
        .catch(() => {
          if (!request.signal.aborted) setAdvertiserId(null);
        });
    };
    refresh();
    window.addEventListener(ADVERTISER_STATUS_CHANGED, refresh);
    return () => {
      pending?.abort();
      window.removeEventListener(ADVERTISER_STATUS_CHANGED, refresh);
    };
  }, [accountId]);

  return accountId !== null && advertiserId === accountId;
}
