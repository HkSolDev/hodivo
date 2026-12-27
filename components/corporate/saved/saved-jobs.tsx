'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { ageText, label, payText, placeText } from '@/lib/corporate/format';
import type {
  CorporatePlace,
  CorporateTrackedJob,
} from '@/lib/corporate/types';
import { Icon } from '../shared/icons';
import { CorporateSignInLink } from '../shared/sign-in-link';
import { track } from '../shared/tracking-provider';

type Tab = 'saved' | 'applied';

function isPlaceFields(
  value: unknown,
): value is Pick<CorporatePlace, 'city' | 'countryCode'> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'city' in value &&
    (value.city === null || typeof value.city === 'string') &&
    'countryCode' in value &&
    (value.countryCode === null || typeof value.countryCode === 'string')
  );
}

function jobPlace(job: CorporateTrackedJob): string {
  const raw = 'places' in job ? job.places : undefined;
  const places = Array.isArray(raw)
    ? raw.filter(isPlaceFields).map((place) => ({
        slug: '',
        city: place.city,
        countryCode: place.countryCode,
      }))
    : [];
  if (places.length > 0 && places.some((place) => place.city)) {
    return placeText(places);
  }
  const fallback = places.length > 0 ? places : [job];
  return (
    job.city ??
    (job.workMode === 'REMOTE'
      ? label(job.workMode)
      : placeText(fallback) || (job.workMode ? label(job.workMode) : ''))
  );
}

function jobMeta(job: CorporateTrackedJob): string {
  const pay = job.removed ? null : payText(job);
  return [job.company.name, jobPlace(job), pay].filter(Boolean).join(' · ');
}

function trackedAgeText(job: CorporateTrackedJob, tab: Tab): string | null {
  const at = tab === 'saved' ? job.savedAt : job.appliedAt;
  if (!at || Number.isNaN(Date.parse(at))) return null;
  const age = ageText({ ...job, postedDate: at });
  const verb = tab === 'saved' ? 'Saved' : 'Applied';
  return `${verb} ${age === 'Today' ? 'today' : age}`;
}

function SavedJobsSkeleton() {
  return (
    <div
      className="corp-saved-list"
      role="status"
      aria-label="Loading your jobs"
    >
      {[1, 2].map((row) => (
        <div
          key={row}
          className="corp-card corp-saved-skeleton"
          aria-hidden="true"
        >
          <span className="corp-saved-skel-title" />
          <span className="corp-saved-skel-meta" />
          <div className="corp-saved-skel-actions">
            <span className="corp-saved-skel-btn" />
            <span className="corp-saved-skel-icon" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SavedJobCard({
  job,
  tab,
  busy,
  error,
  onApply,
  onRemove,
}: {
  job: CorporateTrackedJob;
  tab: Tab;
  busy: boolean;
  error?: string;
  onApply: (job: CorporateTrackedJob) => void;
  onRemove: (job: CorporateTrackedJob, trigger: HTMLButtonElement) => void;
}) {
  const removeLabel =
    tab === 'saved'
      ? `Remove ${job.title} from saved`
      : `Remove ${job.title} from applied`;

  if (job.removed) {
    return (
      <article className="corp-card corp-saved-card corp-saved-card-removed">
        <div className="corp-saved-info">
          <div className="corp-saved-head">
            <h2 className="corp-saved-title">{job.title}</h2>
            <span className="corp-saved-badge">Removed</span>
          </div>
          <p className="corp-saved-meta">{jobMeta(job)}</p>
          <p className="corp-saved-note">
            This job is no longer listed by the employer.
          </p>
        </div>
        <div className="corp-saved-actions">
          <button
            type="button"
            className="corp-button corp-button-quiet corp-saved-remove"
            aria-label={removeLabel}
            disabled={busy}
            onClick={(event) => onRemove(job, event.currentTarget)}
          >
            Remove
          </button>
        </div>
        {error && (
          <p className="corp-saved-error" role="alert">
            {error}
          </p>
        )}
      </article>
    );
  }

  const tracked = trackedAgeText(job, tab);

  return (
    <article className="corp-card corp-saved-card">
      <div className="corp-saved-info">
        <h2 className="corp-saved-title">
          <Link href={`/corporate/jobs/${job.slug}`}>{job.title}</Link>
        </h2>
        <p className="corp-saved-meta">{jobMeta(job)}</p>
        {tracked && <p className="corp-saved-note">{tracked}</p>}
      </div>
      <div className="corp-saved-actions">
        {job.applyUrl && (
          <a
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="corp-button corp-saved-apply"
            aria-label={`Apply for ${job.title} on company site (opens in a new tab)`}
            onClick={() => onApply(job)}
          >
            Apply
          </a>
        )}
        <button
          type="button"
          className="corp-saved-trash"
          aria-label={removeLabel}
          disabled={busy}
          onClick={(event) => onRemove(job, event.currentTarget)}
        >
          <Icon name="trash" />
        </button>
      </div>
      {error && (
        <p className="corp-saved-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

export function SavedJobs() {
  const { accountName, sessionChecked } = useWorkspace();
  const [tab, setTab] = useState<Tab>('saved');
  const [jobs, setJobs] = useState<CorporateTrackedJob[] | null>(null);
  const [error, setError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    saved: null,
    applied: null,
  });
  const activeTabRef = useRef<Tab>(tab);
  useEffect(() => {
    activeTabRef.current = tab;
  }, [tab]);

  useEffect(() => {
    if (!sessionChecked || accountName === null) {
      setJobs(null);
      setError(false);
      setRemoveErrors({});
      return;
    }
    let current = true;
    setJobs(null);
    setError(false);
    setRemoveErrors({});
    fetch('/api/corporate/tracking')
      .then((response) => {
        if (!response.ok) throw new Error('Load failed');
        return response.json() as Promise<{ data?: CorporateTrackedJob[] }>;
      })
      .then((body) => {
        if (!current) return;
        if (!Array.isArray(body?.data)) throw new Error('Invalid payload');
        setJobs(body.data);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [accountName, sessionChecked, retryKey]);

  const selectTab = (next: Tab) => {
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      selectTab(tab === 'saved' ? 'applied' : 'saved');
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectTab('saved');
    } else if (event.key === 'End') {
      event.preventDefault();
      selectTab('applied');
    }
  };

  const setBusy = (id: string, busy: boolean) =>
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });

  const handleApply = (job: CorporateTrackedJob) => {
    setBusy(job.id, true);
    void track(job.id, { applied: true })
      .then((response) => {
        if (!response.ok) return;
        const appliedAt = new Date().toISOString();
        setJobs((prev) =>
          prev
            ? prev.map((item) =>
                item.id === job.id && !item.appliedAt
                  ? { ...item, appliedAt }
                  : item,
              )
            : prev,
        );
      })
      .catch(() => null)
      .finally(() => setBusy(job.id, false));
  };

  const handleRemove = async (
    job: CorporateTrackedJob,
    trigger: HTMLButtonElement,
  ) => {
    const activeTab = tab;
    const errorKey = `${activeTab}:${job.id}`;
    setBusy(job.id, true);
    setRemoveErrors((prev) => {
      if (!prev[errorKey]) return prev;
      const next = { ...prev };
      delete next[errorKey];
      return next;
    });
    const response = await track(
      job.id,
      activeTab === 'saved' ? { saved: false } : { applied: false },
    ).catch(() => null);
    if (!response?.ok) {
      setRemoveErrors((prev) => ({
        ...prev,
        [errorKey]: 'Could not remove. Try again.',
      }));
    } else {
      const focused = document.activeElement;
      if (
        activeTabRef.current === activeTab &&
        (focused === trigger || focused === document.body || focused === null)
      ) {
        tabRefs.current[activeTab]?.focus();
      }
      setJobs((prev) =>
        prev
          ? prev.flatMap((item) => {
              if (item.id !== job.id) return [item];
              const updated =
                activeTab === 'saved'
                  ? { ...item, savedAt: null }
                  : { ...item, appliedAt: null };
              return updated.savedAt || updated.appliedAt ? [updated] : [];
            })
          : prev,
      );
    }
    setBusy(job.id, false);
  };

  if (!sessionChecked) return <SavedJobsSkeleton />;

  if (accountName === null) {
    return (
      <div className="corp-card corp-empty">
        <h2>Sign in to see your jobs</h2>
        <p className="corp-muted">
          Keep track of the roles you save or apply to.
        </p>
        <CorporateSignInLink className="corp-button">
          Sign in
        </CorporateSignInLink>
      </div>
    );
  }

  if (error) {
    return (
      <div className="corp-card corp-empty" role="alert">
        <h2>Could not load your jobs</h2>
        <p className="corp-muted">Check your connection and try again.</p>
        <button
          type="button"
          className="corp-button"
          onClick={() => setRetryKey((n) => n + 1)}
        >
          Try again
        </button>
      </div>
    );
  }

  if (jobs === null) return <SavedJobsSkeleton />;

  const savedJobs = jobs.filter((job) => job.savedAt !== null);
  const appliedJobs = jobs.filter((job) => job.appliedAt !== null);
  const visible = tab === 'saved' ? savedJobs : appliedJobs;

  return (
    <>
      <div className="corp-saved-tabs" role="tablist" aria-label="Your jobs">
        <button
          ref={(el) => {
            tabRefs.current.saved = el;
          }}
          id="corp-tab-saved"
          type="button"
          role="tab"
          aria-selected={tab === 'saved'}
          aria-controls="corp-panel-saved"
          tabIndex={tab === 'saved' ? 0 : -1}
          className="corp-saved-tab"
          onClick={() => setTab('saved')}
          onKeyDown={handleTabKeyDown}
        >
          Saved ({savedJobs.length})
        </button>
        <button
          ref={(el) => {
            tabRefs.current.applied = el;
          }}
          id="corp-tab-applied"
          type="button"
          role="tab"
          aria-selected={tab === 'applied'}
          aria-controls="corp-panel-applied"
          tabIndex={tab === 'applied' ? 0 : -1}
          className="corp-saved-tab"
          onClick={() => setTab('applied')}
          onKeyDown={handleTabKeyDown}
        >
          Applied ({appliedJobs.length})
        </button>
      </div>
      <section
        id={tab === 'saved' ? 'corp-panel-saved' : 'corp-panel-applied'}
        role="tabpanel"
        aria-labelledby={
          tab === 'saved' ? 'corp-tab-saved' : 'corp-tab-applied'
        }
        className="corp-saved-list"
      >
        {visible.length === 0 ? (
          <div className="corp-card corp-empty">
            <h2>
              {tab === 'saved' ? 'No saved jobs yet' : 'No applied jobs yet'}
            </h2>
            <p className="corp-muted">
              {tab === 'saved'
                ? 'Save roles while you browse to find them here.'
                : 'Roles you apply to from Hodivo will appear here.'}
            </p>
            <Link href="/corporate/jobs" className="corp-button">
              Browse jobs
            </Link>
          </div>
        ) : (
          visible.map((job) => (
            <SavedJobCard
              key={job.id}
              job={job}
              tab={tab}
              busy={busyIds.has(job.id)}
              error={removeErrors[`${tab}:${job.id}`]}
              onApply={handleApply}
              onRemove={(item, trigger) => void handleRemove(item, trigger)}
            />
          ))
        )}
      </section>
    </>
  );
}
