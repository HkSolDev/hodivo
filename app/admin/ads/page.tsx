import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { AdminAdCampaignListResponse } from '@/lib/advertise/ad-campaign-client';
import { AdminAdsView } from './admin-ads-view';
import { OperatorAccessRequired } from '@/components/admin/operator-access-required';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Ad Moderation — Admin',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default async function AdminAdsPage() {
  const cookie = (await headers()).get('cookie');
  if (!cookie) {
    return <OperatorAccessRequired />;
  }

  const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
  let data: AdminAdCampaignListResponse = {
    items: [],
    total: 0,
    limit: 50,
    offset: 0,
  };
  let error: string | null = null;

  try {
    const res = await fetch(
      `${backend}/api/admin/ad-campaigns?limit=50&offset=0`,
      {
        headers: { cookie },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      },
    );
    if (res.status === 401 || res.status === 403) {
      return <OperatorAccessRequired />;
    }
    if (res.ok) {
      data = (await res.json()) as AdminAdCampaignListResponse;
    } else {
      error = `Ad moderation request failed (${res.status}).`;
    }
  } catch {
    error = 'Ad moderation request timed out or could not reach the server.';
  }

  return (
    <AdminAdsView initialItems={data.items} total={data.total} error={error} />
  );
}
