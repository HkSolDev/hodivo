export interface OfficialNoticePostEvidence {
  /** Official notice-local row/serial reference proving two rows are separate posts (e.g. "sl-no-1" vs "sl-no-2"). */
  distinctPostRef?: string | null;
}

export interface NoticePostIdentityInput {
  postName: string;
  postCode?: string | null;
  vacancies?: number | null;
  minAge?: number | null;
  maxAge?: number | null;
  applicationLastDate?: string | null;
  officialNoticeEvidence?: OfficialNoticePostEvidence | null;
}

export interface ExistingNoticePost extends NoticePostIdentityInput {
  id: string;
}

export type PostMatchResult =
  | {
      outcome: 'match';
      postId: string;
      postKey: string;
      assignPostCode?: string;
      reason: 'post_code' | 'post_code_upgraded_on_title' | 'exact_title';
    }
  | {
      outcome: 'distinct';
      postKey: string;
      reason: 'no_candidates' | 'verified_distinct_sibling';
    }
  | {
      outcome: 'unresolved';
      candidateIds: string[];
      reason:
        | 'multiple_code_matches'
        | 'conflicting_code_and_title'
        | 'conflicting_post_code'
        | 'conflicting_distinct_ref_on_title'
        | 'multiple_title_matches'
        | 'ambiguous_candidate_match';
    };

export function normalizePostCode(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || null;
}

export function normalizeQualifierPreservingTitle(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toTitleKey(normalizedTitle: string): string {
  return `title:${normalizedTitle.replace(/\s+/g, '-')}`;
}

function baseTitleWithoutParens(raw: string): string {
  return normalizeQualifierPreservingTitle(raw.replace(/\([^)]*\)/g, ' '));
}

function normalizeDistinctRef(
  evidence: OfficialNoticePostEvidence | null | undefined,
): string | null {
  const raw = evidence?.distinctPostRef;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed || null;
}

function hasVerifiedDistinctNoticeEvidence(
  incoming: NoticePostIdentityInput,
  existing: ExistingNoticePost,
): boolean {
  const incomingRef = normalizeDistinctRef(incoming.officialNoticeEvidence);
  const existingRef = normalizeDistinctRef(existing.officialNoticeEvidence);
  return (
    incomingRef !== null && existingRef !== null && incomingRef !== existingRef
  );
}

export function matchPostWithinNotice(
  incoming: NoticePostIdentityInput,
  existingPosts: readonly ExistingNoticePost[],
): PostMatchResult {
  const incomingCode = normalizePostCode(incoming.postCode);
  const incomingTitle = normalizeQualifierPreservingTitle(incoming.postName);
  const titleMatches = existingPosts.filter(
    (post) =>
      normalizeQualifierPreservingTitle(post.postName) === incomingTitle,
  );

  if (incomingCode) {
    const codeMatches = existingPosts.filter(
      (post) => normalizePostCode(post.postCode) === incomingCode,
    );
    if (codeMatches.length > 1) {
      return {
        outcome: 'unresolved',
        candidateIds: codeMatches.map((post) => post.id),
        reason: 'multiple_code_matches',
      };
    }
    if (codeMatches.length === 1) {
      const codeTarget = codeMatches[0];
      const competingTitleMatches = titleMatches.filter(
        (post) => post.id !== codeTarget.id,
      );
      if (competingTitleMatches.length > 0) {
        return {
          outcome: 'unresolved',
          candidateIds: [
            codeTarget.id,
            ...competingTitleMatches.map((post) => post.id),
          ],
          reason: 'conflicting_code_and_title',
        };
      }
      return {
        outcome: 'match',
        postId: codeTarget.id,
        postKey: `code:${incomingCode}`,
        reason: 'post_code',
      };
    }

    if (titleMatches.length > 1) {
      return {
        outcome: 'unresolved',
        candidateIds: titleMatches.map((post) => post.id),
        reason: 'multiple_title_matches',
      };
    }
    if (titleMatches.length === 1) {
      const target = titleMatches[0];
      const existingCode = normalizePostCode(target.postCode);
      if (existingCode === null) {
        return {
          outcome: 'match',
          postId: target.id,
          postKey: `code:${incomingCode}`,
          assignPostCode: incomingCode,
          reason: 'post_code_upgraded_on_title',
        };
      }
      return {
        outcome: 'unresolved',
        candidateIds: [target.id],
        reason: 'conflicting_post_code',
      };
    }
  } else {
    if (titleMatches.length > 1) {
      return {
        outcome: 'unresolved',
        candidateIds: titleMatches.map((post) => post.id),
        reason: 'multiple_title_matches',
      };
    }
    if (titleMatches.length === 1) {
      const target = titleMatches[0];
      if (hasVerifiedDistinctNoticeEvidence(incoming, target)) {
        return {
          outcome: 'unresolved',
          candidateIds: [target.id],
          reason: 'conflicting_distinct_ref_on_title',
        };
      }
      const existingCode = normalizePostCode(target.postCode);
      return {
        outcome: 'match',
        postId: target.id,
        postKey: existingCode
          ? `code:${existingCode}`
          : toTitleKey(incomingTitle),
        reason: 'exact_title',
      };
    }
  }

  const incomingBase = baseTitleWithoutParens(incoming.postName);
  const sameBaseSiblings = existingPosts.filter((existing) => {
    const existingBase = baseTitleWithoutParens(existing.postName);
    return incomingBase.length > 0 && incomingBase === existingBase;
  });

  const ambiguousCandidates = sameBaseSiblings.filter(
    (existing) => !hasVerifiedDistinctNoticeEvidence(incoming, existing),
  );

  if (ambiguousCandidates.length > 0) {
    return {
      outcome: 'unresolved',
      candidateIds: ambiguousCandidates.map((post) => post.id),
      reason: 'ambiguous_candidate_match',
    };
  }

  return {
    outcome: 'distinct',
    postKey: incomingCode ? `code:${incomingCode}` : toTitleKey(incomingTitle),
    reason:
      sameBaseSiblings.length > 0
        ? 'verified_distinct_sibling'
        : 'no_candidates',
  };
}
