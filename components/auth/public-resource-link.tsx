'use client';

import React, { useRef, type ComponentPropsWithoutRef } from 'react';
import { useWorkspace } from '../providers/workspace-provider';
import { SignInDialog } from './sign-in-dialog';

export function PublicResourceLink({
  children,
  preparedFile = false,
  ...link
}: Omit<ComponentPropsWithoutRef<'a'>, 'onClick'> & {
  href: string;
  preparedFile?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { accountName, sessionChecked } = useWorkspace();
  const isDownload = link.download !== undefined;

  return (
    <>
      <a
        {...link}
        onClick={(event) => {
          if (
            event.defaultPrevented ||
            !sessionChecked ||
            accountName !== null ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          dialog.current?.showModal();
          if (dialog.current?.open) event.preventDefault();
        }}
      >
        {children}
      </a>
      <SignInDialog
        dialog={dialog}
        title={
          preparedFile
            ? 'Download your prepared file'
            : isDownload
              ? 'Keep your exam prep in one place'
              : 'Stay on top of your exams'
        }
        message={
          preparedFile
            ? accountName === null
              ? 'Sign in to save jobs and track mock test progress. Your file stays ready in this tab.'
              : 'Your file is ready to download.'
            : 'Sign in to save jobs and track your mock test progress on Hodivo.'
        }
        signedIn={preparedFile && accountName !== null}
        keepPageOpen={preparedFile}
      >
        <a
          href={link.href}
          download={link.download}
          target={link.target}
          rel={link.rel}
          className="button button-secondary"
          onClick={() => dialog.current?.close()}
        >
          {preparedFile && accountName !== null
            ? 'Download file'
            : isDownload
              ? 'Download without signing in'
              : 'Open official site without signing in'}
        </a>
      </SignInDialog>
    </>
  );
}
