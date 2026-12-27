export type StandardVerticalCategory = 'UR' | 'OBC' | 'SC' | 'ST' | 'EWS';

export type ReservationType = 'vertical' | 'horizontal' | 'total' | 'other';

export interface NormalizedCategoryMatch {
  canonical: string;
  reservationType: ReservationType;
  originalLabel: string;
}

export interface CategoryWiseVacancyRow {
  category: string;
  count: number | null;
  original_label?: string | null;
}

export interface VacancyBreakdownRow {
  category: string | null;
  count: number | null;
  region_or_organisation?: string | null;
  state?: string | null;
  district?: string | null;
  organisation?: string | null;
  department?: string | null;
  discipline?: string | null;
  gender?: string | null;
  reservation_type?: ReservationType | null;
  original_label?: string | null;
  source_page?: number | null;
}

export class VacancyValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'VacancyValidationError';
    this.code = code;
  }
}

const MAX_VACANCY_COUNT = 10_000_000;
const MAX_LABEL_LENGTH = 120;
const MAX_BREAKDOWN_ROWS = 500;

const STANDARD_VERTICAL_ALIASES: Readonly<
  Record<string, StandardVerticalCategory>
> = {
  ur: 'UR',
  unreserved: 'UR',
  'unreserved (ur)': 'UR',
  general: 'UR',
  'general (oc)': 'UR',
  gen: 'UR',
  'general / ur': 'UR',
  'general/ur': 'UR',
  'general (ur)': 'UR',
  'ur / general': 'UR',
  'ur/general': 'UR',
  'general / unreserved': 'UR',
  'general/unreserved': 'UR',
  obc: 'OBC',
  'obc-ncl': 'OBC',
  obc_ncl: 'OBC',
  'obc ncl': 'OBC',
  'obc (ncl)': 'OBC',
  'obc(ncl)': 'OBC',
  'obc-non creamy layer': 'OBC',
  'obc (non-creamy layer)': 'OBC',
  'other backward class': 'OBC',
  'other backward classes': 'OBC',
  'other backward class (obc)': 'OBC',
  'other backward classes (obc)': 'OBC',
  sc: 'SC',
  'scheduled caste': 'SC',
  'scheduled castes': 'SC',
  'scheduled caste (sc)': 'SC',
  'scheduled castes (sc)': 'SC',
  st: 'ST',
  'scheduled tribe': 'ST',
  'scheduled tribes': 'ST',
  'scheduled tribe (st)': 'ST',
  'scheduled tribes (st)': 'ST',
  ews: 'EWS',
  'economically weaker section': 'EWS',
  'economically weaker sections': 'EWS',
  'economically weaker section (ews)': 'EWS',
  'economically weaker sections (ews)': 'EWS',
};

const STATE_VERTICAL_CATEGORIES: Readonly<Record<string, string>> = {
  bc: 'BC',
  'bc-a': 'BC-A',
  'bc a': 'BC-A',
  'bc-b': 'BC-B',
  'bc b': 'BC-B',
  'bc-c': 'BC-C',
  'bc c': 'BC-C',
  'bc-d': 'BC-D',
  'bc d': 'BC-D',
  'bc-e': 'BC-E',
  'bc e': 'BC-E',
  'bc-i': 'BC-I',
  'bc i': 'BC-I',
  'bc-ii': 'BC-II',
  'bc ii': 'BC-II',
  'bc-1': 'BC-1',
  'bc 1': 'BC-1',
  'bc-2': 'BC-2',
  'bc 2': 'BC-2',
  bcm: 'BCM',
  ebc: 'EBC',
  mbc: 'MBC',
  sebc: 'SEBC',
  'vj-a': 'VJ-A',
  'vj a': 'VJ-A',
  vj: 'VJ',
  'nt-b': 'NT-B',
  'nt b': 'NT-B',
  'nt-c': 'NT-C',
  'nt c': 'NT-C',
  'nt-d': 'NT-D',
  'nt d': 'NT-D',
  sbc: 'SBC',
  sca: 'SCA',
  'sc-a': 'SC-A',
  'sc-b': 'SC-B',
  'sc-c': 'SC-C',
  'sc-d': 'SC-D',
  'st-a': 'ST-A',
  'st-b': 'ST-B',
  'st-h': 'ST-H',
  'st-p': 'ST-P',
  'obc-a': 'OBC-A',
  'obc-b': 'OBC-B',
  om: 'OM',
  rba: 'RBA',
  alc: 'ALC',
  ib: 'IB',
  psp: 'PSP',
  osc: 'OSC',
  dnc: 'DNC',
};

const HORIZONTAL_ALIASES: Readonly<Record<string, string>> = {
  pwbd: 'PwBD',
  pwd: 'PwD',
  ph: 'PwBD',
  'ex-servicemen': 'Ex-Servicemen',
  'ex servicemen': 'Ex-Servicemen',
  esm: 'Ex-Servicemen',
  women: 'Women',
  female: 'Women',
  sports: 'Sports',
  'sports quota': 'Sports',
  'freedom fighter': 'Freedom Fighter',
  dff: 'Freedom Fighter',
};

const TOTAL_ALIASES = new Set([
  'total',
  'grand total',
  'all',
  'all categories',
  'overall',
]);

const VALID_RESERVATION_TYPES = new Set<ReservationType>([
  'vertical',
  'horizontal',
  'total',
  'other',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function validateOptionalText(
  value: unknown,
  field: string,
  maxLength = MAX_LABEL_LENGTH,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new VacancyValidationError(
      'invalid_vacancy_breakdown',
      `${field} must be a string or null.`,
    );
  }
  const trimmed = normalizeWhitespace(value);
  if (!trimmed) return null;
  if (trimmed.length > maxLength || /[\u0000-\u001f\u007f]/u.test(trimmed)) {
    throw new VacancyValidationError(
      'invalid_vacancy_breakdown',
      `${field} exceeds length limit or contains control characters.`,
    );
  }
  return trimmed;
}

export function validateVacancyCount(
  value: unknown,
  field = 'count',
): number | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_VACANCY_COUNT
  ) {
    throw new VacancyValidationError(
      'invalid_vacancy_count',
      `${field} must be a non-negative safe integer or null.`,
    );
  }
  return value;
}

export function normalizeCategoryIdentifier(
  raw: string,
): NormalizedCategoryMatch | null {
  const cleaned = normalizeWhitespace(raw);
  if (!cleaned || cleaned.length > MAX_LABEL_LENGTH) return null;
  const key = cleaned.toLowerCase();

  const standard = STANDARD_VERTICAL_ALIASES[key];
  if (standard) {
    return {
      canonical: standard,
      reservationType: 'vertical',
      originalLabel: cleaned,
    };
  }

  const stateCat = STATE_VERTICAL_CATEGORIES[key];
  if (stateCat) {
    return {
      canonical: stateCat,
      reservationType: 'vertical',
      originalLabel: cleaned,
    };
  }

  const horizontal = HORIZONTAL_ALIASES[key];
  if (horizontal) {
    return {
      canonical: horizontal,
      reservationType: 'horizontal',
      originalLabel: cleaned,
    };
  }

  if (TOTAL_ALIASES.has(key)) {
    return {
      canonical: 'Total',
      reservationType: 'total',
      originalLabel: cleaned,
    };
  }

  return null;
}

export function normalizeCategoryWiseVacancies(
  raw: unknown,
): CategoryWiseVacancyRow[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new VacancyValidationError(
      'invalid_category_wise_vacancies',
      'category_wise_vacancies must be an array or null.',
    );
  }
  if (raw.length === 0) return null;
  if (raw.length > 50) {
    throw new VacancyValidationError(
      'invalid_category_wise_vacancies',
      'category_wise_vacancies exceeds maximum allowed entries.',
    );
  }

  const seen = new Set<string>();
  const rows: CategoryWiseVacancyRow[] = [];

  for (const item of raw) {
    if (!isRecord(item) || typeof item.category !== 'string') {
      throw new VacancyValidationError(
        'invalid_category_wise_vacancies',
        'Each category_wise_vacancies item must be an object with a category string.',
      );
    }

    const match = normalizeCategoryIdentifier(item.category);
    if (!match || match.reservationType !== 'vertical') {
      throw new VacancyValidationError(
        'invalid_vacancy_category',
        `Invalid vertical reservation category "${item.category}" in category_wise_vacancies.`,
      );
    }

    if (seen.has(match.canonical)) {
      throw new VacancyValidationError(
        'duplicate_vacancy_category',
        `Duplicate canonical category "${match.canonical}" in category_wise_vacancies.`,
      );
    }
    seen.add(match.canonical);

    const count = validateVacancyCount(
      item.count,
      'category_wise_vacancies.count',
    );
    const row: CategoryWiseVacancyRow = {
      category: match.canonical,
      count,
    };

    const explicitOriginal = validateOptionalText(
      item.original_label,
      'category_wise_vacancies.original_label',
    );
    if (explicitOriginal) {
      row.original_label = explicitOriginal;
    } else if (match.originalLabel !== match.canonical) {
      row.original_label = match.originalLabel;
    }

    rows.push(row);
  }

  return rows;
}

function normalizeBreakdownRow(raw: unknown): VacancyBreakdownRow {
  if (!isRecord(raw)) {
    throw new VacancyValidationError(
      'invalid_vacancy_breakdown',
      'Each vacancy_breakdown entry must be an object.',
    );
  }

  const rawCategory = validateOptionalText(
    raw.category,
    'vacancy_breakdown.category',
  );
  const count = validateVacancyCount(raw.count, 'vacancy_breakdown.count');

  let reservationType: ReservationType | null | undefined;
  if (raw.reservation_type !== undefined) {
    if (raw.reservation_type === null) {
      reservationType = null;
    } else if (
      typeof raw.reservation_type === 'string' &&
      VALID_RESERVATION_TYPES.has(raw.reservation_type as ReservationType)
    ) {
      reservationType = raw.reservation_type as ReservationType;
    } else {
      const label =
        typeof raw.reservation_type === 'string'
          ? raw.reservation_type
          : typeof raw.reservation_type;
      throw new VacancyValidationError(
        'invalid_vacancy_breakdown',
        `Invalid reservation_type "${label}".`,
      );
    }
  }

  let category: string | null = rawCategory ?? null;
  let originalLabel = validateOptionalText(
    raw.original_label,
    'vacancy_breakdown.original_label',
  );

  if (category) {
    const match = normalizeCategoryIdentifier(category);
    if (match) {
      if (!originalLabel && match.originalLabel !== match.canonical) {
        originalLabel = match.originalLabel;
      }
      category = match.canonical;
      if (reservationType === undefined) {
        reservationType = match.reservationType;
      }
    }
  }

  const row: VacancyBreakdownRow = {
    category,
    count,
  };

  const optionalStringFields = [
    'region_or_organisation',
    'state',
    'district',
    'organisation',
    'department',
    'discipline',
    'gender',
  ] as const;

  for (const field of optionalStringFields) {
    const val = validateOptionalText(raw[field], `vacancy_breakdown.${field}`);
    if (val !== undefined) {
      row[field] = val;
    }
  }

  if (reservationType !== undefined) {
    row.reservation_type = reservationType;
  }
  if (originalLabel !== undefined) {
    row.original_label = originalLabel;
  }
  if (raw.source_page !== undefined) {
    if (raw.source_page === null) {
      row.source_page = null;
    } else if (
      typeof raw.source_page === 'number' &&
      Number.isSafeInteger(raw.source_page) &&
      raw.source_page >= 1 &&
      raw.source_page <= 10_000
    ) {
      row.source_page = raw.source_page;
    } else {
      throw new VacancyValidationError(
        'invalid_vacancy_breakdown',
        'vacancy_breakdown.source_page must be a positive integer or null.',
      );
    }
  }

  return row;
}

function normalizeLegacyCategoryMap(
  raw: Record<string, unknown>,
): VacancyBreakdownRow[] {
  const entries = Object.entries(raw);
  if (entries.length === 0) return [];

  const rows: VacancyBreakdownRow[] = [];
  for (const [key, val] of entries) {
    const match = normalizeCategoryIdentifier(key);
    if (!match) {
      throw new VacancyValidationError(
        'invalid_vacancy_breakdown',
        `Unsupported object key "${key}" in vacancy_breakdown.`,
      );
    }
    const count = validateVacancyCount(val, `vacancy_breakdown.${key}`);
    const row: VacancyBreakdownRow = {
      category: match.canonical,
      count,
      reservation_type: match.reservationType,
    };
    if (match.originalLabel !== match.canonical) {
      row.original_label = match.originalLabel;
    }
    rows.push(row);
  }

  return rows;
}

export function normalizeVacancyBreakdown(
  raw: unknown,
): VacancyBreakdownRow[] | null {
  if (raw === undefined || raw === null) return null;

  if (Array.isArray(raw)) {
    if (raw.length === 0) return null;
    if (raw.length > MAX_BREAKDOWN_ROWS) {
      throw new VacancyValidationError(
        'invalid_vacancy_breakdown',
        `vacancy_breakdown exceeds maximum of ${MAX_BREAKDOWN_ROWS} rows.`,
      );
    }
    const rows: VacancyBreakdownRow[] = [];
    for (const item of raw) {
      if (isRecord(item) && isRecord(item.categoryBreakdown)) {
        rows.push(...normalizeLegacyCategoryMap(item.categoryBreakdown));
      } else {
        rows.push(normalizeBreakdownRow(item));
      }
    }
    return rows.length > 0 ? rows : null;
  }

  if (isRecord(raw)) {
    const rows = normalizeLegacyCategoryMap(raw);
    return rows.length > 0 ? rows : null;
  }

  throw new VacancyValidationError(
    'invalid_vacancy_breakdown',
    'vacancy_breakdown must be an array of rows, a recognized category-count map, or null.',
  );
}

export interface ResolvedPostVacancies {
  vacancies: number | null;
  categoryWiseVacancies: CategoryWiseVacancyRow[] | null;
  vacancyBreakdown: VacancyBreakdownRow[] | null;
}

export function resolvePostVacancyFields(params: {
  postVacancies: unknown;
  reviewedDetails: Record<string, unknown>;
  researchDetails: Record<string, unknown>;
  postIndex: number;
  totalPostsInBundle: number;
}): ResolvedPostVacancies {
  const {
    postVacancies,
    reviewedDetails,
    researchDetails,
    postIndex,
    totalPostsInBundle,
  } = params;

  const topTotal = validateVacancyCount(postVacancies, 'vacancies');
  const rdTotal = validateVacancyCount(
    reviewedDetails.vacancies,
    'reviewedDetails.vacancies',
  );

  if (topTotal !== null && rdTotal !== null && topTotal !== rdTotal) {
    throw new VacancyValidationError(
      'conflicting_vacancies_total',
      `Conflicting vacancy totals: posts[].vacancies (${topTotal}) !== reviewedDetails.vacancies (${rdTotal}).`,
    );
  }
  const resolvedTotal = topTotal ?? rdTotal;

  const categoryWiseVacancies = normalizeCategoryWiseVacancies(
    reviewedDetails.category_wise_vacancies,
  );

  if (categoryWiseVacancies && resolvedTotal !== null) {
    const knownSum = categoryWiseVacancies.reduce(
      (sum, row) => sum + (row.count ?? 0),
      0,
    );
    if (knownSum > resolvedTotal) {
      throw new VacancyValidationError(
        'category_vacancies_exceed_total',
        `Sum of category_wise_vacancies (${knownSum}) exceeds official total (${resolvedTotal}).`,
      );
    }
  }

  let vacancyBreakdown: VacancyBreakdownRow[] | null = null;
  if (
    reviewedDetails.vacancy_breakdown !== undefined &&
    reviewedDetails.vacancy_breakdown !== null
  ) {
    vacancyBreakdown = normalizeVacancyBreakdown(
      reviewedDetails.vacancy_breakdown,
    );
  } else if (
    researchDetails.vacancyBreakdown !== undefined &&
    researchDetails.vacancyBreakdown !== null
  ) {
    const rdVb = researchDetails.vacancyBreakdown;
    if (Array.isArray(rdVb)) {
      let hasMissingPostIndex = false;
      for (const entry of rdVb) {
        if (!isRecord(entry)) {
          throw new VacancyValidationError(
            'invalid_vacancy_breakdown',
            'Each researchDetails.vacancyBreakdown entry must be an object.',
          );
        }
        if (entry.postIndex !== undefined) {
          if (
            typeof entry.postIndex !== 'number' ||
            !Number.isSafeInteger(entry.postIndex) ||
            entry.postIndex < 0 ||
            entry.postIndex >= totalPostsInBundle
          ) {
            const idxLabel =
              typeof entry.postIndex === 'number' ||
              typeof entry.postIndex === 'string'
                ? String(entry.postIndex)
                : typeof entry.postIndex;
            throw new VacancyValidationError(
              'invalid_vacancy_post_index',
              `Invalid postIndex "${idxLabel}" for bundle with ${totalPostsInBundle} post(s).`,
            );
          }
        } else {
          hasMissingPostIndex = true;
        }
      }

      if (totalPostsInBundle > 1) {
        if (hasMissingPostIndex) {
          throw new VacancyValidationError(
            'ambiguous_vacancy_breakdown',
            'Unindexed researchDetails.vacancyBreakdown cannot be assigned across multiple posts.',
          );
        }
        const matched = rdVb.filter(
          (entry) => isRecord(entry) && entry.postIndex === postIndex,
        );
        vacancyBreakdown =
          matched.length > 0 ? normalizeVacancyBreakdown(matched) : null;
      } else {
        vacancyBreakdown = normalizeVacancyBreakdown(rdVb);
      }
    } else if (isRecord(rdVb)) {
      if (totalPostsInBundle === 1) {
        vacancyBreakdown = normalizeVacancyBreakdown(rdVb);
      } else {
        throw new VacancyValidationError(
          'ambiguous_vacancy_breakdown',
          'Notification-level vacancyBreakdown object cannot be assigned across multiple posts.',
        );
      }
    } else {
      throw new VacancyValidationError(
        'invalid_vacancy_breakdown',
        'researchDetails.vacancyBreakdown must be an array or recognized object.',
      );
    }
  }

  return {
    vacancies: resolvedTotal,
    categoryWiseVacancies,
    vacancyBreakdown,
  };
}

function breakdownRowKey(row: VacancyBreakdownRow): string {
  const parts = [
    row.category,
    row.region_or_organisation,
    row.state,
    row.district,
    row.organisation,
    row.department,
    row.discipline,
    row.gender,
    row.reservation_type,
  ].map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''));
  return parts.join('|');
}

export function mergeCategoryWiseVacancies(
  existing: unknown,
  incoming: unknown,
  overwriteScalars = false,
): CategoryWiseVacancyRow[] | null {
  const exArr = Array.isArray(existing)
    ? existing.filter(
        (r): r is CategoryWiseVacancyRow =>
          isRecord(r) && typeof r.category === 'string',
      )
    : [];
  const incArr = Array.isArray(incoming)
    ? incoming.filter(
        (r): r is CategoryWiseVacancyRow =>
          isRecord(r) && typeof r.category === 'string',
      )
    : [];

  if (incArr.length === 0) {
    return exArr.length > 0 ? exArr : null;
  }
  if (exArr.length === 0) {
    return incArr;
  }

  const merged = exArr.map((row) => ({ ...row }));
  const indexByCategory = new Map<string, number>();
  merged.forEach((row, idx) => indexByCategory.set(row.category, idx));

  for (const incRow of incArr) {
    const idx = indexByCategory.get(incRow.category);
    if (idx === undefined) {
      indexByCategory.set(incRow.category, merged.length);
      merged.push({ ...incRow });
    } else {
      const exRow = merged[idx];
      if (
        !overwriteScalars &&
        exRow.count !== null &&
        incRow.count !== null &&
        exRow.count !== incRow.count
      ) {
        throw new VacancyValidationError(
          'conflicting_category_vacancy',
          `Conflicting vacancy count for category "${incRow.category}": existing ${exRow.count} !== incoming ${incRow.count}.`,
        );
      }
      if (overwriteScalars && incRow.count !== null) {
        exRow.count = incRow.count;
      } else if (exRow.count === null && incRow.count !== null) {
        exRow.count = incRow.count;
      }
      if (!exRow.original_label && incRow.original_label) {
        exRow.original_label = incRow.original_label;
      }
    }
  }

  return merged;
}

export function mergeVacancyBreakdown(
  existing: unknown,
  incoming: unknown,
  overwriteScalars = false,
): VacancyBreakdownRow[] | null {
  const existingIsArray = Array.isArray(existing);
  const exArr = existingIsArray
    ? existing.filter((r): r is VacancyBreakdownRow => isRecord(r))
    : [];
  const incArr = Array.isArray(incoming)
    ? incoming.filter((r): r is VacancyBreakdownRow => isRecord(r))
    : [];

  if (incArr.length === 0) {
    return exArr.length > 0 ? exArr : null;
  }
  // Repair malformed non-array existing vacancy_breakdown when incoming is a valid array
  if (overwriteScalars || !existingIsArray || exArr.length === 0) {
    return incArr;
  }

  const merged = exArr.map((row) => ({ ...row }));
  const indexByKey = new Map<string, number>();
  merged.forEach((row, idx) => indexByKey.set(breakdownRowKey(row), idx));

  for (const incRow of incArr) {
    const key = breakdownRowKey(incRow);
    const idx = indexByKey.get(key);
    if (idx === undefined) {
      indexByKey.set(key, merged.length);
      merged.push({ ...incRow });
    } else {
      const exRow = merged[idx];
      if (exRow.count === null && incRow.count !== null) {
        exRow.count = incRow.count;
      }
    }
  }

  return merged;
}

export function prepareMergedPostVacancies(params: {
  existingVacancies: number | null | undefined;
  existingReviewedDetails: unknown;
  incomingVacancies: number | null | undefined;
  incomingReviewedDetails: Record<string, unknown>;
  mergedReviewedDetails?: Record<string, unknown>;
  allowVacancyOverwrite: boolean;
  allowTotalOverwrite?: boolean;
}): {
  vacancies: number | null;
  reviewedDetails: Record<string, unknown>;
} {
  const {
    existingVacancies,
    existingReviewedDetails,
    incomingVacancies,
    incomingReviewedDetails,
    allowVacancyOverwrite,
  } = params;
  const canOverwriteTotal = params.allowTotalOverwrite ?? allowVacancyOverwrite;

  const existingRd = isRecord(existingReviewedDetails)
    ? existingReviewedDetails
    : {};
  const existingTotal =
    validateVacancyCount(existingVacancies, 'existing.vacancies') ??
    validateVacancyCount(
      existingRd.vacancies,
      'existing.reviewedDetails.vacancies',
    );
  const incomingTotal =
    validateVacancyCount(incomingVacancies, 'vacancies') ??
    validateVacancyCount(
      incomingReviewedDetails.vacancies,
      'reviewedDetails.vacancies',
    );

  if (
    !canOverwriteTotal &&
    existingTotal !== null &&
    incomingTotal !== null &&
    existingTotal !== incomingTotal
  ) {
    throw new VacancyValidationError(
      'conflicting_vacancies_total',
      `Conflicting vacancy totals: existing (${existingTotal}) !== incoming (${incomingTotal}).`,
    );
  }

  const finalTotal =
    canOverwriteTotal && incomingTotal !== null
      ? incomingTotal
      : (existingTotal ?? incomingTotal);

  const mergedCategoryWise = mergeCategoryWiseVacancies(
    existingRd.category_wise_vacancies,
    incomingReviewedDetails.category_wise_vacancies,
    allowVacancyOverwrite,
  );
  const mergedBreakdown = mergeVacancyBreakdown(
    existingRd.vacancy_breakdown,
    incomingReviewedDetails.vacancy_breakdown,
    allowVacancyOverwrite,
  );

  if (mergedCategoryWise && finalTotal !== null) {
    const knownSum = mergedCategoryWise.reduce(
      (sum, row) => sum + (row.count ?? 0),
      0,
    );
    if (knownSum > finalTotal) {
      throw new VacancyValidationError(
        'category_vacancies_exceed_total',
        `Merged sum of category_wise_vacancies (${knownSum}) exceeds official total (${finalTotal}).`,
      );
    }
  }

  const baseMerged = params.mergedReviewedDetails
    ? { ...params.mergedReviewedDetails }
    : { ...existingRd, ...incomingReviewedDetails };

  baseMerged.vacancies = finalTotal;
  if (mergedCategoryWise !== null) {
    baseMerged.category_wise_vacancies = mergedCategoryWise;
  } else if ('category_wise_vacancies' in baseMerged) {
    baseMerged.category_wise_vacancies = null;
  }
  if (mergedBreakdown !== null) {
    baseMerged.vacancy_breakdown = mergedBreakdown;
  } else if ('vacancy_breakdown' in baseMerged) {
    baseMerged.vacancy_breakdown = null;
  }

  return {
    vacancies: finalTotal,
    reviewedDetails: baseMerged,
  };
}
