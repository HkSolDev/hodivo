// The reading part of the job page: can I apply, the work, and the skills.
import { dateText, experienceText, label } from '@/lib/corporate/format';
import type { CorporateJobPage } from '@/lib/corporate/types';

type Job = CorporateJobPage['job'];

function CanApply({ job }: { job: Job }) {
  const facts = [
    [
      'Experience',
      experienceText(job.experienceMinYears, job.experienceMaxYears),
    ],
    ['Education', job.education ?? 'Not stated'],
    ['Job type', job.employmentType ? label(job.employmentType) : 'Not stated'],
    ['Work mode', job.workMode ? label(job.workMode) : 'Not stated'],
    ['Working hours', job.workingHours],
    // Shown only when the employer said it, either way.
    [
      'Visa',
      job.visaSponsorship === null
        ? null
        : job.visaSponsorship
          ? 'Visa sponsored'
          : 'No sponsorship',
    ],
    [
      'Closing date',
      job.closingDate ? dateText(job.closingDate) : 'Not stated',
    ],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));

  return (
    <section className="corp-card corp-block" aria-labelledby="can-apply">
      <h2 id="can-apply">Can I apply?</h2>
      {job.eligibilityQuote && (
        <blockquote className="corp-quote">“{job.eligibilityQuote}”</blockquote>
      )}
      <dl className="corp-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            {/* Kept, but quiet: hiding it could read as "no requirement". */}
            <dd
              className={
                value === 'Not stated'
                  ? 'corp-muted corp-not-stated'
                  : name === 'Closing date'
                    ? 'corp-tabular'
                    : undefined
              }
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// The automation writes one point per line; several lines read as a list.
function Summary({ text }: { text: string }) {
  const lines = text.split('\n').filter((line) => line.trim());
  if (lines.length === 0) return <p className="corp-muted">Not stated</p>;
  if (lines.length === 1) {
    return <p className="corp-summary-text">{lines[0]}</p>;
  }
  return (
    <ul className="corp-summary-list">
      {lines.map((line, index) => (
        <li key={`${index}-${line}`}>{line}</li>
      ))}
    </ul>
  );
}

function Skills({ job }: { job: Job }) {
  const groups = [
    ['Must have', job.mustHaveSkills],
    ['Good to have', job.goodToHaveSkills],
    ['Languages', job.languages],
    ['Licences', job.licences],
  ] as const;
  const shown = groups.filter(([, items]) => items.length);
  if (!shown.length && !job.benefits) return null;
  return (
    <section className="corp-card corp-skills" aria-label="Skills and benefits">
      {shown.map(([title, items]) => (
        <div key={title}>
          <h2>{title}</h2>
          <ul
            className={
              title === 'Must have' ? 'corp-tags corp-tags-strong' : 'corp-tags'
            }
          >
            {items.map((item, index) => (
              <li key={`${title}-${item}-${index}`}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
      {job.benefits && (
        <div className="corp-benefits">
          <h2>Benefits</h2>
          <p className="corp-summary-text">{job.benefits}</p>
        </div>
      )}
    </section>
  );
}

export function JobFacts({ job }: { job: Job }) {
  return (
    <>
      <CanApply job={job} />
      <section className="corp-card corp-block" aria-labelledby="the-work">
        <h2 id="the-work">What you will do</h2>
        <Summary text={job.summary} />
      </section>
      <Skills job={job} />
    </>
  );
}
