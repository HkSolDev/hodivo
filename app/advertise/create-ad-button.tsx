'use client';

import React, { useRef } from 'react';
import Link from 'next/link';
import { SignInDialog } from '@/components/auth/sign-in-dialog';
import { useWorkspace } from '@/components/providers/workspace-provider';
import styles from './advertise.module.css';

const editorPath = '/advertise/new';

export function CreateAdButton({ inEditor = false }: { inEditor?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { accountName, sessionChecked } = useWorkspace();
  const signedOut = sessionChecked && accountName === null;
  const className = `button button-primary ${styles.createButton}`;

  return (
    <>
      {inEditor ? (
        <button
          className={className}
          type="button"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          Sign in to create an ad
        </button>
      ) : (
        <Link
          className={className}
          href={editorPath}
          aria-haspopup={signedOut ? 'dialog' : undefined}
          onClick={(event) => {
            if (
              signedOut &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault();
              dialog.current?.showModal();
            }
          }}
        >
          Create an ad
        </Link>
      )}
      <SignInDialog
        dialog={dialog}
        title="Get ready to advertise on Hodivo"
        message="Sign in to add your image and link and preview your ad."
        returnPath={editorPath}
      >
        <button
          className="button button-secondary"
          type="button"
          onClick={() => dialog.current?.close()}
        >
          {inEditor ? 'Cancel' : 'Back to previews'}
        </button>
      </SignInDialog>
    </>
  );
}
