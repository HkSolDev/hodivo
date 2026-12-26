import { escapeHtml } from '../../lib/notification-email-template.js';
import {
  button,
  card,
  section,
  TOKENS,
  urgentCard,
  type Row,
} from './email-parts.js';
import type { Picked } from './pick-items.js';
import { communityCard, communityText, shareCard } from './share-card.js';
import type { Wording } from './write-email.js';

const DAY_MS = 86_400_000;

export const shortDate = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

function toRow(item: Picked): Row {
  const row = { title: item.title, url: item.url };
  if (item.type === 'EXAM_UPDATE') {
    return { ...row, badge: 'EXAM UPDATE', action: 'Open' };
  }
  if (item.type === 'PAPER') {
    return { ...row, badge: 'NEW PAPER', action: 'Read PDF' };
  }
  if (item.type === 'MOCK_TEST') {
    return { ...row, badge: 'MOCK TEST', action: 'Start' };
  }
  const badge = item.closingDate
    ? `APPLY BY ${shortDate(item.closingDate).toUpperCase()}`
    : undefined;
  return { ...row, badge, action: 'Check post' };
}

export function renderEmail(input: {
  name: string;
  wording: Wording;
  updates: Picked[];
  alsoTry: (Picked | { title: string; url: string })[];
  siteUrl: string;
  today: string;
}): { html: string; text: string } {
  const { wording, siteUrl } = input;
  const firstName = input.name.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : 'Hi,';

  const soon = new Date(Date.parse(input.today) + 7 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const isUrgent = (item: Picked) =>
    item.type === 'JOB' &&
    item.closingDate !== null &&
    item.closingDate <= soon;
  const urgentItems = input.updates.filter(isUrgent).slice(0, 3);
  const urgent = urgentItems.map(toRow);
  const rest = input.updates.filter((item) => !urgentItems.includes(item));
  const jobs = rest.filter((item) => item.type === 'JOB').map(toRow);
  const notices = rest.filter((item) => item.type === 'EXAM_UPDATE').map(toRow);
  const alsoTry = input.alsoTry.map((item) =>
    'type' in item ? toRow(item) : { ...item, action: 'Try it' },
  );
  const footer = `You received this because your email is verified on hodivo.app.`;

  const hero = `<div style="font-size:11px; font-weight:700; color:${TOKENS.accent}; text-transform:uppercase; letter-spacing:0.05em;">Hodivo job digest &middot; ${escapeHtml(shortDate(input.today))}</div>
<h1 class="headline" style="margin:6px 0 8px; font-size:21px; line-height:1.3; color:${TOKENS.ink};">${escapeHtml(greeting)} ${escapeHtml(wording.headline)}</h1>
<p style="margin:0 0 12px; font-size:14px; line-height:1.55; color:${TOKENS.inkSecondary};">${escapeHtml(wording.intro)}</p>
${button('Check My Eligibility', `${siteUrl}/profile`, TOKENS.accent)}${button('Browse Jobs', `${siteUrl}/jobs`, TOKENS.softBg, TOKENS.ink)}`;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(wording.subject)}</title>
<style>@media only screen and (max-width:620px){.email-pad{padding-left:12px!important;padding-right:12px!important}.row,.row>tbody,.row>tbody>tr,.row-main,.row-cta{display:block!important;width:100%!important}.row-main{padding-right:0!important}.row-cta{text-align:left!important;padding-top:8px!important}.row-cta a,.stack-btn{display:block!important;text-align:center!important}.headline{font-size:19px!important}}</style></head>
<body style="margin:0; padding:0; background:${TOKENS.pageBg}; font-family:${TOKENS.fontStack}; color:${TOKENS.ink};">
<div style="display:none; max-height:0; overflow:hidden; opacity:0;">${escapeHtml(wording.preview)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${TOKENS.pageBg}; padding:16px 8px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px; text-align:left;">
<tr><td style="padding:2px 4px 10px; font-size:17px; font-weight:800;">Hodivo</td></tr>
${urgentCard('Closing soon', urgent)}
${card(hero)}
${section('New jobs', jobs)}
${section('Results, admit cards & updates', notices)}
${section('Also try', alsoTry)}
${shareCard([...urgent, ...jobs, ...notices], siteUrl)}
${communityCard()}
<tr><td style="padding:4px; font-size:11px; line-height:1.5; color:${TOKENS.muted};">${footer}</td></tr>
</table></td></tr></table></body></html>`;

  const block = (title: string, rows: Row[]) =>
    rows.length
      ? `== ${title} ==\n${rows.map((row) => `- ${row.badge ? `[${row.badge}] ` : ''}${row.title}\n  ${row.url}`).join('\n')}\n\n`
      : '';
  const text = `${greeting} ${wording.headline}\n\n${wording.intro}\n\n${block('Closing soon', urgent)}${block('New jobs', jobs)}${block('Updates', notices)}${block('Also try', alsoTry)}Check your eligibility: ${siteUrl}/profile\n\n== Follow Hodivo ==\n${communityText()}\n\n${footer}`;

  return { html, text };
}
