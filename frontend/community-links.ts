export type CommunityPlatformId =
  'telegram' | 'whatsapp' | 'youtube' | 'instagram' | 'x' | 'facebook';

export interface CommunityPlatform {
  readonly platform: CommunityPlatformId;
  readonly label: string;
  readonly href: string;
  readonly text: string;
  readonly actionLabel: string;
}

export const COMMUNITY_PLATFORMS: readonly CommunityPlatform[] = [
  {
    platform: 'telegram',
    label: 'Telegram',
    href: 'https://t.me/HodivoJobAlerts',
    text: 'New vacancies, results & admit cards',
    actionLabel: 'Join on Telegram',
  },
  {
    platform: 'whatsapp',
    label: 'WhatsApp',
    href: 'https://whatsapp.com/channel/0029Vb9zB6RA2pLFvJbVpY3w',
    text: 'Get job & exam alerts on WhatsApp',
    actionLabel: 'Follow on WhatsApp',
  },
  {
    platform: 'youtube',
    label: 'YouTube',
    href: 'https://www.youtube.com/@Hodivo',
    text: 'Watch short job & exam updates',
    actionLabel: 'Subscribe on YouTube',
  },
  {
    platform: 'instagram',
    label: 'Instagram',
    href: 'https://www.instagram.com/hodivo.app/',
    text: 'Catch quick job & exam updates',
    actionLabel: 'Follow on Instagram',
  },
  {
    platform: 'x',
    label: 'X',
    href: 'https://x.com/HodivoApp',
    text: 'See the latest recruitment & exam notices',
    actionLabel: 'Follow on X',
  },
  {
    platform: 'facebook',
    label: 'Facebook',
    href: 'https://www.facebook.com/profile.php?id=61597346167793',
    text: 'See job and exam updates on Facebook',
    actionLabel: 'Follow on Facebook',
  },
] as const;

export const COMMUNITY_LINKS = COMMUNITY_PLATFORMS.map(
  ({ platform, label, href }) => ({
    platform,
    label,
    href,
  }),
);

export const COMMUNITY_ROTATION_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

const HOUR_MS = 3_600_000;

export function getCommunityPrompt(
  nowMs: number = Date.now(),
): CommunityPlatform {
  const completeHours = Math.floor(
    (nowMs - COMMUNITY_ROTATION_EPOCH_MS) / HOUR_MS,
  );
  const count = COMMUNITY_PLATFORMS.length;
  const index = ((completeHours % count) + count) % count;
  return COMMUNITY_PLATFORMS[index];
}
