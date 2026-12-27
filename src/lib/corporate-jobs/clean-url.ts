// Only https, with no login inside the address.
function httpsUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return url.protocol === 'https:' && !url.username && !url.password
    ? url
    : null;
}

// Apply links are kept exactly as sent: rewriting one can break a signed link.
export function safeUrl(value: string): string | null {
  return httpsUrl(value) ? value : null;
}

// Page addresses identify a job, so tracking extras are removed. Route-style
// fragments stay, because on some sites they are what names the job.
export function cleanUrl(value: string): string | null {
  const url = httpsUrl(value);
  if (!url) return null;
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
  }
  if (!/^#!?\//.test(url.hash)) url.hash = '';
  return url.toString();
}
