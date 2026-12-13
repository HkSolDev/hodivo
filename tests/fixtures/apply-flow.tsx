import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceProvider } from '../../components/providers/workspace-provider';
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
    </main>
  </WorkspaceProvider>,
);
