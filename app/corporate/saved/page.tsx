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
          Keep track of roles you saved or applied to.
        </p>
      </header>
      <SavedJobs />
    </div>
  );
}
