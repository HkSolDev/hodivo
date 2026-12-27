import Link from 'next/link';
import { useId } from 'react';
import { placeText } from '@/lib/corporate/format';
import type { CorporateCard } from '@/lib/corporate/types';

export function RelatedJobs({
  title,
  jobs,
  showCompany,
  children,
}: {
  title: string;
  jobs: CorporateCard[];
  showCompany?: boolean;
  children?: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="corp-card corp-block" aria-labelledby={headingId}>
      <h2 id={headingId} className="corp-related-heading">
        {title}
      </h2>
      {jobs.length ? (
        <ul className="corp-rows">
          {jobs.map((job) => {
            const place = placeText([job]);
            return (
              <li key={job.id}>
                <Link href={`/corporate/jobs/${job.slug}`}>
                  <span className="corp-row-title">
                    {job.title}
                    {showCompany && ` · ${job.company.name}`}
                  </span>
                  {place && (
                    <span className="corp-muted corp-row-place">{place}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="corp-muted corp-empty-rows">No other open jobs.</p>
      )}
      {children && <div className="corp-card-footer">{children}</div>}
    </section>
  );
}
