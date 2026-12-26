import {
  escapeHtml,
  sanitizeHttpUrl,
} from '../../lib/notification-email-template.js';

export const TOKENS = {
  pageBg: '#f4f5f7',
  surfaceBg: '#ffffff',
  softBg: '#f5f6f8',
  ink: '#1d1d1f',
  inkSecondary: '#424247',
  muted: '#606064',
  line: '#e2e4e9',
  accent: '#0051d5',
  accentSurface: '#edf4ff',
  urgentBg: '#fff2f0',
  urgentInk: '#b42318',
  whatsappBg: '#16803d',
  whatsappSoftBg: '#e8f7ee',
  whatsappInk: '#136c37',
  telegramBg: '#0077b5',
  fontStack:
    "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
} as const;

export type Row = {
  title: string;
  url: string;
  badge?: string;
  action: string;
};

const href = (url: string) => escapeHtml(sanitizeHttpUrl(url));

export function button(
  label: string,
  url: string,
  background: string,
  color: string = '#ffffff',
): string {
  return `<a href="${href(url)}" class="stack-btn" style="display:inline-block; margin:0 8px 8px 0; padding:9px 14px; border-radius:8px; background:${background}; color:${color}; font-size:13px; font-weight:700; text-decoration:none;">${escapeHtml(label)} &rarr;</a>`;
}

export function card(
  inner: string,
  background: string = TOKENS.surfaceBg,
  border: string = TOKENS.line,
): string {
  return `<tr><td class="email-pad" style="background:${background}; border:1px solid ${border}; border-radius:12px; padding:14px 16px;">${inner}</td></tr><tr><td style="height:10px;"></td></tr>`;
}

export function urgentCard(title: string, rows: Row[]): string {
  if (!rows.length) return '';
  const list = rows
    .map(
      (row) =>
        `<div style="padding:8px 0 0;"><span style="display:inline-block; padding:2px 6px; border-radius:4px; background:${TOKENS.urgentInk}; color:#ffffff; font-size:10px; font-weight:700;">${escapeHtml(row.badge ?? '')}</span><div style="margin-top:4px;"><a href="${href(row.url)}" style="font-size:13px; font-weight:700; color:${TOKENS.ink}; text-decoration:underline;">${escapeHtml(row.title)} &rarr;</a></div></div>`,
    )
    .join('');
  return card(
    `<div style="font-size:11px; font-weight:800; color:${TOKENS.urgentInk}; letter-spacing:0.04em; text-transform:uppercase;">${escapeHtml(title)}</div>${list}`,
    TOKENS.urgentBg,
    '#f5c2be',
  );
}

export function section(title: string, rows: Row[]): string {
  if (!rows.length) return '';
  const list = rows
    .map(
      (row, index) =>
        `<tr><td style="padding:10px 0;${index ? ` border-top:1px solid ${TOKENS.line};` : ''}"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="row"><tr><td class="row-main" valign="middle" style="padding-right:12px;">${row.badge ? `<span style="display:inline-block; padding:2px 7px; border-radius:999px; background:${TOKENS.accentSurface}; color:${TOKENS.accent}; font-size:10px; font-weight:700;">${escapeHtml(row.badge)}</span>` : ''}<div style="margin-top:3px;"><a href="${href(row.url)}" style="font-size:13px; font-weight:600; line-height:1.35; color:${TOKENS.ink}; text-decoration:underline;">${escapeHtml(row.title)}</a></div></td><td class="row-cta" align="right" valign="middle" style="white-space:nowrap;"><a href="${href(row.url)}" style="display:inline-block; padding:5px 9px; border-radius:7px; background:${TOKENS.accentSurface}; border:1px solid #c9ddff; color:${TOKENS.accent}; font-size:11px; font-weight:700; text-decoration:none;">${escapeHtml(row.action)} &rarr;</a></td></tr></table></td></tr>`,
    )
    .join('');
  return `<tr><td style="padding:6px 2px 8px;"><h2 style="margin:0; font-size:18px; color:${TOKENS.ink};">${escapeHtml(title)}</h2></td></tr>${card(`<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${list}</table>`)}`;
}
