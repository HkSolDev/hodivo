import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { publicPageMetadata } from '@/components/jobs/job-sharing';
import { RoleJobCard } from '@/components/corporate/prepare/role-job-card';
import {
  RoleProgressBar,
  StageDoneButton,
  StageNumber,
} from '@/components/corporate/prepare/role-progress';
import { StageVideo } from '@/components/corporate/prepare/stage-video';
import { Icon } from '@/components/corporate/shared/icons';
import { readRole, readRoles } from '@/lib/corporate/api';
import { plural, stageDoneKey } from '@/lib/corporate/prepare';
import { idFromRoleSlug } from '@/src/lib/corporate-jobs/role-slug';

type Props = { params: Promise<{ slug: string }> };

const loadRole = cache(readRole);
const isHttpUrl = (value: string) => /^https?:\/\//i.test(value);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const role = await loadRole(slug);
  if (!role) return { title: 'Role not found', robots: { index: false } };
  return publicPageMetadata({
    title: `${role.name} learning path`,
    description: `${plural(role.stages.length, 'stage')} to prepare for ${role.name} roles, with videos, reading, and practice checkpoints.`,
    pathname: `/corporate/prepare/${role.slug}`,
    origin: process.env.SITE_URL,
  });
}

export default async function CorporateRolePage({ params }: Props) {
  const { slug } = await params;
  const [role, roleList] = await Promise.all([
    loadRole(slug),
    readRoles().catch(() => null),
  ]);
  if (!role) notFound();

  const roleId = idFromRoleSlug(role.slug) ?? role.slug;
  const stageKeys = role.stages.map((stage) => stage.key);
  const totalJobs =
    roleList?.roles.find((entry) => entry.slug === role.slug)?.jobs ??
    role.jobs.length;
  const jobsHref = `/corporate/jobs?country=&role=${encodeURIComponent(role.slug)}`;

  return (
    <article className="corp-page corp-role-page">
      <Link href="/corporate/prepare" className="corp-back">
        <Icon name="back" size={16} />
        <span>All roles</span>
      </Link>

      <header className="corp-page-header">
        <h1>{role.name}</h1>
        <p className="corp-subtitle">
          {plural(role.stages.length, 'stage')} · tap any video to play it on
          this page
        </p>
        <RoleProgressBar roleId={roleId} stageKeys={stageKeys} />
      </header>

      <div className="corp-prep-stages">
        {role.stages.map((stage, index) => {
          const entryKey = stageDoneKey(roleId, stage.key);
          const links = stage.links.filter((link) => isHttpUrl(link.url));
          return (
            <details
              key={stage.key}
              name="corp-stage"
              className="corp-card corp-prep-stage"
              open={index === 0}
            >
              <summary className="corp-prep-summary">
                <StageNumber entryKey={entryKey} number={index + 1} />
                <span className="corp-prep-stage-title">{stage.title}</span>
                <Icon
                  name="chevron"
                  size={18}
                  className="corp-icon corp-prep-chevron"
                />
              </summary>

              <div className="corp-prep-body">
                {stage.summary && (
                  <p className="corp-prep-intro">{stage.summary}</p>
                )}

                <div className="corp-prep-two-col">
                  <div>
                    <h2 className="corp-prep-eyebrow">Why it matters</h2>
                    <p>{stage.whyItMatters}</p>
                  </div>
                  {stage.skills.length > 0 && (
                    <div>
                      <h2 className="corp-prep-eyebrow">What to master</h2>
                      <ul className="corp-prep-skills">
                        {stage.skills.map((skill) => (
                          <li key={skill}>{skill}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {stage.videos.length > 0 && (
                  <div className="corp-prep-section">
                    <h2 className="corp-prep-eyebrow">
                      Videos (tap to play on page)
                    </h2>
                    <div className="corp-prep-videos">
                      {stage.videos.map((video) => (
                        <StageVideo key={video.youtubeId} video={video} />
                      ))}
                    </div>
                  </div>
                )}

                {links.length > 0 && (
                  <div className="corp-prep-section">
                    <h2 className="corp-prep-eyebrow">Reading</h2>
                    <ul className="corp-prep-links">
                      {links.map((link) => (
                        <li key={link.url}>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <span className="corp-prep-link-text">
                              <span className="corp-prep-link-title">
                                {link.title}
                              </span>
                              <span className="corp-prep-link-source">
                                {link.source}
                              </span>
                            </span>
                            <Icon name="external" size={15} />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="corp-prep-check">
                  {stage.checkpoint && (
                    <div className="corp-prep-check-text">
                      <h2 className="corp-prep-eyebrow">Check yourself</h2>
                      <p>{stage.checkpoint}</p>
                    </div>
                  )}
                  <StageDoneButton
                    entryKey={entryKey}
                    stageTitle={stage.title}
                  />
                </div>
              </div>
            </details>
          );
        })}
      </div>

      <section className="corp-prep-jobs" aria-labelledby="role-jobs">
        <div className="corp-section-head">
          <h2 id="role-jobs">Jobs for {role.name}</h2>
          {totalJobs > 0 && (
            <Link href={jobsHref} className="corp-text-link">
              See all {plural(totalJobs, 'job')} →
            </Link>
          )}
        </div>
        {role.jobs.length > 0 ? (
          <div className="corp-prep-job-grid">
            {role.jobs.map((job) => (
              <RoleJobCard key={job.id} job={job} />
            ))}
          </div>
        ) : (
          <p className="corp-muted">No open jobs for this role right now.</p>
        )}
      </section>
    </article>
  );
}
