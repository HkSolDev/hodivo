'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { JobCard } from '@/components/jobs/job-card';
import { JobListSkeleton } from '@/components/jobs/job-list-skeleton';
import {
  fetchSavedJobs,
  type SavedJobItem,
  type SavedJobsResponse,
} from '@/frontend/saved-jobs-api';
import {
  fetchAppliedJobs,
  type AppliedJobItem,
  type AppliedJobsResponse,
} from '@/frontend/applied-jobs-api';
import savedStyles from './saved-jobs-view.module.css';
import styles from './profile-jobs-section.module.css';

function formatShortDate(raw: string | null): string | null {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

function isDeadlinePassed(dateStr: string | null): boolean {
  if (!dateStr) return false;
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return dateStr < today;
}

export function ProfileJobsSection() {
  const { sessionVersion } = useWorkspace();
  return <ProfileJobsContent key={sessionVersion} />;
}

function ProfileJobsContent() {
  const { accountName, sessionChecked, unsaveJob, applyJob, appliedVersion } =
    useWorkspace();
  const [activeTab, setActiveTab] = useState<'saved' | 'applied'>('saved');

  const [savedPage, setSavedPage] = useState(1);
  const [savedLoading, setSavedLoading] = useState(true);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [savedData, setSavedData] = useState<SavedJobsResponse | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [appliedPage, setAppliedPage] = useState(1);
  const [appliedLoading, setAppliedLoading] = useState(true);
  const [appliedError, setAppliedError] = useState<string | null>(null);
  const [appliedData, setAppliedData] = useState<AppliedJobsResponse | null>(
    null,
  );

  const savedReqRef = useRef(0);
  const appliedReqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      savedReqRef.current += 1;
      appliedReqRef.current += 1;
    };
  }, []);

  const loadSaved = useCallback(async (targetPage: number) => {
    const req = ++savedReqRef.current;
    setSavedLoading(true);
    setSavedError(null);
    try {
      const result = await fetchSavedJobs(targetPage);
      if (!mountedRef.current || req !== savedReqRef.current) return;
      const lastPage = Math.max(1, result.pagination.totalPages);
      if (targetPage > lastPage) {
        setSavedPage(lastPage);
        return;
      }
      setSavedData(result);
    } catch (err) {
      if (!mountedRef.current || req !== savedReqRef.current) return;
      setSavedError(
        err instanceof Error ? err.message : 'Couldn’t load saved jobs.',
      );
    } finally {
      if (mountedRef.current && req === savedReqRef.current) {
        setSavedLoading(false);
      }
    }
  }, []);

  const loadApplied = useCallback(async (targetPage: number) => {
    const req = ++appliedReqRef.current;
    setAppliedLoading(true);
    setAppliedError(null);
    try {
      const result = await fetchAppliedJobs(targetPage);
      if (!mountedRef.current || req !== appliedReqRef.current) return;
      const lastPage = Math.max(1, result.pagination.totalPages);
      if (targetPage > lastPage) {
        setAppliedPage(lastPage);
        return;
      }
      setAppliedData(result);
    } catch (err) {
      if (!mountedRef.current || req !== appliedReqRef.current) return;
      setAppliedError(
        err instanceof Error ? err.message : 'Couldn’t load applied jobs.',
      );
    } finally {
      if (mountedRef.current && req === appliedReqRef.current) {
        setAppliedLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (sessionChecked && accountName !== null) {
      void loadSaved(savedPage);
    } else if (sessionChecked && accountName === null) {
      setSavedLoading(false);
    }
  }, [savedPage, sessionChecked, accountName, appliedVersion, loadSaved]);

  useEffect(() => {
    if (sessionChecked && accountName !== null) {
      void loadApplied(appliedPage);
    } else if (sessionChecked && accountName === null) {
      setAppliedLoading(false);
    }
  }, [appliedPage, sessionChecked, accountName, appliedVersion, loadApplied]);

  if (sessionChecked && accountName === null) {
    return null;
  }

  const handleRemoveSaved = async (jobId: string) => {
    if (busyId) return;
    setBusyId(jobId);
    setSavedError(null);
    try {
      await unsaveJob(jobId);
      if (!mountedRef.current) return;
      const total = Math.max(0, (savedData?.pagination.totalItems ?? 1) - 1);
      const lastPage = Math.max(
        1,
        Math.ceil(total / (savedData?.pagination.pageSize ?? 20)),
      );
      if (savedPage > lastPage) setSavedPage(lastPage);
      else await loadSaved(savedPage);
    } catch (err) {
      if (!mountedRef.current) return;
      setSavedError(
        err instanceof Error ? err.message : 'Couldn’t remove job from saved.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkApplied = async (jobId: string) => {
    if (busyId) return;
    setBusyId(jobId);
    setSavedError(null);
    try {
      await applyJob(jobId);
      if (!mountedRef.current) return;
      setSavedData((prev) =>
        prev
          ? {
              ...prev,
              data: prev.data.filter((item) => item.id !== jobId),
              pagination: {
                ...prev.pagination,
                totalItems: Math.max(0, prev.pagination.totalItems - 1),
              },
            }
          : prev,
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setSavedError(
        err instanceof Error ? err.message : 'Couldn’t mark job as applied.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const savedJobs = savedData?.data ?? [];
  const savedTotal = savedData?.pagination.totalItems ?? 0;
  const savedTotalPages = savedData?.pagination.totalPages ?? 0;
  const showSavedSkeleton = !savedData && (!sessionChecked || savedLoading);

  const appliedJobs = appliedData?.data ?? [];
  const appliedTotal = appliedData?.pagination.totalItems ?? 0;
  const appliedTotalPages = appliedData?.pagination.totalPages ?? 0;
  const showAppliedSkeleton =
    !appliedData && (!sessionChecked || appliedLoading);

  return (
    <section className={styles.section} aria-labelledby="my-jobs-heading">
      <div className={styles.workspaceHeader}>
        <h2 id="my-jobs-heading" className={styles.workspaceTitle}>
          My Jobs
        </h2>
      </div>

      <div className={styles.mobileSwitch} role="tablist" aria-label="My Jobs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'saved'}
          className={styles.switchTab}
          onClick={() => setActiveTab('saved')}
        >
          Saved <span className={styles.count}>{savedTotal}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'applied'}
          className={styles.switchTab}
          onClick={() => setActiveTab('applied')}
        >
          Applied <span className={styles.count}>{appliedTotal}</span>
        </button>
      </div>

      <div className={styles.columns}>
        <div
          className={`${styles.column} ${activeTab !== 'saved' ? styles.columnHiddenMobile : ''}`}
          aria-labelledby="profile-saved-heading"
        >
          <div className={styles.columnHeader}>
            <h3 id="profile-saved-heading">Saved</h3>
            <span className={styles.count}>{savedTotal}</span>
          </div>

          {showSavedSkeleton ? (
            <JobListSkeleton
              count={2}
              className={styles.list}
              label="Loading your saved jobs…"
              showActions
            />
          ) : savedError && !savedData ? (
            <div className="panel">
              <div className="notice notice-error" role="alert">
                {savedError}
              </div>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void loadSaved(savedPage)}
              >
                Try again
              </button>
            </div>
          ) : !savedJobs.length ? (
            <div className={`panel ${savedStyles.empty}`}>
              <h3>Your shortlist starts here</h3>
              <p>Use Save on any job. You’ll find it here when you return.</p>
              <Link className="button button-primary" href="/#jobs">
                Explore jobs
              </Link>
            </div>
          ) : (
            <>
              {savedError && (
                <div className="notice notice-error" role="alert">
                  {savedError}
                </div>
              )}
              <div className={styles.list}>
                {savedJobs.map((job: SavedJobItem) => {
                  const expired = isDeadlinePassed(job.applicationLastDate);
                  const deadlineLabel = formatShortDate(
                    job.applicationLastDate,
                  );
                  return (
                    <JobCard
                      key={job.id}
                      job={job}
                      matchSummary={
                        expired ? (
                          <span className={savedStyles.deadlineClosed}>
                            Application deadline closed
                          </span>
                        ) : deadlineLabel ? (
                          <span className={styles.savedDeadline}>
                            Apply by {deadlineLabel}
                          </span>
                        ) : undefined
                      }
                      actions={
                        <div className={styles.cardActions}>
                          <button
                            type="button"
                            className="button button-primary"
                            disabled={busyId !== null}
                            onClick={() => void handleMarkApplied(job.id)}
                          >
                            {busyId === job.id
                              ? 'Updating…'
                              : 'Mark as applied'}
                          </button>
                          <button
                            type="button"
                            className={`button button-secondary ${styles.quietAction}`}
                            disabled={busyId !== null}
                            onClick={() => void handleRemoveSaved(job.id)}
                          >
                            Remove from saved
                          </button>
                        </div>
                      }
                    />
                  );
                })}
              </div>
              {savedTotalPages > 1 && (
                <nav className={styles.pagination} aria-label="Saved job pages">
                  {savedPage > 1 && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setSavedPage((p) => Math.max(1, p - 1))}
                    >
                      ← Previous
                    </button>
                  )}
                  <span className="small muted">
                    Page {savedPage} of {savedTotalPages}
                  </span>
                  {savedPage < savedTotalPages && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setSavedPage((p) => p + 1)}
                    >
                      Next →
                    </button>
                  )}
                </nav>
              )}
            </>
          )}
        </div>

        <div
          className={`${styles.column} ${activeTab !== 'applied' ? styles.columnHiddenMobile : ''}`}
          aria-labelledby="profile-applied-heading"
        >
          <div className={styles.columnHeader}>
            <h3 id="profile-applied-heading">Applied</h3>
            <span className={styles.count}>{appliedTotal}</span>
          </div>

          {showAppliedSkeleton ? (
            <JobListSkeleton
              count={2}
              className={styles.list}
              label="Loading your applied jobs…"
            />
          ) : appliedError && !appliedData ? (
            <div className="panel">
              <div className="notice notice-error" role="alert">
                {appliedError}
              </div>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void loadApplied(appliedPage)}
              >
                Try again
              </button>
            </div>
          ) : !appliedJobs.length ? (
            <div className={`panel ${savedStyles.empty}`}>
              <h3>No applied jobs yet</h3>
              <p>
                Jobs you apply to on the official site will appear here for
                reference.
              </p>
              <Link className="button button-primary" href="/#jobs">
                Explore jobs
              </Link>
            </div>
          ) : (
            <>
              {appliedError && (
                <div className="notice notice-error" role="alert">
                  {appliedError}
                </div>
              )}
              <div className={styles.list}>
                {appliedJobs.map((job: AppliedJobItem) => {
                  const appliedLabel = formatShortDate(job.appliedAt);
                  return (
                    <JobCard
                      key={job.id}
                      job={job}
                      matchSummary={
                        <span className={styles.appliedDate}>
                          {appliedLabel
                            ? `Applied on ${appliedLabel}`
                            : 'Applied'}
                        </span>
                      }
                    />
                  );
                })}
              </div>
              {appliedTotalPages > 1 && (
                <nav
                  className={styles.pagination}
                  aria-label="Applied job pages"
                >
                  {appliedPage > 1 && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setAppliedPage((p) => Math.max(1, p - 1))}
                    >
                      ← Previous
                    </button>
                  )}
                  <span className="small muted">
                    Page {appliedPage} of {appliedTotalPages}
                  </span>
                  {appliedPage < appliedTotalPages && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setAppliedPage((p) => p + 1)}
                    >
                      Next →
                    </button>
                  )}
                </nav>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
