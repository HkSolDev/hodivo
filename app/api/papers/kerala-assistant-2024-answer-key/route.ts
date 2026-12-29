import { refusePaperPdf } from '../../../../components/papers/paper-access';

const source = 'https://lbsedp.lbscentre.in/keys/2024/24034.pdf';

export async function GET(request: Request) {
  const refusal = await refusePaperPdf(request, { open: false });
  if (refusal) return refusal;
  try {
    const range = request.headers.get('range');
    const response = await fetch(source, {
      headers: range ? { range } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return new Response('PDF unavailable', { status: 502 });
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
    headers.set('cache-control', 'private, no-store');
    headers.set('x-content-type-options', 'nosniff');
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return new Response('PDF unavailable', { status: 502 });
  }
}
