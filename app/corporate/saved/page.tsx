import type { Metadata } from 'next';
import { SavedJobs } from '@/components/corporate/saved/saved-jobs';

export const metadata: Metadata = {
  title: 'Your jobs',
  robots: { index: false, follow: false },
};

export default function CorporateSavedPage() {
  return (
    <div className="corp-page corp-saved-page">
      <header className="corp-page-header">
        <h1>Your jobs</h1>
        <p className="corp-subtitle">
          Saw a good role but had no time to apply? Find it here, with the ones
          you already applied to.
        </p>
      </header>
      <SavedJobs />
    </div>
  );
}
