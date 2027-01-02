'use client';

import { Fragment } from 'react';
import type { CorporateListCard } from '@/lib/corporate/types';
import { useFeedLoader, type LoadPage } from '../../use-feed-loader';
import {
  DisplayAdPlacement,
  planExamUpdatesAdPreview,
} from '../../jobs/ad-placement-preview';
import { CorporateJobCard } from './job-card';

export function JobFeed({
  initialJobs,
  initialCursor,
  loadPage,
}: {
  initialJobs: CorporateListCard[];
  initialCursor: number | null;
  loadPage: LoadPage<CorporateListCard, number>;
}) {
  const { batches, controls } = useFeedLoader({
    initialIds: initialJobs.map(({ id }) => id),
    initialCursor,
    loadPage,
    className: 'corp-pages',
    buttonClassName: 'corp-button corp-button-quiet',
  });
  const jobs = [...initialJobs, ...batches.flatMap((batch) => batch.items)];
  const { adIndices, houseAdIndices } = planExamUpdatesAdPreview(jobs.length);
  return (
    <>
      <div className="corp-list">
        {jobs.map((job, index) => (
          <Fragment key={job.id}>
            <CorporateJobCard job={job} />
            {adIndices.has(index) && (
              <DisplayAdPlacement
                placement="corporate-jobs-feed"
                houseAd={houseAdIndices.has(index)}
              />
            )}
          </Fragment>
        ))}
      </div>
      {controls}
    </>
  );
}
