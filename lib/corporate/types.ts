// The shapes returned by /api/corporate, as listed in CORPORATE_JOBS_API.md.
export type CorporatePlace = {
  slug: string;
  city: string | null;
  countryCode: string | null;
  indexable?: boolean;
  publishedAt?: string;
};

export type CorporateCard = {
  id: string;
  slug: string;
  title: string;
  field: string;
  countryCode: string | null;
  city: string | null;
  workMode: string | null;
  remoteScope: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  postedDate: string | null;
  publishedAt: string;
  company: { name: string };
};

export type CorporateListCard = CorporateCard & {
  places: CorporatePlace[];
  payVaries: boolean;
  workModeVaries: boolean;
};

export type CorporateTrackedJob = CorporateCard & {
  applyUrl?: string;
  savedAt: string | null;
  appliedAt: string | null;
  removed: boolean;
};

export type CorporateList = {
  data: CorporateListCard[];
  pagination: { page: number; totalItems: number; totalPages: number };
};

export type CorporateFilters = {
  fields: { field: string }[];
  places: { countryCode: string; city: string | null }[];
  roles: { slug: string; name: string }[];
};

export type CorporateJobPage = {
  job: CorporateCard & {
    seoTitle: string;
    seoDescription: string;
    summary: string;
    applyUrl: string;
    employmentType: string | null;
    eligibilityQuote: string | null;
    visaSponsorship: boolean | null;
    experienceMinYears: number | null;
    experienceMaxYears: number | null;
    education: string | null;
    mustHaveSkills: string[];
    goodToHaveSkills: string[];
    languages: string[];
    licences: string[];
    benefits: string | null;
    workingHours: string | null;
    closingDate: string | null;
    publishedAt: string;
    lastCheckedAt: string;
    indexable: boolean;
  };
  otherPlaces: CorporatePlace[];
  similar: CorporateCard[];
  fromCompany: CorporateCard[];
  prepare: { role: string; slug: string; stages: string[] };
};

export type CorporateRoleSummary = {
  name: string;
  field: string;
  slug: string;
  stages: number;
  jobs: number;
};

export type CorporateTier = 'START' | 'CORE' | 'DEEP';

export type CorporateStageVideo = {
  youtubeId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  language: string;
  durationSeconds: number | null;
  why: string;
  tier: CorporateTier;
};

export type CorporateStageLink = {
  type: string;
  title: string;
  source: string;
  url: string;
  why: string;
  tier: CorporateTier;
};

export type CorporateRoleStage = {
  key: string;
  title: string;
  summary: string;
  whyItMatters: string;
  skills: string[];
  checkpoint: string | null;
  videos: CorporateStageVideo[];
  links: CorporateStageLink[];
};

export type CorporateRolePage = {
  name: string;
  field: string;
  slug: string;
  stages: CorporateRoleStage[];
  jobs: CorporateCard[];
};
