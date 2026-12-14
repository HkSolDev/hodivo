export interface HodivoEmailRow {
  title: string;
  meta?: string | null;
  url: string;
}

export interface HodivoEmailInput {
  subject: string;
  previewText: string;
  label: string;
  badgeText?: string | null;
  headline: string;
  summary?: string | null;
  facts?: readonly string[];
  buttonLabel: string;
  buttonUrl: string;
  rows?: readonly HodivoEmailRow[];
  footerReason: string;
  preferencesUrl?: string;
  preferencesLabel?: string;
  unsubscribeUrl?: string;
}

export interface RenderedHodivoEmail {
  subject: string;
  previewText: string;
  html: string;
  text: string;
}

const TOKENS = {
  pageBg: '#f5f5f7',
  surfaceBg: '#ffffff',
  softBg: '#f5f5f7',
  ink: '#1d1d1f',
  inkSecondary: '#424247',
  muted: '#606064',
  line: '#e6e6e9',
  accent: '#0051d5',
  accentSurface: '#edf4ff',
  onAccent: '#ffffff',
  fontStack:
    "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
} as const;

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function sanitizeHttpUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported email URL protocol: ${parsed.protocol}`);
  }
  return parsed.toString();
}

export function formatDeadlineIst(
  date: Date | null | undefined,
): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

/**
 * Matches Hodivo's job-detail precedence: reviewed application_last_date first,
 * falling back to stored applicationLastDate. Returns null when missing or invalid.
 */
export function resolveJobApplicationDeadline(params: {
  reviewedDetails?: unknown;
  applicationLastDate: Date | string | null | undefined;
}): Date | null {
  const reviewed =
    params.reviewedDetails &&
    typeof params.reviewedDetails === 'object' &&
    !Array.isArray(params.reviewedDetails)
      ? (params.reviewedDetails as Record<string, unknown>)
      : null;
  const rawReviewed = reviewed?.application_last_date;
  if (typeof rawReviewed === 'string' && rawReviewed.trim()) {
    const parsed = new Date(rawReviewed.trim());
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (params.applicationLastDate instanceof Date) {
    return Number.isNaN(params.applicationLastDate.getTime())
      ? null
      : params.applicationLastDate;
  }
  if (
    typeof params.applicationLastDate === 'string' &&
    params.applicationLastDate.trim()
  ) {
    const parsed = new Date(params.applicationLastDate.trim());
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

/**
 * Renders one shared Apple-restraint Hodivo HTML email and matching plain-text body.
 * All dynamic strings are HTML-escaped and all URLs are protocol-checked.
 */
export function renderHodivoNotificationEmail(
  input: HodivoEmailInput,
): RenderedHodivoEmail {
  const buttonUrl = sanitizeHttpUrl(input.buttonUrl);
  const preferencesUrl = input.preferencesUrl
    ? sanitizeHttpUrl(input.preferencesUrl)
    : null;
  const unsubscribeUrl = input.unsubscribeUrl
    ? sanitizeHttpUrl(input.unsubscribeUrl)
    : null;

  const facts = (input.facts ?? []).map((f) => f.trim()).filter(Boolean);
  const rows = (input.rows ?? []).map((row) => ({
    title: row.title.trim(),
    meta: row.meta?.trim() || null,
    url: sanitizeHttpUrl(row.url),
  }));

  const factsHtml =
    facts.length > 0
      ? `<ul style="margin: 14px 0 0; padding: 0; list-style: none;">${facts
          .map(
            (fact) =>
              `<li style="margin: 0 0 6px; font-size: 14px; line-height: 1.5; color: ${TOKENS.inkSecondary}; word-break: break-word; overflow-wrap: anywhere;">&bull; ${escapeHtml(fact)}</li>`,
          )
          .join('')}</ul>`
      : '';

  const rowsHtml =
    rows.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 20px 0 0; border-top: 1px solid ${TOKENS.line};">${rows
          .map(
            (row) =>
              `<tr><td style="padding: 12px 0; border-bottom: 1px solid ${TOKENS.line};"><a href="${escapeHtml(row.url)}" style="font-size: 15px; font-weight: 600; color: ${TOKENS.accent}; text-decoration: none; line-height: 1.4;">${escapeHtml(row.title)}</a>${row.meta ? `<div style="margin-top: 3px; font-size: 13px; color: ${TOKENS.muted}; line-height: 1.4;">${escapeHtml(row.meta)}</div>` : ''}</td></tr>`,
          )
          .join('')}</table>`
      : '';

  const footerLinks: string[] = [];
  if (preferencesUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(preferencesUrl)}" style="color: ${TOKENS.muted}; text-decoration: underline;">${escapeHtml(input.preferencesLabel || 'Manage email preferences')}</a>`,
    );
  }
  if (unsubscribeUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(unsubscribeUrl)}" style="color: ${TOKENS.muted}; text-decoration: underline;">Unsubscribe</a>`,
    );
  }

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(input.subject)}</title>
    <style>
      @media only screen and (max-width: 600px) {
        .hodivo-shell { padding: 14px 10px !important; }
        .hodivo-card { padding: 22px 18px 20px !important; border-radius: 14px !important; }
        .hodivo-h1 { font-size: 20px !important; line-height: 1.28 !important; }
        .hodivo-btn { display: block !important; width: 100% !important; text-align: center !important; box-sizing: border-box !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: ${TOKENS.pageBg}; font-family: ${TOKENS.fontStack}; color: ${TOKENS.ink}; -webkit-font-smoothing: antialiased;">
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">
      ${escapeHtml(input.previewText)}
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="hodivo-shell" style="background-color: ${TOKENS.pageBg}; padding: 24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width: 100%; max-width: 560px; background-color: ${TOKENS.surfaceBg}; border: 1px solid ${TOKENS.line}; border-radius: 16px;">
            <tr>
              <td class="hodivo-card" style="padding: 28px 24px 26px;">
                <div style="font-size: 18px; font-weight: 700; letter-spacing: -0.02em; color: ${TOKENS.ink}; line-height: 1.2;">
                  Hodivo<span style="color: ${TOKENS.accent};">.</span>
                  <span style="font-size: 13px; font-weight: 500; color: ${TOKENS.muted}; margin-left: 6px;">Alerts</span>
                </div>

                <div style="margin-top: 18px;">
                  <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: ${TOKENS.accentSurface}; color: ${TOKENS.accent}; font-size: 12px; font-weight: 600; letter-spacing: 0.01em; vertical-align: middle;">
                    ${escapeHtml(input.label)}
                  </span>${
                    input.badgeText?.trim()
                      ? `<span style="display: inline-block; margin-left: 8px; padding: 4px 10px; border-radius: 999px; background-color: #ededf0; border: 1px solid #d6d6da; color: ${TOKENS.ink}; font-size: 12px; font-weight: 700; letter-spacing: 0.01em; vertical-align: middle;">${escapeHtml(input.badgeText.trim())}</span>`
                      : ''
                  }
                </div>

                <h1 class="hodivo-h1" style="margin: 14px 0 0; font-size: 22px; font-weight: 700; line-height: 1.3; letter-spacing: -0.02em; color: ${TOKENS.ink};">
                  ${escapeHtml(input.headline)}
                </h1>

                ${
                  input.summary?.trim()
                    ? `<p style="margin: 12px 0 0; font-size: 15px; line-height: 1.6; color: ${TOKENS.inkSecondary};">\n                  ${escapeHtml(input.summary.trim())}\n                </p>`
                    : ''
                }

                ${factsHtml}
                ${rowsHtml}

                <div style="margin-top: 24px;">
                  <a href="${escapeHtml(buttonUrl)}" class="hodivo-btn" style="display: inline-block; max-width: 100%; box-sizing: border-box; padding: 13px 22px; background-color: ${TOKENS.accent}; color: ${TOKENS.onAccent}; font-size: 15px; font-weight: 600; text-decoration: none; border-radius: 10px; line-height: 1.2;">
                    ${escapeHtml(input.buttonLabel)}
                  </a>
                </div>

                <div style="margin-top: 28px; padding-top: 16px; border-top: 1px solid ${TOKENS.line}; font-size: 12px; line-height: 1.5; color: ${TOKENS.muted};">
                  <div>${escapeHtml(input.footerReason)}</div>
                  ${footerLinks.length > 0 ? `<div style="margin-top: 6px;">${footerLinks.join(' &middot; ')}</div>` : ''}
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines: string[] = [
    `Hodivo Alerts — ${input.label}${input.badgeText?.trim() ? ` · ${input.badgeText.trim()}` : ''}`,
    '',
    input.headline,
  ];
  if (input.summary?.trim()) {
    textLines.push('', input.summary.trim());
  }
  if (facts.length > 0) {
    textLines.push('');
    for (const fact of facts) {
      textLines.push(`- ${fact}`);
    }
  }
  if (rows.length > 0) {
    textLines.push('');
    for (const row of rows) {
      textLines.push(`- ${row.title}${row.meta ? ` (${row.meta})` : ''}`);
      textLines.push(`  ${row.url}`);
    }
  }
  textLines.push(
    '',
    `${input.buttonLabel}: ${buttonUrl}`,
    '',
    '---',
    input.footerReason,
  );
  if (preferencesUrl) {
    textLines.push(
      `${input.preferencesLabel || 'Manage email preferences'}: ${preferencesUrl}`,
    );
  }
  if (unsubscribeUrl) {
    textLines.push(`Unsubscribe: ${unsubscribeUrl}`);
  }

  return {
    subject: input.subject,
    previewText: input.previewText,
    html,
    text: textLines.join('\n'),
  };
}

function resolveJobVacancyBadge(params: {
  vacancies?: number | null;
  reviewedDetails?: unknown;
}): string | null {
  const reviewed =
    params.reviewedDetails &&
    typeof params.reviewedDetails === 'object' &&
    !Array.isArray(params.reviewedDetails)
      ? (params.reviewedDetails as Record<string, unknown>)
      : null;

  const rawVacancies =
    typeof params.vacancies === 'number'
      ? params.vacancies
      : typeof reviewed?.vacancies === 'number'
        ? reviewed.vacancies
        : null;
  if (
    rawVacancies !== null &&
    Number.isInteger(rawVacancies) &&
    rawVacancies > 0
  ) {
    return `${rawVacancies} ${rawVacancies === 1 ? 'vacancy' : 'vacancies'}`;
  }
  return null;
}

function resolveJobSummaryFact(params: {
  payLevel?: string | null;
  educationRequired?: string | null;
  reviewedDetails?: unknown;
}): string | null {
  const reviewed =
    params.reviewedDetails &&
    typeof params.reviewedDetails === 'object' &&
    !Array.isArray(params.reviewedDetails)
      ? (params.reviewedDetails as Record<string, unknown>)
      : null;

  const rawPay =
    params.payLevel?.trim() ||
    (typeof reviewed?.pay_level === 'string' ? reviewed.pay_level.trim() : '');
  if (rawPay && !rawPay.includes('\n') && rawPay.length <= 80) {
    return `${rawPay}.`;
  }

  const rawEdu =
    params.educationRequired?.trim() ||
    (typeof reviewed?.education_required === 'string'
      ? reviewed.education_required.trim()
      : '');
  if (rawEdu && !rawEdu.includes('\n') && rawEdu.length <= 90) {
    return `Qualification: ${rawEdu}.`;
  }

  return null;
}

export function buildJobPublishedEmail(params: {
  id: string;
  slug: string | null;
  postName: string;
  organization: string | null;
  sourceName?: string | null;
  applicationLastDate: Date | string | null;
  vacancies?: number | null;
  payLevel?: string | null;
  educationRequired?: string | null;
  reviewedDetails?: unknown;
  isPreview?: boolean;
}): RenderedHodivoEmail {
  const title = params.postName.trim();
  const recruitingBody =
    params.organization?.trim() || params.sourceName?.trim() || null;
  const resolvedDeadline = resolveJobApplicationDeadline({
    reviewedDetails: params.reviewedDetails,
    applicationLastDate: params.applicationLastDate,
  });
  const deadlineIst = formatDeadlineIst(resolvedDeadline);
  const jobUrl = `https://hodivo.app/jobs/${encodeURIComponent(params.slug?.trim() || params.id)}`;

  const facts: string[] = [];
  if (recruitingBody) facts.push(`Recruiting body: ${recruitingBody}`);
  if (deadlineIst) facts.push(`Application deadline: ${deadlineIst} (IST)`);

  const badgeText = resolveJobVacancyBadge({
    vacancies: params.vacancies,
    reviewedDetails: params.reviewedDetails,
  });

  const summary = resolveJobSummaryFact({
    payLevel: params.payLevel,
    educationRequired: params.educationRequired,
    reviewedDetails: params.reviewedDetails,
  });

  const previewParts: string[] = [];
  if (badgeText) previewParts.push(badgeText);
  if (deadlineIst) previewParts.push(`Closes ${deadlineIst} (IST)`);
  if (summary) previewParts.push(summary);
  const previewText =
    previewParts.length > 0
      ? previewParts.join(' · ')
      : recruitingBody
        ? `${recruitingBody} opening on Hodivo.`
        : 'New government job opening on Hodivo.';

  return renderHodivoNotificationEmail({
    subject: `New job: ${title}`.slice(0, 120),
    previewText,
    label: 'New job',
    badgeText,
    headline: title,
    summary,
    facts,
    buttonLabel: 'View job details',
    buttonUrl: jobUrl,
    footerReason: params.isPreview
      ? 'Preview sent to your Hodivo pilot inbox.'
      : 'You received this alert based on your saved and applied exam tracks on Hodivo.',
    preferencesUrl: 'https://hodivo.app/profile',
    preferencesLabel: 'Manage saved & applied jobs',
  });
}

export function buildAdmitCardEmail(params: {
  slug: string;
  title: string;
  summary: string | null;
  examTitle?: string | null;
  recipientTracksRecruitment?: boolean;
}): RenderedHodivoEmail {
  const title = params.title.trim();
  const isCallLetter =
    /\binterview\b.*\bcall\s*letter\b|\bcall\s*letter\b/i.test(title);
  const examPrefix = params.examTitle?.trim();
  const shortSubject = isCallLetter
    ? examPrefix
      ? `${examPrefix}: Interview call letter released`
      : `Interview call letter: ${title}`.slice(0, 120)
    : examPrefix
      ? `${examPrefix}: Admit card released`
      : `Admit card available: ${title}`.slice(0, 120);

  const label = isCallLetter ? 'Interview call letter' : 'Admit card';
  const buttonLabel = isCallLetter
    ? 'View call letter update'
    : 'View admit card update';
  const previewText = isCallLetter
    ? 'See the official call letter link and what to check before your interview.'
    : 'See the official admit card link and exam details on Hodivo.';
  const headline =
    params.recipientTracksRecruitment && examPrefix
      ? isCallLetter
        ? `Your ${examPrefix} interview call letter is available`
        : `Your ${examPrefix} admit card is available`
      : title;
  const summary =
    params.summary?.trim() ||
    (isCallLetter
      ? `${title} is now available. Check the official call letter link and stage instructions on Hodivo.`
      : `${title} is now available. Check the official admit card link and exam details on Hodivo.`);

  return renderHodivoNotificationEmail({
    subject: shortSubject,
    previewText,
    label,
    headline,
    summary,
    buttonLabel,
    buttonUrl: `https://hodivo.app/exam-updates/${encodeURIComponent(params.slug)}`,
    footerReason:
      'You received this alert because you track this recruitment on Hodivo.',
    preferencesUrl: 'https://hodivo.app/profile',
    preferencesLabel: 'Manage saved & applied jobs',
  });
}

export function buildNewJobsRoundupEmail(params: {
  jobs: ReadonlyArray<{
    id: string;
    slug: string | null;
    postName: string;
    organization: string | null;
    educationRequired?: string | null;
    applicationLastDate: Date | string | null;
    reviewedDetails?: unknown;
    isClosed?: boolean;
  }>;
  now?: Date;
  totalCount?: number;
  listingsUrl?: string;
  previewSummary?: string | null;
  unsubscribeUrl?: string;
}): RenderedHodivoEmail {
  const now = params.now ?? new Date();
  const openJobs = params.jobs.filter((job) => {
    if (job.isClosed) return false;
    const deadline = resolveJobApplicationDeadline({
      reviewedDetails: job.reviewedDetails,
      applicationLastDate: job.applicationLastDate,
    });
    return !deadline || deadline.getTime() >= now.getTime();
  });
  const shown = openJobs.slice(0, 5);
  const count = shown.length;
  const rows: HodivoEmailRow[] = shown.map((job) => {
    const parts: string[] = [];
    if (job.organization?.trim()) parts.push(job.organization.trim());
    const deadline = formatDeadlineIst(
      resolveJobApplicationDeadline({
        reviewedDetails: job.reviewedDetails,
        applicationLastDate: job.applicationLastDate,
      }),
    );
    if (deadline) parts.push(`Closes ${deadline}`);
    else if (job.educationRequired?.trim()) {
      parts.push(job.educationRequired.trim());
    }
    return {
      title: job.postName.trim(),
      meta: parts.length > 0 ? parts.join(' · ') : null,
      url: `https://hodivo.app/jobs/${encodeURIComponent(job.slug?.trim() || job.id)}`,
    };
  });

  const listingsUrl = params.listingsUrl || 'https://hodivo.app/jobs';
  const totalCount = params.totalCount ?? openJobs.length;

  return renderHodivoNotificationEmail({
    subject: `${count} new government ${count === 1 ? 'job' : 'jobs'} on Hodivo`,
    previewText:
      params.previewSummary?.trim() ||
      'Verified openings with official links and deadlines on Hodivo.',
    label: 'Weekly roundup',
    headline: `${count} new government ${count === 1 ? 'job' : 'jobs'} this week`,
    summary:
      totalCount > count
        ? `Here are ${count} verified openings from the ${totalCount} new posts added on Hodivo.`
        : 'Verified government job openings added on Hodivo.',
    rows,
    buttonLabel: 'See all new jobs',
    buttonUrl: listingsUrl,
    footerReason: 'You opted in to the Hodivo weekly roundup.',
    preferencesUrl: 'https://hodivo.app/profile',
    preferencesLabel: 'Manage email preferences',
    unsubscribeUrl: params.unsubscribeUrl,
  });
}
