// Decisions for the single paper page, free of network so they can be tested.
import type { PublicJobItem } from '../jobs/job-card';
import type { HistoricalCutoffItem } from '../jobs/historical-cutoffs-card';
import { jobApplicationDaysRemaining } from '../jobs/job-sharing';
import { safePaperPdfUrl } from './papers-data';

// A reader can act on an open job; an undated one may still be open, so it
// outranks a job we know has closed.
export function pickLinkedJob(jobs: PublicJobItem[], now = new Date()) {
  const dated = jobs.map((job) => ({
    job,
    days: jobApplicationDaysRemaining(job, now),
  }));
  const chosen =
    dated.find(({ days }) => days !== null && days >= 0) ??
    dated.find(({ days }) => days === null) ??
    dated[0];
  return chosen
    ? { job: chosen.job, closed: chosen.days !== null && chosen.days < 0 }
    : null;
}

// A wrong cutoff misleads more than a missing one: unconfirmed rows stay out.
export function officialCutoffs(
  items: HistoricalCutoffItem[] | null | undefined,
): HistoricalCutoffItem[] {
  return Array.isArray(items)
    ? items.filter(
        (item) =>
          item?.isOfficial === true &&
          safePaperPdfUrl(item.sourceUrl) &&
          Object.keys(item.cutoffs ?? {}).length > 0,
      )
    : [];
}

// Papers store a code ("en") or already a name; a reader should see the name.
export function languageName(value: string) {
  return /^[a-z]{2,3}$/.test(value)
    ? (new Intl.DisplayNames(['en'], { type: 'language' }).of(value) ?? value)
    : value;
}

// Only what the job record states; a missing field is left out, never guessed.
export function jobFacts(
  job: PublicJobItem & { minAge?: number | null; maxAge?: number | null },
) {
  const { minAge, maxAge, vacancies, payLevel, educationRequired } = job;
  const age =
    minAge != null && maxAge != null
      ? `${minAge}–${maxAge}`
      : minAge != null
        ? `${minAge}+`
        : maxAge != null
          ? `Up to ${maxAge}`
          : null;
  const figures: [string, string | null | undefined][] = [
    ['Vacancies', vacancies?.toLocaleString('en-IN')],
    ['Age limit', age],
  ];
  const rows: [string, string | null | undefined][] = [
    ['Pay', payLevel],
    ['Qualification', educationRequired],
  ];
  return { figures, rows };
}
