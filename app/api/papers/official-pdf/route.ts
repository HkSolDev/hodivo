import { allowedPaperPdfUrl } from '../../../../components/papers/papers-data';

export async function GET(request: Request) {
  const source = allowedPaperPdfUrl(
    new URL(request.url).searchParams.get('url'),
  );
  if (!source) return new Response('Invalid PDF source', { status: 400 });
  try {
    const range = request.headers.get('range');
    const response = await fetch(source, {
      headers: range ? { range } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      return new Response('PDF unavailable', { status: 502 });
    }
    const headers = new Headers();
    for (const name of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
    ]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/pdf');
    }
    headers.set('cache-control', 'public, max-age=3600');
    return new Response(response.body, {
      status: response.status,
      headers,
    });
  } catch {
    return new Response('PDF unavailable', { status: 502 });
  }
}
