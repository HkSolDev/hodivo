import { COMMUNITY_PLATFORMS } from '../../../frontend/community-links.js';
import { escapeHtml } from '../../lib/notification-email-template.js';
import { button, card, TOKENS, type Row } from './email-parts.js';

/** Share text carries only public job links, never anything about the reader. */
function shareLinks(rows: Row[], siteUrl: string) {
  const text = encodeURIComponent(
    [
      'Government job updates on Hodivo:',
      ...rows.slice(0, 3).map((row) => `• ${row.title}: ${row.url}`),
      `All jobs: ${siteUrl}/jobs`,
    ].join('\n'),
  );
  return {
    whatsapp: `https://wa.me/?text=${text}`,
    telegram: `https://t.me/share/url?url=${encodeURIComponent(`${siteUrl}/jobs`)}&text=${text}`,
  };
}

export function shareCard(rows: Row[], siteUrl: string): string {
  const links = shareLinks(rows, siteUrl);
  return card(
    `<div style="font-size:12px; font-weight:700; color:${TOKENS.whatsappInk}; margin-bottom:7px;">Know someone preparing? Share these in one tap:</div>${button('Share on WhatsApp', links.whatsapp, TOKENS.whatsappBg)}${button('Share on Telegram', links.telegram, TOKENS.telegramBg)}`,
    TOKENS.whatsappSoftBg,
    '#b7e2c7',
  );
}

export function communityCard(): string {
  const links = COMMUNITY_PLATFORMS.map(
    (platform) =>
      `<a href="${escapeHtml(platform.href)}" style="display:inline-block; margin:4px 6px 4px 0; padding:8px 13px; border-radius:8px; background:${TOKENS.surfaceBg}; border:1px solid ${TOKENS.line}; color:${TOKENS.ink}; font-size:12px; font-weight:700; text-decoration:none;">${escapeHtml(platform.label)} &rarr;</a>`,
  ).join('');
  return card(
    `<div style="font-size:13px; font-weight:700; margin-bottom:6px;">Join the Hodivo community</div>${links}`,
  );
}

export const communityText = () =>
  COMMUNITY_PLATFORMS.map((p) => `- ${p.label}: ${p.href}`).join('\n');
