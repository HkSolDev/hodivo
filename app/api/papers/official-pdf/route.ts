import { get } from 'node:https';
import { Readable } from 'node:stream';
import { getCACertificates } from 'node:tls';
import { allowedPaperPdfUrl } from '../../../../components/papers/papers-data';
import {
  isStoredPdf,
  verifySignedPaperPdfUrl,
} from '../../../../components/papers/paper-pdf-proxy';
import { refusePaperPdf } from '../../../../components/papers/paper-access';

// JKSSB's certificate chain uses ISRG Root YR, absent from older Node bundles.
const LETSENCRYPT_ROOT_YR = `-----BEGIN CERTIFICATE-----
MIIFKTCCAxGgAwIBAgIRAOxGNJNgz0sP+KmC2Tqpyj0wDQYJKoZIhvcNAQELBQAw
LjELMAkGA1UEBhMCVVMxDTALBgNVBAoTBElTUkcxEDAOBgNVBAMTB1Jvb3QgWVIw
HhcNMjUwOTAzMDAwMDAwWhcNNDUwOTAyMjM1OTU5WjAuMQswCQYDVQQGEwJVUzEN
MAsGA1UEChMESVNSRzEQMA4GA1UEAxMHUm9vdCBZUjCCAiIwDQYJKoZIhvcNAQEB
BQADggIPADCCAgoCggIBANvGJnN78CTJdWL3+eGfsLN5TrNBJs+VH9hRXqRbwxu9
sGNiB0BD1fcOxbSUQCJIM1xE13Db+5Cw1w0s0EBYsvuIP/6joF0w8cuImbgR1OGg
YbSQ4OpzI+DG8SGuTlcE873OCS+kh3srlo6vl43M5OJg4Aeo1sfHp6kTJDoIiFBN
JAY+OKfX/FUvYKuhjT+no49lmqmupSBI5PkBQiqrEGtWU5uxU/cQWHGu8jSjFBzn
ZqvbNPLMXMLFxCb3WTfrJBXXjqvWG+v4bjzxjjeAtOlU7qarRDvNOyAuQYLln904
M+faKx8hnLCpJ15ZqaEgcNlY+9MMWcC5yvL2A2j3l9+2buggZX+dOE91zYmIdawT
vSZuVvlbRrAlLxIB6pwMBjneXCjYQ8+3BCCjssbSNpZU3hTcBDdhfAlEDlYr6pEa
tnMdmDT5BqnKC92bd0EhM1fbLHioLccLCuievT8ZkPhZrq7Mii7gNXAcUEAR8+lz
Yal+9zTg7C5DALyVOeG/CqfRAMn1KSHCR0NSA6P8tn/mGRlnCct5rtVCLnVySVpU
6H1qGg3DgTOuskf8eahTMiYbI5ezPJmO5ertalskQ1utp74+eDy92PI4ftHKTbq9
IWhH4YZKh3WnJEIt+oQvlYZbY8tpEroKrFB6PFGzrJIDRyts4HqvuH52RFj2zv/B
AgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNVHRMBAf8EBTADAQH/MB0GA1Ud
DgQWBBTe51tg0CJtQCh9Pw0B/qS1UrRRlDANBgkqhkiG9w0BAQsFAAOCAgEAWHnf
713Bdkq7t5yN2dNIgQakUb94X9WuyhMEHHkgx4oDpSUlnG0w4g94MoqaEUE31ZjR
LU7L5LD1g9ujFHTQu8AD215AHMVQFbm6j8hQxdXHAzDajFNQnOlDJrLjzIx176oy
AjvUtejZx2NNmdb5fd0WGVGsCdoAJ3N8ozo7ajE8t6vfxStZb4BQ9WYJGHUDrv2N
i5tJF6CNiPnlzs3BUfECRbE4JSk+jvy8+VoGiFE8qsH/j78x2fjgQhAQFV7P7Zxy
dBTZ1wEkNpZNW2qnaK1SKBLa+xf6E06YRIq5uaI+HWH8SY1y5VbRgzq40EKg3yxP
06fz+uYAUIFJoLNfhwRCc3Q6pQVuMX3yAjHAes4gk4moGcLQ5p7HAh39yeylZc1J
41sx/jKwLIkPE6Rr1Nf4pxdsxf9SA4yOEiAkDgq04DVxn8hgYFdUtBCuiuVC2heA
EiqVEa+8QZjuw8Gj0EbHXcRd1nInvGqRS1o9Is7YBdQN57X1AYveGBNNqjICSb7c
awuw1EawTDrs13VUlJVEsbQ0/O/1aaV73mCdOQ8azqL2KTv1Ewu1xbquE2S+kdQU
To9TUwat3wUA6cwXh1EfpS/3fJ0aGah5hdpRyoCLDlsSn8tkrjMfFFX0viC+GxHc
sI1ANRYvqSFC2X1VRZfDg+wD6E21BccmifG4yWc=
-----END CERTIFICATE-----`;

const PDF_TIMEOUT_MS = 15000;

function fetchJkssbPdf(source: URL, range: string | null, signal: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    const upstream = get(
      source,
      {
        ca: [...getCACertificates('default'), LETSENCRYPT_ROOT_YR],
        headers: range ? { range } : {},
        signal,
        timeout: PDF_TIMEOUT_MS,
      },
      (incoming) => {
        clearTimeout(headerDeadline);
        const status = incoming.statusCode ?? 502;
        if (status < 200 || status >= 300) {
          incoming.destroy();
          reject(new Error('PDF unavailable'));
          return;
        }
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (typeof value === 'string') headers.set(name, value);
        }
        if (status === 204 || status === 205) {
          incoming.destroy();
          resolve(new Response(null, { status, headers }));
          return;
        }
        const reader = Readable.toWeb(incoming).getReader();
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            const chunk = await reader.read();
            if (chunk.done) controller.close();
            else controller.enqueue(chunk.value);
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });
        resolve(new Response(body, { status, headers }));
      },
    );
    // Bound the wait for headers without imposing a deadline on an active PDF stream.
    const headerDeadline = setTimeout(() => {
      upstream.destroy(new Error('PDF response timed out'));
    }, PDF_TIMEOUT_MS);
    upstream.on('timeout', () => {
      upstream.destroy(new Error('PDF stream timed out'));
    });
    upstream.on('error', (error) => {
      clearTimeout(headerDeadline);
      reject(error);
    });
  });
}

// Sends a paper PDF, or the CDN address of a stored one, after the rate limit and
// sign-in checks. Rules and reasons: docs/PAPER_PDF_ACCESS.md
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get('url');
  const sig = searchParams.get('sig');
  const open = sig !== null && searchParams.get('open') === '1';
  const source =
    sig !== null
      ? verifySignedPaperPdfUrl(rawUrl, sig, open)
      : allowedPaperPdfUrl(rawUrl);
  if (!source) return new Response('Invalid PDF source', { status: 400 });
  const refusal = await refusePaperPdf(request, { open });
  if (refusal) return refusal;
  // Naming the address instead of streaming keeps stored files off our server.
  if (isStoredPdf(source))
    return Response.json(
      { url: source },
      { headers: { 'cache-control': 'private, no-store' } },
    );
  try {
    const range = request.headers.get('range');
    const url = new URL(source);
    const response =
      url.hostname === 'jkssb.nic.in'
        ? await fetchJkssbPdf(url, range, request.signal)
        : await fetch(source, {
            headers: range ? { range } : {},
            redirect: 'error',
            signal: AbortSignal.timeout(PDF_TIMEOUT_MS),
          });
    const contentType = response.headers
      .get('content-type')
      ?.split(';', 1)[0]
      ?.trim()
      .toLowerCase();
    if (
      !response.ok ||
      (contentType &&
        contentType !== 'application/pdf' &&
        contentType !== 'application/octet-stream')
    ) {
      await response.body?.cancel();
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
    headers.set('x-content-type-options', 'nosniff');
    headers.set(
      'cache-control',
      open ? 'public, max-age=3600' : 'private, no-store',
    );
    return new Response(response.body, {
      status: response.status,
      headers,
    });
  } catch {
    return new Response('PDF unavailable', { status: 502 });
  }
}
