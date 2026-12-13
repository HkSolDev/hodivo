import type { PublicJobItem } from './types.js';
import { isValidIsoDateTime, validateSavedJobItem } from './saved-jobs-api.js';

export interface AppliedJobItem extends PublicJobItem {
  appliedAt: string;
}

export interface AppliedJobsResponse {
  data: AppliedJobItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function fetchAppliedJobs(page = 1): Promise<AppliedJobsResponse> {
  const safePage = Math.max(1, Math.min(Math.floor(page), 10_000));
  let response: Response;
  try {
    response = await fetch(`/api/applied-jobs?page=${safePage}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error(
      'Couldn’t reach Hodivo. Check your connection and try again.',
    );
  }

  if (response.status === 401) {
    throw new Error('Please sign in again.');
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg =
      isRecord(data) && typeof data.error === 'string' ? data.error : null;
    throw new Error(errorMsg || 'Couldn’t load applied jobs.');
  }

  if (
    !isRecord(data) ||
    !Array.isArray(data.data) ||
    !isRecord(data.pagination) ||
    typeof data.pagination.page !== 'number' ||
    typeof data.pagination.pageSize !== 'number' ||
    typeof data.pagination.totalItems !== 'number' ||
    typeof data.pagination.totalPages !== 'number'
  ) {
    throw new Error('Hodivo returned an invalid applied jobs format.');
  }

  const items: AppliedJobItem[] = data.data.map((raw) => {
    if (!isRecord(raw) || !isValidIsoDateTime(raw.appliedAt)) {
      throw new Error('Hodivo returned an invalid applied job timestamp.');
    }
    const base = validateSavedJobItem({ ...raw, savedAt: raw.appliedAt });
    return {
      ...base,
      appliedAt: raw.appliedAt,
    };
  });

  return {
    data: items,
    pagination: {
      page: data.pagination.page,
      pageSize: data.pagination.pageSize,
      totalItems: data.pagination.totalItems,
      totalPages: data.pagination.totalPages,
    },
  };
}

export async function applyJobApi(
  jobId: string,
): Promise<{ applied: true; appliedAt: string }> {
  let response: Response;
  try {
    response = await fetch(`/api/applied-jobs/${encodeURIComponent(jobId)}`, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error(
      'Couldn’t reach Hodivo. Check your connection and try again.',
    );
  }

  if (response.status === 401) {
    throw new Error('Please sign in again.');
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const errorMsg =
      isRecord(data) && typeof data.error === 'string' ? data.error : null;
    throw new Error(errorMsg || 'Couldn’t mark job as applied.');
  }

  if (
    !isRecord(data) ||
    data.applied !== true ||
    !isValidIsoDateTime(data.appliedAt)
  ) {
    throw new Error(
      'Hodivo returned an unexpected response. Please try again.',
    );
  }

  return { applied: true, appliedAt: data.appliedAt };
}
