import type { PracticeSetKind } from './mock-tests.js';
const ACRONYMS = new Set([
  'ssc',
  'rrb',
  'upsc',
  'epfo',
  'gate',
  'ibps',
  'sbi',
  'cbt',
  'cgl',
  'chsl',
  'mts',
  'gd',
  'ntpc',
  'ee',
  'ece',
  'me',
  'ce',
  'cs',
  'po',
  'eo',
  'ao',
  'apfc',
  'capf',
  'capfs',
  'nia',
  'ssf',
  'rbi',
  'nda',
  'cds',
  'afcat',
  'ctet',
  'tet',
  'psc',
  'jkssb',
  'hpsc',
  'mppsc',
  'uppsc',
  'bpsc',
  'pgimer',
  'aiims',
  'drdo',
  'isro',
  'jee',
  'neet',
  'clat',
  'cuet',
  'cat',
]);

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const SHORT_EXAM_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^RRB\s+NTPC\s+Graduate$/i, 'RRB NTPC'],
  [/^GATE\s+Electrical\s*\(\s*EE\s*\)$/i, 'GATE EE'],
  [/^GATE\s+Electrical\s+Engineering$/i, 'GATE EE'],
  [/^SSC\s+GD\s+Constable$/i, 'SSC GD'],
];

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PURE_CLOCK_RANGE_RE =
  /^\d{1,2}:\d{2}(?:\s*(?:AM|PM))?\s*[–—-]\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM))?$/i;
const INLINE_CLOCK_RANGE_RE =
  /,?\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM))?\s*[–—-]\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM))?/gi;
const QUESTION_COUNT_PAREN_RE =
  /\s*\(\d+\s+(?:derived\s+)?(?:questions?|MCQs?)\)/gi;
const PRACTICE_SET_NOISE_RE = /\s*[·|—-]\s*\d+-question\s+practice\s+set\s*$/gi;
const PRACTICE_SET_NUMBER_RE = /\bpractice\s+set\s+(\d+)\b/i;
const SHIFT_IN_TEXT_RE =
  /\b(Shift\s+\d+|Forenoon|Afternoon|Morning|Evening|Series\s+[A-Z])\b/i;
const HUMAN_DATE_IN_TEXT_RE =
  /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2}\b/gi;
const YEAR_RE = /\b20\d{2}\b/;

export interface MockTestDisplayBaseInput {
  readonly title: string;
  readonly examName: string;
  readonly examCycleYear: number;
  readonly stageLabel: string | null | undefined;
  readonly paperTypeLabel: string | null | undefined;
  readonly sittingDate?: string | null;
  readonly shift?: string | null;
}

export interface MockTestSetDisplayInput extends MockTestDisplayBaseInput {
  readonly kind?: PracticeSetKind;
}

export interface MockTestSeoTitleInput extends MockTestSetDisplayInput {
  readonly seoTitle?: string | null;
  readonly questionCount: number;
}

export interface MockTestMetaDescriptionInput extends MockTestSetDisplayInput {
  readonly questionCount: number;
  readonly isTimed?: boolean;
  readonly overallDurationSeconds?: number | null;
  readonly markingLabel?: string | null;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function dedupeConsecutiveWords(value: string): string {
  const tokens = normalizeWhitespace(value).split(' ').filter(Boolean);
  const out: string[] = [];
  for (const token of tokens) {
    const prev = out[out.length - 1];
    if (prev && prev.toLowerCase() === token.toLowerCase()) {
      continue;
    }
    out.push(token);
  }
  return out.join(' ');
}

function removeDuplicateQuestionPaper(value: string): string {
  let seen = false;
  return normalizeWhitespace(
    value.replace(/\bquestion\s+paper\b/gi, (match) => {
      if (seen) return '';
      seen = true;
      return match;
    }),
  );
}

function stripTrailingSeparators(value: string): string {
  return value
    .replace(/^[·|—,\s-]+/, '')
    .replace(/[·|—,\s-]+$/, '')
    .trim();
}

function extractPracticeSetNumber(value: string): string | null {
  const match = value.match(PRACTICE_SET_NUMBER_RE);
  return match ? match[1] : null;
}

function extractShiftFromText(value: string): string | null {
  const match = value.match(SHIFT_IN_TEXT_RE);
  return match ? normalizeWhitespace(match[1]) : null;
}

function isStageRedundantWithExam(
  examName: string,
  shortExamName: string,
  stagePaper: string,
): boolean {
  if (!stagePaper) return true;
  const haystacks = [examName.toLowerCase(), shortExamName.toLowerCase()];
  const normalizedStage = stagePaper.toLowerCase().replace(/[()]/g, ' ').trim();
  if (!normalizedStage) return true;
  if (haystacks.some((h) => h.includes(normalizedStage))) return true;
  // Handle GATE-style pairs like "GATE Electrical (EE)" + "GATE EE Electrical Engineering"
  const stageWords = normalizedStage
    .split(/[\s·/-]+/)
    .filter((w) => w.length > 0);
  const examWords = new Set(
    `${examName} ${shortExamName}`
      .toLowerCase()
      .replace(/[()]/g, ' ')
      .split(/[\s·/-]+/)
      .filter((w) => w.length > 0),
  );
  if (
    stageWords.length > 0 &&
    stageWords.every((w) => examWords.has(w) || w === 'engineering')
  ) {
    return true;
  }
  return false;
}

function removePrefixCaseInsensitive(text: string, candidate: string): string {
  const trimmed = candidate.trim();
  if (!trimmed) return text;
  const pattern = new RegExp(
    `^${escapeRegExp(trimmed)}(?:\\s+|[·—,-]+|$)`,
    'i',
  );
  return stripTrailingSeparators(text.replace(pattern, ''));
}

export function formatDurationMinutes(
  seconds: number | null | undefined,
): string | null {
  if (!seconds || seconds <= 0) return null;
  return `${Math.round(seconds / 60)} min`;
}

export function formatAcronymAwareLabel(
  slug: string | null | undefined,
): string {
  if (!slug) return 'General';
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) {
        return lower.toUpperCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function formatStagePaperLabel(
  stageLabel: string | null | undefined,
  paperTypeLabel: string | null | undefined,
  separator = ' · ',
): string {
  const stage = stageLabel?.trim() ?? '';
  const paper = paperTypeLabel?.trim() ?? '';
  if (!stage && !paper) return '';
  if (!stage) return paper;
  if (!paper) return stage;
  if (stage.toLowerCase() === paper.toLowerCase()) return stage;
  return `${stage}${separator}${paper}`;
}

export function formatHumanDate(
  isoDate: string | null | undefined,
): string | null {
  const trimmed = isoDate?.trim() ?? '';
  if (!trimmed) return null;
  const match = trimmed.match(ISO_DATE_RE);
  if (!match) return trimmed;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return trimmed;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return trimmed;
  }

  return `${day} ${SHORT_MONTHS[month - 1]} ${year}`;
}

export function normalizeShiftLabel(
  shift: string | null | undefined,
): string | null {
  const trimmed = shift?.trim() ?? '';
  if (!trimmed) return null;
  if (PURE_CLOCK_RANGE_RE.test(trimmed)) return null;
  return normalizeWhitespace(trimmed);
}

export function stripMockTestNoise(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(QUESTION_COUNT_PAREN_RE, '')
    .replace(PRACTICE_SET_NOISE_RE, '')
    .replace(INLINE_CLOCK_RANGE_RE, '')
    .replace(/\s*·\s*(?:·\s*)+/g, ' · ')
    .replace(/\s*,\s*(?=[·—-]|$)/g, '')
    .replace(/\s+/g, ' ');
  return stripTrailingSeparators(cleaned);
}

export function formatShortExamName(examName: string): string {
  const trimmed = normalizeWhitespace(examName);
  for (const [pattern, replacement] of SHORT_EXAM_NAMES) {
    if (pattern.test(trimmed)) return replacement;
  }
  return trimmed;
}

export function formatMockTestCardTitle(
  paper: MockTestDisplayBaseInput,
): string {
  const examName = normalizeWhitespace(paper.examName);
  const shortExam = formatShortExamName(examName);
  const cleanedTitle = stripMockTestNoise(paper.title);
  const humanDate = formatHumanDate(paper.sittingDate);
  const shiftLabel =
    normalizeShiftLabel(paper.shift) ?? extractShiftFromText(cleanedTitle);
  const practiceSet = extractPracticeSetNumber(cleanedTitle);
  const stagePaper = formatStagePaperLabel(
    paper.stageLabel,
    paper.paperTypeLabel,
    ' ',
  );
  const year = paper.examCycleYear;

  if (practiceSet) {
    return `Practice Set ${practiceSet} (${year})`;
  }

  if (humanDate && shiftLabel) {
    return `${humanDate} · ${shiftLabel} (${year})`;
  }

  if (humanDate) {
    const redundantStage = isStageRedundantWithExam(
      examName,
      shortExam,
      stagePaper,
    );
    if (!redundantStage && stagePaper) {
      return `${humanDate} · ${stagePaper} (${year})`;
    }
    if (humanDate.includes(String(year))) {
      return `${humanDate} · Question Paper`;
    }
    return `${humanDate} (${year})`;
  }

  // Fallback when there is no sitting date or Practice Set number.
  let remainder = removePrefixCaseInsensitive(cleanedTitle, examName);
  remainder = removePrefixCaseInsensitive(remainder, shortExam);
  // With no stored date, a date in the title is the only one there is, and the
  // fallback cycle year may be wrong, so the title is shown as written.
  if (remainder.match(HUMAN_DATE_IN_TEXT_RE)) return remainder;
  remainder = remainder
    // A year after "/" belongs to a notice number such as CEN 06/2025.
    .replace(new RegExp(`(?<!/)\\b${escapeRegExp(String(year))}\\b`, 'g'), '')
    .replace(/\s*·\s*(?:·\s*)+/g, ' · ');
  remainder = stripTrailingSeparators(normalizeWhitespace(remainder));

  if (
    !remainder ||
    remainder.toLowerCase() === 'engineering' ||
    isStageRedundantWithExam(examName, shortExam, remainder)
  ) {
    return `${year} Question Paper`;
  }

  if (
    shiftLabel &&
    !remainder.toLowerCase().includes(shiftLabel.toLowerCase())
  ) {
    return `${year} · ${shiftLabel}`;
  }

  // Any year left in the title wins over the fallback cycle year.
  return YEAR_RE.test(remainder)
    ? dedupeConsecutiveWords(remainder)
    : `${dedupeConsecutiveWords(remainder)} (${year})`;
}

export function formatMockTestSetH1(set: MockTestSetDisplayInput): string {
  const cleanedTitle = stripMockTestNoise(set.title);
  if (set.kind && set.kind !== 'source-paper') {
    return cleanedTitle;
  }

  const examName = normalizeWhitespace(set.examName);
  const shortExam = formatShortExamName(examName);
  const year = set.examCycleYear;
  const rawStagePaper = formatStagePaperLabel(
    set.stageLabel,
    set.paperTypeLabel,
    ' ',
  );
  const stagePart = isStageRedundantWithExam(examName, shortExam, rawStagePaper)
    ? ''
    : rawStagePaper;
  const humanDate = formatHumanDate(set.sittingDate);
  const shiftLabel =
    normalizeShiftLabel(set.shift) ?? extractShiftFromText(cleanedTitle);
  const practiceSet = extractPracticeSetNumber(cleanedTitle);

  const prefix = normalizeWhitespace(
    [examName, String(year), stagePart].filter(Boolean).join(' '),
  );

  if (practiceSet) {
    return `${prefix} — Practice Set ${practiceSet}`;
  }

  if (humanDate && shiftLabel) {
    return `${prefix} — ${humanDate} (${shiftLabel})`;
  }

  if (humanDate) {
    return `${prefix} — ${humanDate}`;
  }

  if (shiftLabel) {
    return `${prefix} (${shiftLabel})`;
  }

  if (!stagePart) {
    return `${prefix} Question Paper`;
  }

  return prefix;
}

function finalizeSeoTitle(candidate: string): string {
  return removeDuplicateQuestionPaper(dedupeConsecutiveWords(candidate));
}

function fitPrefixWithSuffix(prefix: string, suffix: string): string {
  const suffixText = normalizeWhitespace(suffix);
  const cleanPrefix = normalizeWhitespace(prefix);
  const full = finalizeSeoTitle(
    suffixText ? `${cleanPrefix} ${suffixText}` : cleanPrefix,
  );
  if (full.length <= 60) return full;

  if (!suffixText) {
    const clipped = full
      .slice(0, 60)
      .replace(/\s+\S*$/, '')
      .trimEnd();
    return clipped || full.slice(0, 60).trimEnd();
  }

  const budget = Math.max(8, 60 - suffixText.length - 1);
  const trimmedPrefix =
    cleanPrefix
      .slice(0, budget)
      .replace(/\s+\S*$/, '')
      .trimEnd() || cleanPrefix.slice(0, budget).trimEnd();
  return finalizeSeoTitle(`${trimmedPrefix} ${suffixText}`);
}

export function formatMockTestSeoTitle(set: MockTestSeoTitleInput): string {
  const stored = set.seoTitle?.trim();
  if (stored) return stored;

  const shortExam = formatShortExamName(set.examName);
  const cleanedTitle = stripMockTestNoise(set.title);

  if (set.kind && set.kind !== 'source-paper') {
    const withoutExam = removePrefixCaseInsensitive(
      removePrefixCaseInsensitive(cleanedTitle, set.examName),
      shortExam,
    );
    const base = normalizeWhitespace(
      `${shortExam} ${withoutExam}`.replace(/\s*·\s*/g, ' '),
    );
    const qSuffix = `(${set.questionCount} Qs)`;
    const candidates = [
      `${base} Free Mock Test ${qSuffix}`,
      `${base} Mock Test ${qSuffix}`,
      `${base} Free Mock Test`,
      `${base} Mock Test`,
    ];
    for (const candidate of candidates) {
      const normalized = finalizeSeoTitle(candidate);
      if (normalized.length <= 60) return normalized;
    }
    return fitPrefixWithSuffix(base, 'Mock Test');
  }

  const year = String(set.examCycleYear);
  const rawStagePaper = formatStagePaperLabel(
    set.stageLabel,
    set.paperTypeLabel,
    ' ',
  );
  const stagePart = isStageRedundantWithExam(
    set.examName,
    shortExam,
    rawStagePaper,
  )
    ? ''
    : rawStagePaper;
  const humanDate = formatHumanDate(set.sittingDate);
  const shiftLabel =
    normalizeShiftLabel(set.shift) ?? extractShiftFromText(cleanedTitle);
  const practiceSet = extractPracticeSetNumber(cleanedTitle);
  const qSuffix = `(${set.questionCount} Qs)`;

  const disambiguatorLong = practiceSet
    ? `Practice Set ${practiceSet}`
    : humanDate && shiftLabel
      ? `${humanDate} ${shiftLabel}`
      : (humanDate ?? shiftLabel ?? '');

  const disambiguatorCompact = practiceSet
    ? `Set ${practiceSet}`
    : disambiguatorLong;

  const coreVariants: string[] = [];
  const pushCore = (parts: readonly string[]) => {
    const built = finalizeSeoTitle(parts.filter(Boolean).join(' '));
    if (built && !coreVariants.includes(built)) coreVariants.push(built);
  };

  pushCore([shortExam, year, stagePart, disambiguatorLong]);
  if (stagePart) {
    pushCore([shortExam, year, disambiguatorLong]);
  }
  if (humanDate && YEAR_RE.test(humanDate)) {
    pushCore([shortExam, stagePart, disambiguatorLong]);
    pushCore([shortExam, disambiguatorLong]);
  }
  if (practiceSet) {
    pushCore([shortExam, year, stagePart, disambiguatorCompact]);
    pushCore([shortExam, year, disambiguatorCompact]);
    pushCore([shortExam, disambiguatorCompact]);
  }

  for (const core of coreVariants) {
    const variants = [
      `${core} Free Mock Test ${qSuffix}`,
      `${core} Mock Test ${qSuffix}`,
      `${core} Free Mock Test`,
      `${core} Mock Test`,
    ];
    for (const candidate of variants) {
      const normalized = finalizeSeoTitle(candidate);
      if (normalized.length <= 60) return normalized;
    }
  }

  // Last resort: preserve the full date/shift/set disambiguator and shorten only exam prefix.
  if (disambiguatorCompact) {
    const suffix = `${disambiguatorCompact} Mock Test`;
    const candidate = fitPrefixWithSuffix(shortExam, suffix);
    if (candidate.length <= 60) return candidate;
    return fitPrefixWithSuffix(shortExam, disambiguatorCompact);
  }

  return fitPrefixWithSuffix(`${shortExam} ${year}`, 'Mock Test');
}

export function formatMockTestMetaDescription(
  set: MockTestMetaDescriptionInput,
): string {
  const h1 = formatMockTestSetH1(set);
  const qWord = set.questionCount === 1 ? 'question' : 'questions';
  const durationText = formatDurationMinutes(set.overallDurationSeconds);
  const modeText = set.isTimed
    ? `Timed online mock test${durationText ? ` (${durationText})` : ''}${set.markingLabel ? ` · ${set.markingLabel}` : ''}`
    : 'Free untimed practice set';
  return `Attempt the ${h1} online on Hodivo. ${modeText} with ${set.questionCount} ${qWord} and instant answer review.`;
}

export function validateSeoTitle(
  raw: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'seoTitle must be a string or null.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (trimmed.length > 60) {
    return {
      ok: false,
      error: `seoTitle must be 60 characters or fewer (got ${trimmed.length}).`,
    };
  }
  if (/\(\d+\s+(?:derived\s+)?questions?\)/i.test(trimmed)) {
    return {
      ok: false,
      error:
        'seoTitle must not include a question count suffix like "(98 questions)".',
    };
  }
  if (/\bderived\b/i.test(trimmed)) {
    return {
      ok: false,
      error: 'seoTitle must not include the word "derived".',
    };
  }

  const words = trimmed
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-z0-9-]+|[^a-z0-9-]+$/g, ''))
    .filter(Boolean);

  for (let i = 1; i < words.length; i += 1) {
    if (words[i] === words[i - 1]) {
      return {
        ok: false,
        error: `seoTitle must not repeat consecutive word "${words[i]}".`,
      };
    }
  }

  const seenBigrams = new Set<string>();
  for (let i = 0; i < words.length - 1; i += 1) {
    const bigram = `${words[i]} ${words[i + 1]}`;
    if (seenBigrams.has(bigram)) {
      return {
        ok: false,
        error: `seoTitle must not duplicate phrase "${bigram}".`,
      };
    }
    seenBigrams.add(bigram);
  }

  return { ok: true, value: trimmed };
}

export function formatMarks(scaled: number, scale: number): string {
  if (scale === 3 && scaled % 3 !== 0) {
    const absolute = Math.abs(scaled);
    const whole = Math.floor(absolute / 3);
    return `${scaled < 0 ? '−' : ''}${whole || ''}${absolute % 3 === 1 ? '⅓' : '⅔'}`;
  }
  const value = scaled / scale;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Full papers first, newest first. A set under half the size of the exam's
 * largest one is a short set: it must not be offered as a full paper.
 */
export function splitSourcePapers<
  T extends {
    questionCount: number;
    examCycleYear: number;
    sittingDate: string | null;
  },
>(papers: readonly T[]): { full: T[]; short: T[] } {
  const largest = Math.max(0, ...papers.map((p) => p.questionCount));
  const date = (p: T) => p.sittingDate ?? String(p.examCycleYear);
  const newest = [...papers].sort((a, b) => date(b).localeCompare(date(a)));
  return {
    full: newest.filter((p) => p.questionCount * 2 >= largest),
    short: newest.filter((p) => p.questionCount * 2 < largest),
  };
}
