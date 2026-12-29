import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { JobActions } from '@/components/corporate/job/job-actions';
import { JobFacts } from '@/components/corporate/job/job-facts';
import { RelatedJobs } from '@/components/corporate/job/related-jobs';
import { ShareButton } from '@/components/corporate/job/share-button';
import { TrackingProvider } from '@/components/corporate/shared/tracking-provider';
import { readJob } from '@/lib/corporate/api';
import { corporateJobJsonLd } from '@/lib/corporate/job-jsonld';
import {
  ageText,
  dateText,
  label,
  payText,
  placeText,
  postedText,
} from '@/lib/corporate/format';
import { Icon } from '@/components/corporate/shared/icons';
import { jsonLdHtml } from '@/lib/json-ld';

type Props = { params: Promise<{ slug: string }> };

// Metadata and the page need the same job; read it once per request.
const load = cache(readJob);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const found = await load(slug);
  if (!found) return { title: 'Job not listed', robots: { index: false } };
  return publicPageMetadata({
    title: found.job.seoTitle,
    description: found.job.seoDescription,
    pathname: `/corporate/jobs/${found.job.slug}`,
    origin: process.env.SITE_URL,
    robots: found.job.indexable ? undefined : { index: false },
  });
}

export default async function CorporateJobDetail({ params }: Props) {
  const { slug } = await params;
  const found = await load(slug);
  // ponytail: removed jobs answer 404, not 410; Next pages cannot send 410.
  if (!found) notFound();
  const { job, otherPlaces, similar, fromCompany, prepare } = found;
  const pay = payText(job);
  const locationText =
    [...new Set([placeText([job]), job.workMode && label(job.workMode)])]
      .filter(Boolean)
      .join(' · ') || 'Location not stated';
  const age = ageText(job);
  const listedLabel = job.postedDate ? `Posted ${age.toLowerCase()}` : age;
  const schemas = corporateJobJsonLd(job, process.env.SITE_URL);

  return (
    <article className="corp-job">
      {schemas.map((schema, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdHtml(schema),
          }}
        />
      ))}
      <Link href="/corporate/jobs" className="corp-back">
        <Icon name="back" size={16} />
        <span>All jobs</span>
      </Link>

      <div className="corp-card corp-job-head">
        <header className="corp-job-title">
          <h1>{job.title}</h1>
          <p className="corp-company">{job.company.name}</p>
          <p className="corp-job-meta">
            <span>{locationText}</span>
            {pay && <span className="corp-pay">{pay}</span>}
            <span title={postedText(job)}>{listedLabel}</span>
            <span className="corp-checked">
              Last checked {dateText(job.lastCheckedAt)}
            </span>
          </p>
          {otherPlaces.length > 0 && (
            <div className="corp-other-places">
              <span className="corp-muted">Also in</span>
              {otherPlaces.map((place) => (
                <Link
                  key={place.slug}
                  href={`/corporate/jobs/${place.slug}`}
                  className="corp-place-link"
                >
                  {placeText([place]) || 'Another location'}
                </Link>
              ))}
            </div>
          )}
        </header>
        <TrackingProvider>
          <JobActions
            jobId={job.id}
            title={job.title}
            applyUrl={job.applyUrl}
          />
        </TrackingProvider>
      </div>

      <JobFacts job={job} />

      {prepare.stages.length > 0 && (
        <section className="corp-card corp-block" aria-labelledby="prepare">
          <div className="corp-section-head">
            <h2 id="prepare">Prepare for this role</h2>
            <Link
              href={`/corporate/prepare/${prepare.slug}`}
              className="corp-text-link"
            >
              Full role path →
            </Link>
          </div>
          <ol className="corp-stage-grid">
            {prepare.stages.map((stage, index) => (
              <li key={`${index}-${stage}`}>
                <span className="corp-stage-label">Stage {index + 1}</span>
                <span className="corp-stage-name">{stage}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="corp-related">
        <RelatedJobs title="Similar jobs" jobs={similar} showCompany />
        <RelatedJobs title={`More from ${job.company.name}`} jobs={fromCompany}>
          <ShareButton title={`${job.title} at ${job.company.name}`} />
        </RelatedJobs>
      </div>
    </article>
  );
}
