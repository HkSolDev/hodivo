'use client';

import { useEffect, useState } from 'react';

type Usage = { left: number; perDay: number };

/** Today's AI chat allowance. Fetched only while `enabled`, null until known. */
export function useAiUsage(enabled = true) {
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    if (!enabled) return;
    fetch('/profile/ai-usage', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Usage | null) => setUsage(data))
      .catch(() => {});
  }, [enabled]);

  return usage;
}
