export const JOB_QUALIFICATIONS = [
  { value: 'TENTH', label: '10th' },
  { value: 'TWELFTH', label: '12th' },
  { value: 'DIPLOMA', label: 'Diploma' },
  { value: 'BACHELORS', label: 'Graduation' },
  { value: 'MASTERS', label: 'Postgraduation' },
  { value: 'PHD', label: 'PhD' },
] as const;

export const PUBLIC_SORT_OPTIONS = [
  { value: 'newest', label: 'Latest' },
  { value: 'popular', label: 'Trending' },
  { value: 'soonest', label: 'Closing soon' },
] as const;

export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;

export function normalizeIndianState(raw: string | undefined): string {
  const clean = (raw ?? '').trim().normalize('NFC').toLowerCase();
  if (!clean) return '';
  return INDIAN_STATES.find((state) => state.toLowerCase() === clean) ?? '';
}

export const JOB_STATUSES = ['open', 'closed', 'all'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export interface JobFilters {
  q: string;
  qualification: (typeof JOB_QUALIFICATIONS)[number]['value'] | '';
  sort: 'newest' | 'popular' | 'soonest' | 'furthest';
  state?: string;
  status?: JobStatus;
}

export function readJobFilters(params: URLSearchParams): JobFilters | null {
  if (
    ['q', 'qualification', 'sort', 'state', 'status'].some(
      (key) => params.getAll(key).length > 1,
    )
  )
    return null;
  const rawQuery = params.get('q') ?? '';
  if (rawQuery.length > 100 || /[\u0000-\u001f\u007f]/u.test(rawQuery))
    return null;
  const q = rawQuery.trim().normalize('NFC');
  const rawQualification = params.get('qualification') ?? '';
  const qualification =
    JOB_QUALIFICATIONS.find((option) => option.value === rawQualification)
      ?.value ?? '';
  if (rawQualification && !qualification) return null;
  const sort = params.get('sort') ?? 'newest';
  if (
    sort !== 'newest' &&
    sort !== 'popular' &&
    sort !== 'soonest' &&
    sort !== 'furthest'
  )
    return null;
  const rawState = (params.get('state') ?? '').trim();
  const state = normalizeIndianState(rawState);
  if (rawState && !state) return null;
  const rawStatus = params.get('status');
  const status =
    rawStatus === null
      ? undefined
      : JOB_STATUSES.find((option) => option === rawStatus);
  if (rawStatus !== null && !status) return null;
  return {
    q,
    qualification,
    sort,
    ...(state ? { state } : {}),
    ...(status ? { status } : {}),
  };
}

export function jobSearchParams(filters: JobFilters, page = 1) {
  const params = new URLSearchParams({ sort: filters.sort });
  if (filters.q) params.set('q', filters.q);
  if (filters.qualification) params.set('qualification', filters.qualification);
  if (filters.state) params.set('state', filters.state);
  if (filters.status && filters.status !== 'open')
    params.set('status', filters.status);
  if (page > 1) params.set('page', String(page));
  return params;
}
