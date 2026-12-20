'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useWorkspace } from '../providers/workspace-provider';
import { SignInDialog } from '../auth/sign-in-dialog';
import { JobActionIcon } from './job-action-icon';
import {
  clearPendingApplyIntent,
  isGuestApplyPreferred,
  readPendingApplyIntent,
  rememberGuestApply,
  savePendingApplyIntent,
  startGoogleSignIn,
} from '@/frontend/google-sign-in';
import styles from './apply-job-button.module.css';

const RESUME_TRACKING_TIMEOUT_MS = 2000;

export function ApplyJobButton({
  id,
  applyUrl,
  className,
}: {
  id: string;
  applyUrl: string;
  className?: string;
}) {
  const { accountName, sessionChecked, isJobApplied, applyJob } =
    useWorkspace();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [appliedSuccess, setAppliedSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resumedRef = useRef(false);
  const queuedApplyWhileLoadingRef = useRef(false);

  const openOfficialInNewTab = useCallback(() => {
    window.open(applyUrl, '_blank', 'noopener,noreferrer');
  }, [applyUrl]);

  const recordApply = useCallback(async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await applyJob(id);
      setAppliedSuccess(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} You can still use the official link below.`
          : 'Couldn’t mark job as applied. You can still use the official link below.',
      );
    } finally {
      setPending(false);
    }
  }, [applyJob, id, pending]);

  // If clicked while session was still loading, record Apply once sign-in is confirmed.
  useEffect(() => {
    if (!sessionChecked || !queuedApplyWhileLoadingRef.current) return;
    queuedApplyWhileLoadingRef.current = false;
    if (accountName !== null) {
      void recordApply();
    }
  }, [sessionChecked, accountName, recordApply]);

  // Resume pending Apply after Google sign-in returns to this job page.
  useEffect(() => {
    if (!sessionChecked || accountName === null || resumedRef.current) return;
    const intent = readPendingApplyIntent();
    if (!intent || intent.jobId !== id) return;
    const currentPath = window.location.pathname + window.location.search;
    if (intent.returnPath !== currentPath) return;
    resumedRef.current = true;
    clearPendingApplyIntent();

    let cancelled = false;
    const finishResume = async () => {
      setPending(true);
      setError(null);
      try {
        await Promise.race([
          applyJob(id).then(() => {
            if (!cancelled) setAppliedSuccess(true);
          }),
          new Promise<void>((resolve) =>
            setTimeout(resolve, RESUME_TRACKING_TIMEOUT_MS),
          ),
        ]);
      } catch {
        // Proceed to the official application even if tracking fails.
      } finally {
        if (!cancelled) {
          setPending(false);
          window.location.assign(applyUrl);
        }
      }
    };
    void finishResume();
    return () => {
      cancelled = true;
    };
  }, [sessionChecked, accountName, id, applyUrl, applyJob]);

  const handleApplyClick = () => {
    setError(null);
    if (!sessionChecked) {
      queuedApplyWhileLoadingRef.current = true;
      openOfficialInNewTab();
      return;
    }
    if (accountName === null) {
      if (isGuestApplyPreferred()) {
        openOfficialInNewTab();
        return;
      }
      dialog.current?.showModal();
      return;
    }
    openOfficialInNewTab();
    void recordApply();
  };

  const handleGoogleContinue = async () => {
    try {
      const returnPath = window.location.pathname + window.location.search;
      savePendingApplyIntent(id, returnPath);
      await startGoogleSignIn();
    } catch (err) {
      clearPendingApplyIntent();
      throw err;
    }
  };

  const alreadyApplied = appliedSuccess || isJobApplied(id);

  return (
    <>
      <button
        type="button"
        className={`${styles.trigger} ${className ?? ''}`}
        disabled={pending}
        onClick={handleApplyClick}
      >
        {pending ? 'Applying…' : 'Apply on official site'}
        <JobActionIcon name="external" />
      </button>

      <SignInDialog
        dialog={dialog}
        title="Find this job again later"
        message="Sign in with Google to add this job to your Applied list, then continue to the official application."
        signIn={handleGoogleContinue}
      >
        <a
          href={applyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="button button-secondary"
          onClick={() => {
            rememberGuestApply();
            dialog.current?.close();
          }}
        >
          Apply as guest
        </a>
      </SignInDialog>

      {alreadyApplied && (
        <p className={`${styles.status} ${styles.success}`} role="status">
          Marked as applied.{' '}
          <a href={applyUrl} target="_blank" rel="noopener noreferrer">
            Open official application page
          </a>
        </p>
      )}

      {error && (
        <p className={`${styles.status} ${styles.error}`} role="alert">
          {error}{' '}
          <a href={applyUrl} target="_blank" rel="noopener noreferrer">
            Open official application page
          </a>
        </p>
      )}
    </>
  );
}
