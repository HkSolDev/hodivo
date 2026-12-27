'use client';

// Save and Apply. Government SaveJobButton uses different tables, so it is not
// reused; both rules are the same: tracking needs an account, applying does not.
import { useId, useRef } from 'react';
import { SaveButton } from '../shared/save-button';
import { CorporateSignInLink } from '../shared/sign-in-link';
import { track, useTracking } from '../shared/tracking-provider';
import { Icon } from '../shared/icons';

export function JobActions({
  jobId,
  title,
  applyUrl,
}: {
  jobId: string;
  title: string;
  applyUrl: string;
}) {
  const { signedIn } = useTracking();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const renderApplyLink = (quiet = false) => (
    <a
      className={
        quiet ? 'corp-button corp-button-quiet' : 'corp-button corp-apply-btn'
      }
      href={applyUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={
        signedIn
          ? `Apply for ${title} on company site (opens in a new tab)`
          : `Continue to the job: ${title} (opens in a new tab)`
      }
      onClick={() => {
        if (signedIn) void track(jobId, { applied: true }).catch(() => {});
        dialog.current?.close();
      }}
    >
      {signedIn ? (
        <>
          <span>Apply</span>
          <Icon name="external" size={16} />
        </>
      ) : (
        'Continue to the job'
      )}
    </a>
  );

  return (
    <div className="corp-actions">
      {signedIn ? (
        renderApplyLink()
      ) : (
        <>
          <button
            type="button"
            className="corp-button corp-apply-btn"
            onClick={() => dialog.current?.showModal()}
          >
            Apply
          </button>
          <dialog
            ref={dialog}
            className="corp-dialog corp-apply-dialog"
            aria-labelledby={titleId}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                event.currentTarget.close();
              }
            }}
          >
            {/* Inner wrapper prevents clicking dialog padding from closing it. */}
            <div className="corp-dialog-body">
              <div className="corp-dialog-header">
                <h2 id={titleId}>Track this application?</h2>
                <button
                  type="button"
                  className="corp-dialog-close"
                  aria-label="Close"
                  onClick={() => dialog.current?.close()}
                >
                  <Icon name="close" size={20} />
                </button>
              </div>
              <p>
                Sign in to keep a record of the jobs you apply to, so you do not
                lose track or apply twice.
              </p>
              <CorporateSignInLink className="corp-button">
                Sign in to track it
              </CorporateSignInLink>
              {renderApplyLink(true)}
              <form method="dialog">
                <button className="corp-text-button">Cancel</button>
              </form>
            </div>
          </dialog>
        </>
      )}
      <SaveButton jobId={jobId} title={title} />
    </div>
  );
}
