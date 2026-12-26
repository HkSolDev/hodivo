import { NextResponse } from 'next/server';
import { MIN_CAMPAIGN_BUDGET_PAISE } from '../../../lib/advertise/campaign-budget';

/**
 * ACP discovery document (`/.well-known/acp.json`).
 * Describes Hodivo's advertising service (budgets starting from ₹1 via human
 * web checkout; automated `/checkout_sessions` endpoints are not yet implemented).
 */
export async function GET() {
  const manifest = {
    protocol: {
      name: 'acp',
      version: '2026-01-30',
    },
    api_base_url: 'https://hodivo.app/api',
    transports: ['rest'],
    capabilities: {
      services: ['advertising'],
      checkout_mode: 'human_web_redirect',
      currency: 'INR',
      minimum_budget_paise: MIN_CAMPAIGN_BUDGET_PAISE,
      advertise_url: 'https://hodivo.app/advertise',
    },
  };

  return NextResponse.json(manifest, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
