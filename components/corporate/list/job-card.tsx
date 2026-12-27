import Link from 'next/link';
import { HideableCard } from './hideable-card';
import { SaveButton } from '../shared/save-button';
import {
  ageText,
  label,
  payText,
  placeText,
  postedText,
} from '@/lib/corporate/format';
import type { CorporateCard, CorporateListCard } from '@/lib/corporate/types';

export function CorporateJobCard({
  job,
}: {
  job: CorporateCard | CorporateListCard;
}) {
  const shared = 'places' in job ? job : null;
  const places = placeText(shared ? shared.places : [job]);
  const mode = shared?.workModeVaries
    ? 'Work mode varies by city'
    : job.workMode && label(job.workMode);
  const pay = shared?.payVaries ? 'Pay varies by city' : payText(job);
  // A remote job with no city would otherwise read "Remote" twice.
  const locationParts = [...new Set([places, mode].filter(Boolean))];
  const age = ageText(job);

  return (
    <HideableCard
      cardKey={`${job.company.name}|${job.title}`}
      title={job.title}
      save={<SaveButton jobId={job.id} title={job.title} />}
    >
      <h3>
        <Link href={`/corporate/jobs/${job.slug}`}>{job.title}</Link>
      </h3>
      <p className="corp-company">{job.company.name}</p>
      <div className="corp-meta-row">
        <div className="corp-location">
          {locationParts.length > 0 ? (
            locationParts.map((part) => <span key={part}>{part}</span>)
          ) : (
            <span>Location not stated</span>
          )}
        </div>
        <span className={pay ? 'corp-pay' : 'corp-pay corp-pay-missing'}>
          {pay ?? 'Pay not stated'}
        </span>
        <span className="corp-meta-age" title={postedText(job)}>
          {age}
        </span>
      </div>
    </HideableCard>
  );
}
