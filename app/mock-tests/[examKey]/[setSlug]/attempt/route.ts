import { proxyMockTestBackendRequest } from '../../../../../components/mock-tests/mock-test-data';

export async function GET(
  request: Request,
  context: { params: Promise<{ examKey: string; setSlug: string }> },
) {
  const { examKey, setSlug } = await context.params;
  const url = new URL(request.url);
  return proxyMockTestBackendRequest(
    request,
    `/api/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}/attempt${url.search}`,
  );
}
