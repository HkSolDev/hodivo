// Server-side reads of the public corporate API.
import type {
  CorporateFilters,
  CorporateJobPage,
  CorporateList,
  CorporateRolePage,
  CorporateRoleSummary,
} from './types.js';

const backend = () =>
  process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';

// Short cache, matching the API: expired jobs must leave the site quickly.
async function read<T>(path: string): Promise<T | null> {
  const response = await fetch(`${backend()}/api/corporate/${path}`, {
    next: { revalidate: 60 },
  });
  // 400, 404 and 410 mean "no such page"; anything else is a real failure.
  if ([400, 404, 410].includes(response.status)) return null;
  if (!response.ok) throw new Error(`Corporate API ${response.status}`);
  return (await response.json()) as T;
}

export const readJobList = (query: URLSearchParams) => {
  // The API wants no parameter rather than an empty one.
  const sent = new URLSearchParams(query);
  if (!sent.get('country')) sent.delete('country');
  return read<CorporateList>(`jobs?${sent}`);
};
export const readFilters = () => read<CorporateFilters>('filters');
export const readJob = (slug: string) =>
  read<CorporateJobPage>(`jobs/${encodeURIComponent(slug)}`);
export const readRoles = () => read<{ roles: CorporateRoleSummary[] }>('roles');
export const readRole = (slug: string) =>
  read<CorporateRolePage>(`roles/${encodeURIComponent(slug)}`);
