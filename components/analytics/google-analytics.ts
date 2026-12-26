import { externalReferrer } from './analytics-page';

const GA_MEASUREMENT_ID = 'G-SFDY7VYEZM';

type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  'ga-disable-G-SFDY7VYEZM'?: boolean;
};

let started = false;
let previousPage = '';

const gtag: (...args: unknown[]) => void = function () {
  // gtag.js only accepts the real `arguments` object, not an array.
  // eslint-disable-next-line prefer-rest-params
  ((window as AnalyticsWindow).dataLayer ??= []).push(arguments);
};

function setDisabled(disabled: boolean): void {
  (window as AnalyticsWindow)[`ga-disable-${GA_MEASUREMENT_ID}`] = disabled;
}

export function pauseAnalytics(): void {
  setDisabled(true);
}

export function clearAnalyticsCookies(): void {
  for (const cookie of document.cookie.split('; ')) {
    const name = cookie.split('=')[0];
    if (name !== '_ga' && !name.startsWith('_ga_')) continue;
    const expired = `${name}=; Max-Age=0; Path=/; Secure`;
    document.cookie = expired;
    document.cookie = `${expired}; Domain=${window.location.hostname}`;
  }
}

export function trackPageView(pathname: string): void {
  setDisabled(false);
  // The query string, fragment and page title can hold search text or attempt
  // ids, so only the path is ever sent.
  const page = {
    page_location: `${window.location.origin}${pathname}`,
    page_referrer:
      previousPage ||
      externalReferrer(document.referrer, window.location.origin),
    page_title: pathname,
  };
  gtag('set', page);

  if (!started) {
    started = true;
    gtag('set', {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_flags: 'SameSite=Lax;Secure',
    });
    gtag('js', new Date());
    gtag('config', GA_MEASUREMENT_ID);
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
    document.head.append(script);
  }

  gtag('event', 'page_view', { ...page, send_to: GA_MEASUREMENT_ID });
  previousPage = page.page_location;
}
