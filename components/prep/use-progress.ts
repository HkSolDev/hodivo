'use client';

// The one place ticks come from, for government topics and corporate stages:
// this browser when signed out, the account when signed in.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { useStoredList } from '@/components/corporate/shared/use-stored-list';
import { DONE_KEY, stageDoneKey } from '@/lib/corporate/prepare';
import { importBatches, progressItem, withUnsaved } from '@/lib/prep/progress';

type Account = {
  id: string;
  saved: string[];
  unsaved: Map<string, boolean>;
  loaded: boolean;
  failed: boolean;
};

// Shared by every component on the page, and replaced when the account changes
// so one person's ticks are never shown to the next.
let account: Account | null = null;
// Requests run one at a time, so a tick and its untick can't arrive reversed.
let queue: Promise<unknown> = Promise.resolve();
let version = 0;
const listeners = new Set<() => void>();

const changed = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

async function call(method: string, path = '', body?: object) {
  const response = await fetch(`/api/progress${path}`, {
    method,
    cache: 'no-store',
    ...(body && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new Error(`Progress API ${response.status}`);
  return response.json();
}

function inOrder(owner: Account, work: () => Promise<void>) {
  queue = queue.then(async () => {
    if (account !== owner) return;
    try {
      await work();
      // Another tick may still be unsaved, so one success does not clear it.
      if (owner.unsaved.size === 0) owner.failed = false;
    } catch {
      owner.failed = true;
    }
    changed();
  });
}

function load(owner: Account) {
  inOrder(owner, async () => {
    const { items } = (await call('GET')) as {
      items: { courseId: string; itemId: string; done: boolean }[];
    };
    owner.saved = items
      .filter((item) => item.done)
      .map((item) => stageDoneKey(item.courseId, item.itemId));
    owner.loaded = true;
  });
}

// Ticks may have changed on another device since this tab last looked.
export function refreshProgress() {
  if (account?.loaded) load(account);
}
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshProgress();
  });

function save(owner: Account, key: string) {
  inOrder(owner, async () => {
    const done = owner.unsaved.get(key);
    const item = progressItem(key);
    if (done === undefined || !item) return;
    await call('PUT', '', { ...item, done });
    owner.saved = withUnsaved(owner.saved, new Map([[key, done]]));
    // A newer tap made while this one was in flight still needs sending.
    if (owner.unsaved.get(key) === done) owner.unsaved.delete(key);
  });
}

export function useProgress() {
  const { accountId, sessionChecked } = useWorkspace();
  const device = useStoredList(DONE_KEY, 5000);
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );

  useEffect(() => {
    if (account && account.id !== accountId) account = null;
    if (accountId && !account) {
      account = {
        id: accountId,
        saved: [],
        unsaved: new Map(),
        loaded: false,
        failed: false,
      };
      load(account);
    }
    changed();
  }, [accountId]);

  const current = account?.id === accountId ? account : null;
  const toggleDevice = device.toggle;

  const toggle = useCallback(
    (key: string) => {
      // Until we know who this is, a tap could land in the wrong place.
      if (!sessionChecked) return false;
      if (!accountId) return toggleDevice(key);
      // Before the account has loaded, a done topic looks unticked and a tap
      // meant to untick it would tick it again.
      if (!current?.loaded) return false;
      const done = withUnsaved(current.saved, current.unsaved).includes(key);
      current.unsaved.set(key, !done);
      changed();
      save(current, key);
      return true;
    },
    [accountId, current, sessionChecked, toggleDevice],
  );

  const retry = () => {
    if (!current) return;
    if (!current.loaded) load(current);
    [...current.unsaved.keys()].forEach((key) => save(current, key));
  };

  return {
    items: accountId
      ? current
        ? withUnsaved(current.saved, current.unsaved)
        : []
      : device.items,
    toggle,
    retry,
    ready: sessionChecked && (!accountId || Boolean(current?.loaded)),
    signedIn: Boolean(accountId),
    failed: Boolean(current?.failed),
  };
}

// Ticks made signed out. They are added to an account only if its owner says so:
// on a family computer they may be someone else's.
export function useDeviceImport() {
  const { accountId } = useWorkspace();
  const device = useStoredList(DONE_KEY, 5000);
  const declined = useStoredList('hodivo_progress_declined');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const offer =
    accountId && !declined.items.includes(accountId) ? device.items.length : 0;

  const accept = async () => {
    const owner = account;
    if (!owner) return;
    setBusy(true);
    setFailed(false);
    const sent = device.items;
    try {
      for (const items of importBatches(sent)) {
        // Signing out or switching account must stop the rest.
        if (account !== owner) break;
        await call('POST', '/import', { items });
      }
      if (account === owner) {
        // Only what was sent: another tab may have ticked more meanwhile.
        device.remove(sent);
        load(owner);
      }
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  return {
    offer,
    accept,
    decline: () => accountId && declined.toggle(accountId),
    busy,
    failed,
  };
}
