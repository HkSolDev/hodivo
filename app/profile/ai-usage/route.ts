import { proxyMockTestBackendRequest } from '../../../components/mock-tests/mock-test-data';

export function GET(request: Request) {
  return proxyMockTestBackendRequest(request, '/api/mock-ai/usage');
}
