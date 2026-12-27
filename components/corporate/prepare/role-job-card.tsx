import Link from 'next/link';
import {
  ageText,
  label,
  payText,
  placeText,
  postedText,
} from '@/lib/corporate/format';
import type { CorporateCard } from '@/lib/corporate/types';

export function RoleJobCard({ job }: { job: CorporateCard }) {
  const place = placeText([job]);
  const mode = job.workMode && label(job.workMode);
  const pay = payText(job);
  const age = ageText(job);
  const line = [job.company.name, place].filter(Boolean).join(' · ');
  const meta = [mode, pay, age].filter(Boolean);

  return (
    <article className="corp-card corp-prep-job-card">
      <h3>
        <Link href={`/corporate/jobs/${job.slug}`}>{job.title}</Link>
      </h3>
      <p className="corp-prep-job-company">{line}</p>
      <p className="corp-prep-job-meta" title={postedText(job)}>
        {meta.join(' · ')}
      </p>
    </article>
  );
}
