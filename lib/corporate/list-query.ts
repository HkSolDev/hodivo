// Turns the page's address into the API query. A form sends one parameter per
// ticked box; the API takes one comma list.
const SINGLE = ['q', 'field', 'country', 'city', 'role', 'experience', 'days'];
const MANY = ['workMode', 'type'];
const STRICT_PAGE = /^[1-9]\d*$/;

export type PageParams = Record<string, string | string[] | undefined>;

export function parsePage(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || !STRICT_PAGE.test(value)) return null;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : null;
}

export function listQuery(params: PageParams): URLSearchParams {
  const query = new URLSearchParams();
  for (const name of [...SINGLE, ...MANY, 'visa', 'page']) {
    const values = [params[name] ?? []].flat().filter(Boolean);
    if (!values.length) continue;
    query.set(name, MANY.includes(name) ? values.join(',') : values[0]!);
  }
  // The quick work mode buttons win over the ticks in the panel; "All" is empty.
  const mode = [params.mode ?? []].flat()[0];
  if (mode) query.set('workMode', mode);
  else if (mode === '') query.delete('workMode');
  // An empty country means "All countries" was chosen: keep it, or the next page
  // would guess a country again.
  if (params.country === '') query.set('country', '');
  return query;
}

export function pageHref(query: URLSearchParams, page: number): string {
  const next = new URLSearchParams(query);
  if (page > 1) next.set('page', String(page));
  else next.delete('page');
  const text = next.toString();
  return text ? `/corporate/jobs?${text}` : '/corporate/jobs';
}
