import type { Metadata, Viewport } from 'next';
import { ADSENSE_PUBLISHER_ID } from '@/components/ads/adsense';
import { AdSenseScript } from '../components/ads/adsense-script';
import { AnalyticsNotice } from '@/components/analytics/analytics-notice';
import { AiPromo } from '@/components/mock-tests/ai/ai-promo';
import { ThemeInitScript } from '@/components/layout/theme-toggle';
import { WorkspaceProvider } from '@/components/providers/workspace-provider';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { SiteFooter } from '@/components/corporate/shared/site-footer';
import { SkipLink } from '@/components/layout/skip-link';
import { DesignReviewProvider } from '@/components/jobs/design-review-state';
import {
  HOME_SEO_DESCRIPTION,
  HOME_SEO_TITLE,
} from '@/components/jobs/job-sharing';

import '@/public/css/tokens.css';
import '@/public/css/base.css';
import '@/public/css/layout.css';
import '@/public/css/navigation.css';
import '@/public/css/components.css';
import '@/public/css/catalogue.css';
import '@/public/css/sign-in.css';
import '@/public/css/home.css';
import '@/public/css/corporate.css';
import '@/public/css/corporate-filters.css';
import '@/public/css/corporate-job.css';
import '@/public/css/corporate-saved.css';
import '@/public/css/corporate-prepare.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: {
    default: HOME_SEO_TITLE,
    template: '%s | Hodivo',
  },
  description: HOME_SEO_DESCRIPTION,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  other: {
    'google-adsense-account': ADSENSE_PUBLISHER_ID,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const review =
    process.env.APTUS_LOCAL_REVIEW === '1' &&
    process.env.NODE_ENV === 'development';
  const content = (
    <>
      <Header />
      <main id="main" tabIndex={-1} className="page-width">
        {children}
      </main>
      <SiteFooter>
        <Footer />
      </SiteFooter>
    </>
  );
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <body>
        <ThemeInitScript />
        <AdSenseScript />
        <SkipLink />
        <WorkspaceProvider>
          {review ? (
            <DesignReviewProvider>{content}</DesignReviewProvider>
          ) : (
            content
          )}
        </WorkspaceProvider>
        <AiPromo />
        <AnalyticsNotice />
      </body>
    </html>
  );
}
