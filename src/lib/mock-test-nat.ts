export type AnswerMatchMode = 'exact' | 'any';
export type MockQuestionType = 'single-choice' | 'multi-select' | 'nat';

export const NAT_TOLERANCE = 1e-9;
export const NAT_MAX_LENGTH = 32;
export const NAT_DECIMAL_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

export function isNatQuestion(q: { questionType?: string | null }): boolean {
  return q.questionType === 'nat';
}

export function isOrMatchQuestion(q: {
  questionType?: string | null;
  answerMatchMode?: string | null;
  correctOptionIds?: readonly string[] | null;
}): boolean {
  if (q.questionType === 'nat') return false;
  return q.answerMatchMode === 'any' && Boolean(q.correctOptionIds?.length);
}

export function isMultiSelectQuestion(q: {
  questionType?: string | null;
  answerMatchMode?: string | null;
  correctOptionIds?: readonly string[] | null;
}): boolean {
  if (q.questionType === 'nat') return false;
  return Boolean(q.correctOptionIds?.length) && q.answerMatchMode !== 'any';
}

export function resolveQuestionType(q: {
  questionType?: string | null;
  answerMatchMode?: string | null;
  correctOptionIds?: readonly string[] | null;
}): MockQuestionType {
  if (q.questionType === 'nat') return 'nat';
  if (isMultiSelectQuestion(q)) return 'multi-select';
  if (q.questionType === 'multi-select') return 'multi-select';
  return 'single-choice';
}

export function normalizeNatInput(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function parseNatAnswer(value: string): number | null {
  const trimmed = normalizeNatInput(value);
  if (trimmed === null) return null;
  if (trimmed.length > NAT_MAX_LENGTH) return null;
  if (!NAT_DECIMAL_PATTERN.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isNatAnswerInRange(
  parsed: number,
  natMin: number,
  natMax: number,
): boolean {
  if (
    !Number.isFinite(parsed) ||
    !Number.isFinite(natMin) ||
    !Number.isFinite(natMax) ||
    natMin > natMax
  ) {
    return false;
  }
  return parsed >= natMin - NAT_TOLERANCE && parsed <= natMax + NAT_TOLERANCE;
}
