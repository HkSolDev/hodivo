import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceProvider } from '../../components/providers/workspace-provider';
import { PublicResourceLink } from '../../components/auth/public-resource-link';
import { AuthBar } from '../../components/auth/auth-bar';
import { ApplyJobButton } from '../../components/jobs/apply-job-button';

const officialUrl =
  new URLSearchParams(window.location.search).get('official') ||
  'https://official.example.test/apply';

const isJobPage = window.location.pathname.startsWith('/jobs/');

createRoot(document.getElementById('root')!).render(
  <WorkspaceProvider>
    <AuthBar />
    <main>
      {isJobPage ? <ApplyJobButton id="job-1" applyUrl={officialUrl} /> : null}
      {window.location.pathname === '/exam-updates/test-result' && (
        <>
          <PublicResourceLink
            href={officialUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Check result
          </PublicResourceLink>
          <PublicResourceLink href="/paper.pdf" download>
            Download PDF
          </PublicResourceLink>
          <PublicResourceLink
            href="/paper.pdf"
            download="prepared.pdf"
            preparedFile
          >
            Download prepared file
          </PublicResourceLink>
        </>
      )}
    </main>
  </WorkspaceProvider>,
);
