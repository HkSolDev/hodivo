'use client';

import React, { useId, useState, type ReactNode, type RefObject } from 'react';
import {
  rememberSignInReturn,
  signInAndReturnToResource,
} from '@/frontend/google-sign-in';
import { GoogleIcon } from './auth-icons';
import styles from './sign-in-dialog.module.css';

export function SignInDialog({
  dialog,
  title,
  message,
  children,
  signedIn = false,
  signIn,
  keepPageOpen = false,
  returnPath,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  message: string;
  children: ReactNode;
  signedIn?: boolean;
  signIn?: () => Promise<void>;
  keepPageOpen?: boolean;
  returnPath?: string;
}) {
  const id = useId();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const localSignIn =
    process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_HODIVO_LOCAL_SIGN_IN === '1';

  async function continueWithGoogle() {
    setError('');
    setConnecting(true);
    try {
      if (signIn) await signIn();
      else await signInAndReturnToResource(returnPath);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Please try again.');
      setConnecting(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={id}
      aria-describedby={id + '-description'}
      onClose={() => setError('')}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        ) {
          event.currentTarget.close();
        }
      }}
    >
      <h2 id={id}>{title}</h2>
      <p id={id + '-description'}>{message}</p>
      <div className={styles.actions}>
        {!signedIn && (localSignIn || keepPageOpen) && (
          <a
            href={localSignIn ? '/api/auth/local-sign-in' : '/sign-in'}
            target={keepPageOpen ? '_blank' : undefined}
            rel={keepPageOpen ? 'noopener noreferrer' : undefined}
            className="button button-secondary"
            onClick={() => {
              if (localSignIn && returnPath) rememberSignInReturn(returnPath);
            }}
          >
            {!localSignIn && <GoogleIcon />}
            {localSignIn ? 'Open local sign-in' : 'Sign in with Google'}
          </a>
        )}
        {!signedIn && !localSignIn && !keepPageOpen && (
          <button
            type="button"
            className="button button-secondary"
            disabled={connecting}
            onClick={continueWithGoogle}
          >
            <GoogleIcon />
            {connecting ? 'Connecting…' : 'Continue with Google'}
          </button>
        )}
        {children}
      </div>
      <button
        type="button"
        className={styles.close}
        aria-label="Close"
        onClick={() => dialog.current?.close()}
      >
        ×
      </button>
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
