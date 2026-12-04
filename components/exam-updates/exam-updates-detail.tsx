import Link from 'next/link';
import type { ReactNode } from 'react';
import { jobPath } from '../jobs/job-sharing';
import {
  availabilityLabel,
  examUpdateKindLabel,
  examUpdateScopeLabel,
  examUpdateStatusLabel,
  formatExamUpdateDate,
  parseAdmitCardDetails,
  parseResultDetails,
  type ExamUpdateDetail,
} from './exam-updates-data';
import styles from './exam-updates.module.css';

interface OfficialAction {
  href: string;
  label: string;
}

function officialActions(update: ExamUpdateDetail): OfficialAction[] {
  const actions: OfficialAction[] = [];
  if (update.kind === 'RESULT') {
    const details = parseResultDetails(update.details);
    for (const list of details?.lists ?? []) {
      actions.push({
        href: list.url,
        label: list.region ? `${list.label} · ${list.region}` : list.label,
      });
    }
    if (details?.portalUrl) {
      actions.push({
        href: details.portalUrl,
        label: 'Open official results page',
      });
    }
    if (details?.scorecardUrl) {
      actions.push({ href: details.scorecardUrl, label: 'Scorecard' });
    }
    if (details?.cutoffUrl) {
      actions.push({ href: details.cutoffUrl, label: 'Cut-off marks' });
    }
  } else {
    const details = parseAdmitCardDetails(update.details);
    if (details?.portalUrl) {
      actions.push({
        href: details.portalUrl,
        label:
          update.kind === 'CITY_DETAILS'
            ? 'City details portal'
            : 'Admit card portal',
      });
    }
    if (details?.officialHelpUrl) {
      actions.push({ href: details.officialHelpUrl, label: 'Official help' });
    }
  }
  actions.push({ href: update.officialNoticeUrl, label: 'Official notice' });
  return actions;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: string | number | null;
}) {
  if (value === null || value === '') return null;
  return <Fact label={label}>{value}</Fact>;
}

function AdmitCardDetail({ update }: { update: ExamUpdateDetail }) {
  const details = parseAdmitCardDetails(update.details);
  if (!details) return null;
  return (
    <section className={styles.section}>
      <h2>
        {update.kind === 'CITY_DETAILS' ? 'City details' : 'Admit card details'}
      </h2>
      <dl className={styles.facts}>
        <DetailRow
          label="Availability"
          value={availabilityLabel(details.availability)}
        />
        <DetailRow label="Release rule" value={details.releaseRule} />
        <DetailRow label="Schedule" value={details.schedule} />
        <DetailRow
          label="Required documents"
          value={details.requiredDocuments.join(', ')}
        />
        <DetailRow
          label="Reporting instructions"
          value={details.reportingInstructions}
        />
      </dl>
      {details.instructions ? (
        <p className={styles.note}>{details.instructions}</p>
      ) : null}
      {details.notes ? <p className={styles.note}>{details.notes}</p> : null}
    </section>
  );
}

function ResultDetail({ update }: { update: ExamUpdateDetail }) {
  const details = parseResultDetails(update.details);
  if (!details) return null;
  return (
    <section className={styles.section}>
      <h2>Result details</h2>
      <dl className={styles.facts}>
        <DetailRow label="List type" value={details.listType} />
        <DetailRow label="Cut-off" value={details.cutoff} />
        <DetailRow label="Scorecard opens" value={details.scorecardOpens} />
        <DetailRow label="Scorecard closes" value={details.scorecardCloses} />
        <DetailRow label="Next stage" value={details.nextStage} />
        <DetailRow
          label="Next-step deadline"
          value={details.nextStepDeadline}
        />
        <DetailRow
          label="Provisional conditions"
          value={details.provisionalConditions.join('; ')}
        />
      </dl>
      {details.nextSteps?.length ? (
        <div className={styles.lists}>
          <h3>Next steps</h3>
          <ol>
            {details.nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}
      {details.notes ? <p className={styles.note}>{details.notes}</p> : null}
    </section>
  );
}

export function ExamUpdateDetailView({ update }: { update: ExamUpdateDetail }) {
  const actions = officialActions(update);
  const officialPublished = formatExamUpdateDate(update.officialPublishedAt);
  const verified = formatExamUpdateDate(update.verifiedAt);
  const published = formatExamUpdateDate(update.publishedAt);

  return (
    <article className={styles.page}>
      <nav
        className={`small muted ${styles.breadcrumb}`}
        aria-label="Breadcrumb"
      >
        <Link href="/">Home</Link>
        {' › '}
        <Link href="/exam-updates">Exam updates</Link>
        {' › '}
        <span aria-current="page">{update.title}</span>
      </nav>

      <header className={styles.header}>
        <div className={styles.cardHeader}>
          <span className={styles.kind}>
            {examUpdateKindLabel(update.kind)}
          </span>
          <span className={styles.status}>
            {examUpdateStatusLabel(update.status)}
          </span>
        </div>
        <h1>{update.title}</h1>
        <p className={styles.meta}>
          {update.recruitment.title} · {update.recruitment.cycleLabel}
          {update.stage ? ` · ${update.stage}` : ''}
        </p>
        <p className={styles.summary}>{update.summary}</p>
      </header>

      {actions.length ? (
        <section className={styles.actions} aria-label="Official actions">
          {actions.map((action, index) => (
            <a
              key={`${action.label}-${action.href}`}
              href={action.href}
              target="_blank"
              rel="noopener noreferrer"
              className={index === 0 ? styles.primaryAction : styles.action}
            >
              {action.label} ↗
            </a>
          ))}
        </section>
      ) : null}

      <section className={styles.section}>
        <h2>Update details</h2>
        <dl className={styles.facts}>
          <Fact label="Cycle">{update.recruitment.cycleLabel}</Fact>
          <Fact label="Stage">{update.stage ?? 'Not specified'}</Fact>
          <Fact label="Status">{examUpdateStatusLabel(update.status)}</Fact>
          <Fact label="Scope">{examUpdateScopeLabel(update.scope)}</Fact>
          {update.recruitment.advertisementNumber ? (
            <Fact label="Advertisement">
              {update.recruitment.advertisementNumber}
            </Fact>
          ) : null}
          {officialPublished ? (
            <Fact label="Official publication">{officialPublished}</Fact>
          ) : null}
          {verified ? <Fact label="Verified">{verified}</Fact> : null}
          {published ? <Fact label="Published">{published}</Fact> : null}
        </dl>
      </section>

      {update.kind === 'RESULT' ? (
        <ResultDetail update={update} />
      ) : (
        <AdmitCardDetail update={update} />
      )}

      {update.relatedJobs.length ? (
        <section className={styles.section}>
          <h2>Related jobs</h2>
          <ul className={styles.related}>
            {update.relatedJobs.map((job) => (
              <li key={job.id}>
                <Link href={jobPath(job.id, job.slug)}>{job.postName}</Link>
                {job.organization ? (
                  <span className="small muted"> · {job.organization}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
