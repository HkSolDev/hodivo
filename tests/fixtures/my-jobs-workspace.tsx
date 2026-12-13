import React from 'react';
import { createRoot } from 'react-dom/client';
import { WorkspaceProvider } from '../../components/providers/workspace-provider';
import { AuthBar } from '../../components/auth/auth-bar';
import { ProfileJobsSection } from '../../components/results/profile-jobs-section';

createRoot(document.getElementById('root')!).render(
  <WorkspaceProvider>
    <AuthBar />
    <main>
      <ProfileJobsSection />
    </main>
  </WorkspaceProvider>,
);
