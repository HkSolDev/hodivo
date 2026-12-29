// Admin job edit: the shape of the reviewedDetails values the job page reads.
// Must match ReviewedDetails in components/jobs/job-detail-content.tsx.
// Spec: docs/ADMIN_JOB_EDIT_API.md
import { isRecord } from './researched-jobs-validation.js';

const isText = (value: unknown) => typeof value === 'string';
const isNumber = (value: unknown) => typeof value === 'number';

const LEAVES = {
  text: isText,
  'a number': isNumber,
  'a whole number, 0 or more': (value: unknown) =>
    Number.isSafeInteger(value) && (value as number) >= 0,
  'text or a number': (value: unknown) => isText(value) || isNumber(value),
  'true or false': (value: unknown) => typeof value === 'boolean',
  'an object of text or numbers': (value: unknown) =>
    isRecord(value) &&
    Object.values(value).every(
      (entry) => entry === null || isText(entry) || isNumber(entry),
    ),
};

// A leaf, a list of one shape, or an object whose fields may each be null.
type Shape = keyof typeof LEAVES | [Shape] | { [field: string]: Shape };

const TEXT_LIST: Shape = ['text'];
const VACANCY: Record<string, Shape> = {
  category: 'text',
  count: 'a whole number, 0 or more',
};

const DETAIL_SHAPES: Record<string, Shape> = {
  locations: TEXT_LIST,
  exam_dates: TEXT_LIST,
  selection_process: TEXT_LIST,
  application_steps: TEXT_LIST,
  documents_required: TEXT_LIST,
  language_requirements: TEXT_LIST,
  other_requirements: TEXT_LIST,
  pay: {
    minimum_amount: 'a number',
    maximum_amount: 'a number',
    currency: 'text',
    period: 'text',
    conditions: 'text',
  },
  category_wise_vacancies: [VACANCY],
  vacancy_breakdown: [
    { ...VACANCY, region_or_organisation: 'text', reservation_type: 'text' },
  ],
  experience_rules: [{ minimum_years: 'a number', conditions: 'text' }],
  fee_rules: [
    {
      categories: TEXT_LIST,
      amount: 'a number',
      currency: 'text',
      conditions: 'text',
    },
  ],
  official_syllabus: [
    {
      stage: 'text',
      subject: 'text',
      marks: 'text or a number',
      topics: TEXT_LIST,
    },
  ],
  youtube_resources: [
    { title: 'text', url: 'text', channel: 'text', topics: TEXT_LIST },
  ],
  historical_cutoffs: [
    {
      examYear: 'a number',
      post: 'text',
      stage: 'text',
      isOfficial: 'true or false',
      cutoffs: 'an object of text or numbers',
      sourceUrl: 'text',
      notes: 'text',
    },
  ],
};

function shapeError(value: unknown, shape: Shape, path: string): string | null {
  if (typeof shape === 'string')
    return LEAVES[shape](value) ? null : `${path} must be ${shape}.`;
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return `${path} must be a list.`;
    for (const [index, item] of value.entries()) {
      const error = shapeError(item, shape[0], `${path}[${index}]`);
      if (error) return error;
    }
    return null;
  }
  if (!isRecord(value)) return `${path} must be an object.`;
  // Fields the page does not read are kept as sent.
  for (const [field, fieldShape] of Object.entries(shape)) {
    if ((value[field] ?? null) === null) continue;
    const error = shapeError(value[field], fieldShape, `${path}.${field}`);
    if (error) return error;
  }
  return null;
}

/** The first value the job page could not show, or null when all are fine. */
export function detailError(key: string, value: unknown): string | null {
  return value === null || !Object.hasOwn(DETAIL_SHAPES, key)
    ? null
    : shapeError(value, DETAIL_SHAPES[key], `reviewedDetails.${key}`);
}
