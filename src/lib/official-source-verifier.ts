import {
  canonicalizeOfficialUrl,
  matchNotice,
  normalizeAdvtNumber,
  normalizeAuthorityKey,
  resolveMonotonicDeadline,
  type ExistingNoticeSource,
  type NoticeIdentityInput,
} from './notice-identity-matcher.js';
import {
  matchPostWithinNotice,
  normalizePostCode,
  normalizeQualifierPreservingTitle,
  type ExistingNoticePost,
  type NoticePostIdentityInput,
} from './post-identity-matcher.js';

export type VerifiableField =
  | 'advertisementNumber'
  | 'postCode'
  | 'applicationLastDate'
  | 'fullPostDesignation';

export interface OfficialDocumentSection {
  pageOrSection: string;
  text: string;
}

export interface TrustedSourceProvenance {
  verifiedIssuer: string;
  authorityBasis: 'direct_official_host' | 'linked_from_official_page';
  linkingOfficialPageUrl?: string | null;
}

export interface OfficialDocumentFixture {
  sourceUrl: string;
  provenance?: TrustedSourceProvenance | null;
  sections?: readonly OfficialDocumentSection[];
  text?: string;
}

export interface AiVerificationProposal {
  issuingAuthority?: string | null;
  advertisementNumber?: string | null;
  fullPostDesignation?: string | null;
  postCode?: string | null;
  applicationLastDate?: string | null;
  documentDate?: string | null;
  isOfficialCorrection?: boolean;
  isExtension?: boolean;
  appliesToAllPostsInNotice?: boolean;
  sourceUrl: string;
  pageOrSection: string;
  excerpt: string;
  inconclusiveReason?: string | null;
}

export interface VerificationEvidence {
  sourceUrl: string;
  pageOrSection: string;
  excerpt: string;
}

export interface OfficialVerificationInput {
  knownNotice: NoticeIdentityInput & {
    existingLastDate?: string | null;
    existingWasExtended?: boolean;
    existingDocumentDate?: string | null;
  };
  knownPost: NoticePostIdentityInput & { id?: string | null };
  missingOrDisputedFields: readonly VerifiableField[];
  existingSources: readonly ExistingNoticeSource[];
  existingPostsInNotice: readonly ExistingNoticePost[];
  fixtureDocument: OfficialDocumentFixture;
  aiProposal: AiVerificationProposal;
}

export interface ProposedListingUpdates {
  advertisementNumber?: string;
  postCode?: string;
  applicationLastDate?: string;
  currentDocumentDate?: string | null;
}

export type OfficialVerificationResult =
  | {
      outcome: 'update';
      sourceId: string;
      postId: string;
      postKey: string;
      proposedUpdates: ProposedListingUpdates;
      evidence: VerificationEvidence;
    }
  | {
      outcome: 'distinct';
      noticeKey: string;
      postKey: string;
      evidence: VerificationEvidence;
    }
  | {
      outcome: 'unresolved';
      reason: string;
      candidateIds: string[];
      evidence: VerificationEvidence | null;
    };

const BLOCKED_AGGREGATOR_HOSTS = [
  'sarkariresult',
  'sarkariexam',
  'freejobalert',
  'rojgarresult',
  'jagranjosh',
  'adda247',
  'testbook',
];

const CORRECTION_WORDING_RE =
  /\b(corrigendum|amendment|revised|modified|correction|addendum)\b/i;

const NOTICE_WIDE_WORDING_RE = /\b(all posts|all vacancies|notice-wide)\b/i;

const CLOSING_LABEL_RE =
  /\b(closing date|closure of registration(?:\s+of\s+application)?|last date(?:\s+(?:to|for)\s+(?:apply|registration|submission))?|apply by|submission deadline|revised to|extended to)\b/i;

const NON_CLOSING_DEADLINE_RE =
  /\b(printing|editing|fee\s*payment|exam\s*date|admit\s*card)\b/i;

function isTwoColumnClosingRow(line: string, isoDate: string): boolean {
  const cells = line
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  if (cells.length !== 2) return false;
  return (
    CLOSING_LABEL_RE.test(cells[0]) &&
    !NON_CLOSING_DEADLINE_RE.test(cells[0]) &&
    containsIsoDateInText(cells[1], isoDate)
  );
}

function excerptAssociatesClosingDate(text: string, isoDate: string): boolean {
  const lines = text
    .split(/[;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (isTwoColumnClosingRow(line, isoDate)) return true;
    const segments = line
      .split(/(?:(?<=\d)\.\s+|\(|\)|\|)/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const segment of segments) {
      if (!containsIsoDateInText(segment, isoDate)) continue;
      if (
        CLOSING_LABEL_RE.test(segment) &&
        !NON_CLOSING_DEADLINE_RE.test(segment)
      ) {
        return true;
      }
    }
  }
  return false;
}

function normalizeWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isNonAggregatorUrl(url: string): boolean {
  const canonical = canonicalizeOfficialUrl(url);
  if (!canonical) return false;
  const host = new URL(canonical).hostname.toLowerCase();
  return !BLOCKED_AGGREGATOR_HOSTS.some((blocked) => host.includes(blocked));
}

function hasValidTrustedProvenance(
  fixture: OfficialDocumentFixture,
  expectedIssuer: string | null | undefined,
): boolean {
  const prov = fixture.provenance;
  if (!prov) return false;
  const verifiedIssuer = normalizeAuthorityKey(prov.verifiedIssuer);
  if (!verifiedIssuer) return false;
  if (expectedIssuer) {
    const expectedKey = normalizeAuthorityKey(expectedIssuer);
    if (expectedKey && expectedKey !== verifiedIssuer) return false;
  }
  if (prov.authorityBasis === 'linked_from_official_page') {
    const linker = canonicalizeOfficialUrl(prov.linkingOfficialPageUrl);
    return linker !== null && isNonAggregatorUrl(linker);
  }
  return prov.authorityBasis === 'direct_official_host';
}

function containsExactNormalizedToken(text: string, token: string): boolean {
  const normalizedText = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  const pattern = new RegExp(`(^|-)${escapeRegExp(token)}(-|$)`);
  return pattern.test(normalizedText);
}

function containsIsoDateInText(text: string, isoDate: string): boolean {
  const day = isoDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  if (text.includes(day)) return true;
  const [yyyy, mm, dd] = day.split('-');
  const dmyDash = `${dd}-${mm}-${yyyy}`;
  const dmySlash = `${dd}/${mm}/${yyyy}`;
  return text.includes(dmyDash) || text.includes(dmySlash);
}

function resolveCitedSectionText(
  fixture: OfficialDocumentFixture,
  citedLocation: string,
): string | null {
  if (fixture.sections && fixture.sections.length > 0) {
    const target = normalizeWhitespace(citedLocation);
    const matched = fixture.sections.find(
      (section) => normalizeWhitespace(section.pageOrSection) === target,
    );
    return matched ? matched.text : null;
  }
  return typeof fixture.text === 'string' ? fixture.text : null;
}

export function verifyAndResolveWithOfficialEvidence(
  input: OfficialVerificationInput,
): OfficialVerificationResult {
  const {
    knownNotice,
    knownPost,
    missingOrDisputedFields,
    existingSources,
    existingPostsInNotice,
    fixtureDocument,
    aiProposal,
  } = input;

  if (aiProposal.inconclusiveReason?.trim()) {
    return {
      outcome: 'unresolved',
      reason: 'ai_inconclusive',
      candidateIds: [],
      evidence: null,
    };
  }

  const pageOrSection = aiProposal.pageOrSection.trim();
  const excerpt = aiProposal.excerpt.trim();
  if (!pageOrSection || !excerpt) {
    return {
      outcome: 'unresolved',
      reason: 'missing_provenance',
      candidateIds: [],
      evidence: null,
    };
  }

  const proposalUrl = canonicalizeOfficialUrl(aiProposal.sourceUrl);
  const fixtureUrl = canonicalizeOfficialUrl(fixtureDocument.sourceUrl);
  if (
    !proposalUrl ||
    !fixtureUrl ||
    proposalUrl !== fixtureUrl ||
    !isNonAggregatorUrl(proposalUrl) ||
    !hasValidTrustedProvenance(
      fixtureDocument,
      knownNotice.issuer ?? aiProposal.issuingAuthority,
    )
  ) {
    return {
      outcome: 'unresolved',
      reason: 'unverified_source_provenance',
      candidateIds: knownPost.id ? [knownPost.id] : [],
      evidence: null,
    };
  }

  const evidence: VerificationEvidence = {
    sourceUrl: aiProposal.sourceUrl.trim(),
    pageOrSection,
    excerpt,
  };

  const citedText = resolveCitedSectionText(fixtureDocument, pageOrSection);
  if (
    !citedText ||
    !normalizeWhitespace(citedText).includes(normalizeWhitespace(excerpt))
  ) {
    return {
      outcome: 'unresolved',
      reason: 'excerpt_not_in_cited_location',
      candidateIds: knownPost.id ? [knownPost.id] : [],
      evidence,
    };
  }

  // Bind self-fill attempts to the requested existing post designation.
  const requestedTitle = normalizeQualifierPreservingTitle(knownPost.postName);
  const proposedTitle = aiProposal.fullPostDesignation
    ? normalizeQualifierPreservingTitle(aiProposal.fullPostDesignation)
    : requestedTitle;
  if (knownPost.id && proposedTitle !== requestedTitle) {
    return {
      outcome: 'unresolved',
      reason: 'target_listing_mismatch',
      candidateIds: [knownPost.id],
      evidence,
    };
  }
  const targetTitle = knownPost.id ? requestedTitle : proposedTitle;

  const expectedAdv = normalizeAdvtNumber(
    aiProposal.advertisementNumber ?? knownNotice.advertisementNumber,
  );
  if (expectedAdv && !containsExactNormalizedToken(citedText, expectedAdv)) {
    return {
      outcome: 'unresolved',
      reason: 'advt_number_not_in_evidence',
      candidateIds: knownPost.id ? [knownPost.id] : [],
      evidence,
    };
  }

  const excerptLines = excerpt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const isNoticeWideTableRow =
    Boolean(knownPost.id) &&
    expectedAdv !== null &&
    containsExactNormalizedToken(citedText, expectedAdv) &&
    Boolean(aiProposal.applicationLastDate) &&
    excerptLines.some((line) =>
      isTwoColumnClosingRow(line, aiProposal.applicationLastDate!),
    );

  const isNoticeWideDeadline =
    aiProposal.appliesToAllPostsInNotice === true &&
    Boolean(aiProposal.applicationLastDate) &&
    !missingOrDisputedFields.includes('postCode') &&
    ((NOTICE_WIDE_WORDING_RE.test(excerpt) &&
      (!expectedAdv || containsExactNormalizedToken(excerpt, expectedAdv))) ||
      isNoticeWideTableRow);
  const matchingTitleLines = excerptLines.filter((line) =>
    normalizeQualifierPreservingTitle(line).includes(targetTitle),
  );
  if (!isNoticeWideDeadline && targetTitle && matchingTitleLines.length === 0) {
    return {
      outcome: 'unresolved',
      reason: 'excerpt_belongs_to_different_post',
      candidateIds: knownPost.id ? [knownPost.id] : [],
      evidence,
    };
  }

  if (aiProposal.postCode && !isNoticeWideDeadline) {
    const normCode = normalizePostCode(aiProposal.postCode);
    const codeOnTargetRow =
      normCode !== null &&
      matchingTitleLines.some((line) =>
        containsExactNormalizedToken(line, normCode),
      );
    if (!codeOnTargetRow) {
      return {
        outcome: 'unresolved',
        reason: 'post_code_not_associated_with_target_post',
        candidateIds: knownPost.id ? [knownPost.id] : [],
        evidence,
      };
    }
  }

  if (
    aiProposal.documentDate &&
    !containsIsoDateInText(citedText, aiProposal.documentDate)
  ) {
    return {
      outcome: 'unresolved',
      reason: 'document_date_not_in_evidence',
      candidateIds: knownPost.id ? [knownPost.id] : [],
      evidence,
    };
  }

  if (
    aiProposal.isOfficialCorrection &&
    !CORRECTION_WORDING_RE.test(citedText)
  ) {
    return {
      outcome: 'unresolved',
      reason: 'correction_claim_not_in_evidence',
      candidateIds: knownPost.id ? [knownPost.id] : [],
      evidence,
    };
  }

  if (aiProposal.applicationLastDate) {
    const deadlineLines = isNoticeWideDeadline
      ? excerptLines
      : matchingTitleLines;
    const deadlineBound = deadlineLines.some((line) =>
      excerptAssociatesClosingDate(line, aiProposal.applicationLastDate!),
    );
    if (!deadlineBound) {
      return {
        outcome: 'unresolved',
        reason: 'deadline_not_associated_with_closing_label_or_post',
        candidateIds: knownPost.id ? [knownPost.id] : [],
        evidence,
      };
    }
  }

  const verifiedNotice: NoticeIdentityInput = {
    ...knownNotice,
    issuer:
      fixtureDocument.provenance?.verifiedIssuer ??
      aiProposal.issuingAuthority ??
      knownNotice.issuer,
    advertisementNumber:
      aiProposal.advertisementNumber ?? knownNotice.advertisementNumber,
    notificationPdfUrl:
      knownNotice.notificationPdfUrl ?? aiProposal.sourceUrl.trim(),
  };
  const noticeDecision = matchNotice(verifiedNotice, existingSources);

  if (noticeDecision.outcome === 'unresolved') {
    return {
      outcome: 'unresolved',
      reason: noticeDecision.reason,
      candidateIds: noticeDecision.candidateIds,
      evidence,
    };
  }

  const verifiedPost: NoticePostIdentityInput = {
    ...knownPost,
    postName: knownPost.id
      ? knownPost.postName
      : (aiProposal.fullPostDesignation ?? knownPost.postName),
    postCode: aiProposal.postCode ?? knownPost.postCode,
  };

  if (noticeDecision.outcome === 'distinct') {
    if (knownPost.id) {
      return {
        outcome: 'unresolved',
        reason: 'target_listing_mismatch',
        candidateIds: [knownPost.id],
        evidence,
      };
    }
    const postDecision = matchPostWithinNotice(verifiedPost, []);
    const postKey =
      postDecision.outcome === 'distinct'
        ? postDecision.postKey
        : `title:${targetTitle.replace(/\s+/g, '-')}`;
    return {
      outcome: 'distinct',
      noticeKey: noticeDecision.noticeKey,
      postKey,
      evidence,
    };
  }

  const postDecision = matchPostWithinNotice(
    verifiedPost,
    existingPostsInNotice,
  );
  if (postDecision.outcome === 'unresolved') {
    return {
      outcome: 'unresolved',
      reason: postDecision.reason,
      candidateIds: postDecision.candidateIds,
      evidence,
    };
  }
  if (postDecision.outcome === 'distinct') {
    if (knownPost.id) {
      return {
        outcome: 'unresolved',
        reason: 'target_listing_mismatch',
        candidateIds: [knownPost.id],
        evidence,
      };
    }
    return {
      outcome: 'distinct',
      noticeKey: noticeDecision.noticeKey,
      postKey: postDecision.postKey,
      evidence,
    };
  }

  if (knownPost.id && postDecision.postId !== knownPost.id) {
    return {
      outcome: 'unresolved',
      reason: 'target_listing_mismatch',
      candidateIds: [knownPost.id, postDecision.postId],
      evidence,
    };
  }

  const proposedUpdates: ProposedListingUpdates = {};

  if (
    missingOrDisputedFields.includes('advertisementNumber') &&
    noticeDecision.assignAdvertisementNumber
  ) {
    proposedUpdates.advertisementNumber =
      noticeDecision.assignAdvertisementNumber;
  } else if (
    missingOrDisputedFields.includes('advertisementNumber') &&
    aiProposal.advertisementNumber
  ) {
    const normAdv = normalizeAdvtNumber(aiProposal.advertisementNumber);
    if (normAdv) proposedUpdates.advertisementNumber = normAdv;
  }

  if (
    missingOrDisputedFields.includes('postCode') &&
    postDecision.assignPostCode
  ) {
    proposedUpdates.postCode = postDecision.assignPostCode;
  }

  if (
    missingOrDisputedFields.includes('applicationLastDate') &&
    aiProposal.applicationLastDate
  ) {
    const existingDay = knownNotice.existingLastDate?.slice(0, 10) ?? null;
    const incomingDay = aiProposal.applicationLastDate.slice(0, 10);
    const existingDocDay =
      knownNotice.existingDocumentDate?.slice(0, 10) ?? null;
    const incomingDocDay = aiProposal.documentDate?.slice(0, 10) ?? null;
    if (
      existingDay &&
      incomingDay !== existingDay &&
      existingDocDay &&
      incomingDocDay &&
      existingDocDay === incomingDocDay
    ) {
      return {
        outcome: 'unresolved',
        reason: 'conflicting_same_day_documents',
        candidateIds: [postDecision.postId],
        evidence,
      };
    }

    const deadlineDecision = resolveMonotonicDeadline({
      existingLastDate: knownNotice.existingLastDate ?? null,
      existingWasExtended: knownNotice.existingWasExtended ?? false,
      existingDocumentDate: knownNotice.existingDocumentDate ?? null,
      incomingLastDate: aiProposal.applicationLastDate,
      incomingDocumentDate: aiProposal.documentDate ?? null,
      isExtension: aiProposal.isExtension ?? false,
      isOfficialCorrection: aiProposal.isOfficialCorrection ?? false,
    });
    if (deadlineDecision.outcome === 'unresolved') {
      return {
        outcome: 'unresolved',
        reason: deadlineDecision.reason,
        candidateIds: [postDecision.postId],
        evidence,
      };
    }
    if (
      deadlineDecision.applicationLastDate &&
      deadlineDecision.applicationLastDate !== knownNotice.existingLastDate
    ) {
      proposedUpdates.applicationLastDate =
        deadlineDecision.applicationLastDate;
      proposedUpdates.currentDocumentDate =
        deadlineDecision.currentDocumentDate;
    }
  }

  return {
    outcome: 'update',
    sourceId: noticeDecision.sourceId,
    postId: postDecision.postId,
    postKey: postDecision.postKey,
    proposedUpdates,
    evidence,
  };
}
