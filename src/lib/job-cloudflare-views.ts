export type CloudflareAnalyticsConfig = {
  token: string;
  accountId: string;
  hostname: string;
};

const PATH_LIMIT = 100;
const MAX_PAGES = 20;
const INCOMPLETE =
  'Cloudflare Analytics returned invalid or incomplete path coverage';

export async function fetchCloudflareJobViews(
  config: CloudflareAnalyticsConfig,
  since: Date,
  until: Date,
  request = fetch,
) {
  async function fetchPage(
    order: 'count_DESC' | 'requestPath_ASC',
    after?: string,
  ) {
    const response = await request(
      'https://api.cloudflare.com/client/v4/graphql',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.token}`,
          'Content-Type': 'application/json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          query: `query JobViews($account: string!, $filter: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!) {
          viewer {
            accounts(filter: { accountTag: $account }) {
              rumPageloadEventsAdaptiveGroups(limit: ${PATH_LIMIT}, orderBy: [${order}], filter: $filter) {
                count
                dimensions { requestPath }
              }
            }
          }
        }`,
          variables: {
            account: config.accountId,
            filter: {
              datetime_geq: since.toISOString(),
              datetime_lt: until.toISOString(),
              requestHost: config.hostname,
              requestPath_like: '/jobs/%',
              ...(after === undefined ? {} : { requestPath_gt: after }),
            },
          },
        }),
      },
    );
    if (!response.ok)
      throw new Error(`Cloudflare Analytics returned HTTP ${response.status}`);
    const result: unknown = await response.json();
    const root = record(result);
    if (
      root?.errors != null &&
      (!Array.isArray(root.errors) || root.errors.length)
    ) {
      throw new Error('Cloudflare Analytics returned GraphQL errors');
    }
    const accounts = record(record(root?.data)?.viewer)?.accounts;
    const rows: unknown =
      Array.isArray(accounts) && accounts.length === 1
        ? record(accounts[0])?.rumPageloadEventsAdaptiveGroups
        : undefined;
    if (!Array.isArray(rows) || rows.length > PATH_LIMIT)
      throw new Error(INCOMPLETE);
    const counts = new Map<string, number>();
    let previous = after;
    for (const row of rows as unknown[]) {
      const path = record(record(row)?.dimensions)?.requestPath;
      const count = record(row)?.count;
      if (
        typeof path !== 'string' ||
        !path.startsWith('/jobs/') ||
        counts.has(path) ||
        (order === 'requestPath_ASC' &&
          previous !== undefined &&
          Buffer.compare(Buffer.from(path), Buffer.from(previous)) <= 0) ||
        typeof count !== 'number' ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        throw new Error(INCOMPLETE);
      counts.set(path, count);
      previous = path;
    }
    return { counts, lastPath: previous };
  }

  const first = await fetchPage('count_DESC');
  if (first.counts.size < PATH_LIMIT) return first.counts;

  // Switching to path order gives a unique pagination key even when counts tie.
  const complete = new Map<string, number>();
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { counts, lastPath } = await fetchPage('requestPath_ASC', after);
    for (const [path, count] of counts) complete.set(path, count);
    if (counts.size < PATH_LIMIT) {
      if ([...first.counts.keys()].some((path) => !complete.has(path)))
        throw new Error(INCOMPLETE);
      return complete;
    }
    after = lastPath;
  }
  throw new Error(INCOMPLETE);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
