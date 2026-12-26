import type {
  AffiliateOfferLinkItem,
  AffiliateRecommendationItem,
  PublicPaperSummaryItem,
} from '../papers/papers-data';
import type { ExamUpdateDetail, ResultDetails } from './exam-updates-data';

const FINAL_STAGE_TOKENS = new Set([
  'FINAL_RESULT',
  'SELECT_PANEL',
  'RESERVE_LIST',
  'MERIT_LIST',
]);

export function isFinalSelectionStage(
  stage: string | null | undefined,
): boolean {
  if (!stage) return false;
  const normalized = stage
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return FINAL_STAGE_TOKENS.has(normalized);
}

/**
 * Extracts a verified papers/affiliate examKey only from an explicit
 * recruitment.identityKey (never inferred from free-text titles).
 * Example: "ssc:chsl:2025" or "ssc-chsl-2025" -> "ssc-chsl".
 */
export function resolveVerifiedExamKey(
  update: Pick<ExamUpdateDetail, 'recruitment'>,
): string | null {
  const raw = update.recruitment.identityKey?.trim().toLowerCase();
  if (!raw) return null;
  const parts = raw
    .split(':')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^\d{4}(?:-\d{2,4})?$/.test(part));
  if (parts.length === 0) return null;
  const key = parts
    .join('-')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/-(?:19|20)\d{2}(?:-\d{2,4})?$/, '')
    .replace(
      /-(?:january|february|march|april|may|june|july|august|september|october|november|december)$/,
      '',
    );
  if (/^ibps-crp-rrbs-[ivxlcdm]+-office-assistant$/.test(key)) {
    return 'ibps-rrb-clerk';
  }
  return key.length >= 3 ? key : null;
}

export function normalizeStageToken(
  stage: string | null | undefined,
): string | null {
  if (!stage) return null;
  const cleaned = stage
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\biii\b/g, '3')
    .replace(/\bii\b/g, '2')
    .replace(/\bi\b/g, '1')
    .trim();
  if (!cleaned) return null;
  return cleaned.replace(/\s+/g, '-');
}

export function isPaperStageMatch(
  paper: PublicPaperSummaryItem,
  targetStage: string | null | undefined,
): boolean {
  const target = normalizeStageToken(targetStage);
  if (!target) return true;
  const paperStage = normalizeStageToken(paper.stageOrPaper);
  if (!paperStage) return false;
  return paperStage === target || paperStage.includes(target);
}

export function pickFreePreparationPaper(
  papers: readonly PublicPaperSummaryItem[],
  update: ExamUpdateDetail,
  resultDetails: ResultDetails | null,
): PublicPaperSummaryItem | null {
  if (update.kind !== 'RESULT') return null;
  const targetStage = resultDetails?.nextStage?.trim() || null;
  if (isFinalSelectionStage(update.stage) && !targetStage) return null;
  if (!resolveVerifiedExamKey(update)) return null;

  for (const paper of papers) {
    if (isPaperStageMatch(paper, targetStage)) {
      return paper;
    }
  }
  return null;
}

export function filterResultPaidRecommendation(
  recommendation: AffiliateRecommendationItem | null | undefined,
  update: ExamUpdateDetail,
  resultDetails: ResultDetails | null,
): { offer: AffiliateOfferLinkItem; stageLabel: string } | null {
  if (update.kind !== 'RESULT') return null;
  if (isFinalSelectionStage(update.stage)) return null;
  const stageLabel = resultDetails?.nextStage?.trim() || null;
  if (!stageLabel) return null;
  if (!resolveVerifiedExamKey(update)) return null;
  const primary = recommendation?.primary;
  if (!primary?.url || primary.isSearchFallback) return null;
  return { offer: primary, stageLabel };
}
