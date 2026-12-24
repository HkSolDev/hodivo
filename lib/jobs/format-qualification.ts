export interface QualificationPoint {
  lead?: string;
  body: string;
}

export interface QualificationSummary {
  points: string[];
  chips: string[];
}

interface ChipRule {
  label: string;
  pattern: RegExp;
}

const CHIP_RULES: ChipRule[] = [
  { label: 'Domicile req.', pattern: /\bdomicile\b/i },
  {
    label: 'Fresher OK',
    pattern: /\bfresher[- ]?eligible\b|\bno (?:prior )?experience required\b/i,
  },
  {
    label: 'Experience req.',
    pattern:
      /(?<!\bno\s)(?<!\bno prior\s)\bexperience required\b|\bminimum [1-9]\d*\s*years?\b/i,
  },
  { label: 'Bonus marks', pattern: /\bbonus marks\b|\bage relaxation\b/i },
];

/**
 * Splits inline bulleted or newline-separated qualification strings from the DB
 * into clean individual points without altering stored records.
 * Pass `{ splitSemicolons: true }` on job-detail views where semicolon-separated
 * requirements should render as separate lines.
 */
export function splitQualificationPoints(
  text: string | null | undefined,
  { splitSemicolons = false }: { splitSemicolons?: boolean } = {},
): string[] {
  if (!text) return [];
  const trimmed = text.trim();
  if (!trimmed || /^not specified$/i.test(trimmed)) return [];

  const pattern = splitSemicolons
    ? /\s*•\s*|\s*;\s*|\r?\n+|(?:^|\s+)[-–*]\s+|(?<=\.)\s+(?=[A-Z][^.!?\n]{1,60}:)/
    : /\s*•\s*|\r?\n+|(?:^|\s+)[-–*]\s+/;

  return trimmed
    .split(pattern)
    .map((part) => part.replace(/^[•\-–*\s]+/, '').trim())
    .filter(Boolean);
}

/**
 * Extracts up to 3 high-signal scannable chips (e.g. Domicile, Fresher OK)
 * and clean bullet points from a qualification string.
 */
export function summarizeQualification(
  text: string | null | undefined,
): QualificationSummary {
  const points = splitQualificationPoints(text);
  const joined = points.join(' ');
  const chips: string[] = [];

  for (const rule of CHIP_RULES) {
    if (rule.pattern.test(joined) && !chips.includes(rule.label)) {
      chips.push(rule.label);
      if (chips.length === 3) break;
    }
  }

  return { points, chips };
}

/**
 * Strips verbose parenthetical boilerplate on list cards while keeping the core requirement.
 */
export function shortenQualificationPoint(point: string): string {
  return point
    .replace(/\s*\([^)]{24,}\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+\./g, '.')
    .trim();
}

/**
 * Joins a standalone "plus" connector line onto the following requirement
 * so list views do not render an orphaned connector bullet.
 */
export function mergeQualificationConnectors(rawPoints: string[]): string[] {
  const points: string[] = [];
  for (const point of rawPoints) {
    if (
      points.length &&
      /^plus$/i.test(points[points.length - 1]) &&
      !/^(?:plus|or)$/i.test(point)
    ) {
      points[points.length - 1] += ` ${point}`;
    } else {
      points.push(point);
    }
  }
  return points;
}

/**
 * Splits a bullet point into a scannable lead-in and body when a colon or
 * natural delimiter is present, aiding fast eye-tracking.
 */
export function splitLeadAndBody(point: string): QualificationPoint {
  const colonIdx = point.indexOf(':');
  if (colonIdx > 2 && colonIdx <= 48) {
    return {
      lead: point.slice(0, colonIdx + 1).trim(),
      body: point.slice(colonIdx + 1).trim(),
    };
  }
  return { body: point };
}

/**
 * Legacy combined notices identify each role with a parenthetical post count.
 * Require at least two such rows before treating the text as a combined listing.
 */
export function splitRoleQualifications(text: string | null | undefined) {
  if (!text) return [];
  const rows = [
    ...text.matchAll(
      /(?:^|[.!;]\s+|\n+)([^:\n.!;]+?\(\d+\s+posts?\b[^)\n]*\)[^:\n.!;]*):\s*/gi,
    ),
  ];
  if (rows.length < 2 || rows[0].index !== 0) return [];

  return rows
    .map((row, index) => ({
      lead: row[1].replace(/\s*\(\d+\s+posts?\b[^)]*\)/gi, '').trim(),
      body: text
        .slice(row.index + row[0].length, rows[index + 1]?.index ?? text.length)
        .trim(),
    }))
    .filter(({ lead, body }) => lead && body);
}
