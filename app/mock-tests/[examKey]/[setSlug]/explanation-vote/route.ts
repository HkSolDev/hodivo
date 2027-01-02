import { proxyMockTestBackendRequest } from '../../../../../components/mock-tests/mock-test-data';

export async function POST(
  request: Request,
  context: { params: Promise<{ examKey: string; setSlug: string }> },
) {
  const { examKey, setSlug } = await context.params;
  return proxyMockTestBackendRequest(
    request,
    `/api/mock-tests/${encodeURIComponent(examKey)}/${encodeURIComponent(setSlug)}/explanation-vote`,
  );
}
