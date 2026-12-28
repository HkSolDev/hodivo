export interface NoticeIdentityInput {
  issuer?: string | null;
  advertisementNumber?: string | null;
  url?: string | null;
  notificationPdfUrl?: string | null;
  officialSiteUrl?: string | null;
  noticeUpdateKind?: 'base' | 'extension' | 'corrigendum' | null;
  extendsAdvtNo?: string | null;
  supersedesAdvtNo?: string | null;
}

export interface ExistingNoticeSource {
  id: string;
  noticeKey?: string | null;
  issuer?: string | null;
  advertisementNumber?: string | null;
  url?: string | null;
  notificationPdfUrl?: string | null;
  officialSiteUrl?: string | null;
}

export type NoticeMatchResult =
  | {
      outcome: 'match';
      sourceId: string;
      noticeKey: string;
      assignAdvertisementNumber?: string;
      reason:
        | 'advt_number'
        | 'advt_upgraded_on_pdf'
        | 'pdf_matched_existing_advt'
        | 'notice_specific_url'
        | 'corrigendum_extension';
    }
  | {
      outcome: 'distinct';
      noticeKey: string;
      reason: 'no_candidates' | 'separate_advt_number';
    }
  | {
      outcome: 'unresolved';
      candidateIds: string[];
      reason:
        | 'supersession_requires_verification'
        | 'unresolved_extension_target'
        | 'missing_advt_on_shared_portal'
        | 'multiple_notice_matches'
        | 'conflicting_advt_and_pdf_candidates'
        | 'conflicting_issuer_on_same_pdf'
        | 'conflicting_advt_on_same_pdf'
        | 'conflicting_pdf_for_advt';
    };

const SHARED_PORTAL_PATHS = new Set([
  '/',
  '/careers',
  '/career',
  '/recruitment',
  '/recruitments',
  '/jobs',
  '/vacancies',
  '/vacancy',
  '/notices',
  '/notifications',
  '/job-notifications',
  '/current-openings',
  '/latest-jobs',
]);

// The same address normally means the same notice. An apprenticeships page breaks that: it lists
// recruitment after recruitment. Story and limits: docs/AUTOMATION_DECISIONS.md.
const LISTING_PAGE = /\/apprenticeships?$/i;

const NOTICE_IDENTIFYING_QUERY_PARAMS = new Set([
  'notice_id',
  'advt_id',
  'advt',
  'advertisement_id',
  'notification_id',
  'recruitment_id',
  'job_id',
]);

function isTrackingOrNavigationParam(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    lower.startsWith('utm_') ||
    lower === 'fbclid' ||
    lower === 'gclid' ||
    lower === 'ref' ||
    lower === 'source' ||
    lower === 'page' ||
    lower === 'tab' ||
    lower === 'sort' ||
    lower === 'lang'
  );
}

function normalizeToken(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || null;
}

export function normalizeAdvtNumber(
  raw: string | null | undefined,
): string | null {
  return normalizeToken(raw);
}

export function canonicalizeOfficialUrl(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname =
      parsed.pathname.length > 1
        ? parsed.pathname.replace(/\/+$/, '')
        : parsed.pathname || '/';
    const keptParams = new URLSearchParams();
    for (const [key, value] of parsed.searchParams.entries()) {
      if (!isTrackingOrNavigationParam(key)) {
        keptParams.append(key, value);
      }
    }
    const search = keptParams.toString();
    return `https://${host}${pathname}${search ? `?${search}` : ''}`;
  } catch {
    return null;
  }
}

export function isSharedPortalUrl(raw: string | null | undefined): boolean {
  const canonical = canonicalizeOfficialUrl(raw);
  if (!canonical) return false;
  const parsed = new URL(canonical);
  if (!SHARED_PORTAL_PATHS.has(parsed.pathname.toLowerCase())) {
    return false;
  }
  for (const [key, value] of parsed.searchParams.entries()) {
    if (
      NOTICE_IDENTIFYING_QUERY_PARAMS.has(key.toLowerCase()) &&
      value.trim().length > 0
    ) {
      return false;
    }
  }
  return true;
}

export function normalizeAuthorityKey(
  issuer: string | null | undefined,
  officialUrl?: string | null,
): string | null {
  const issuerToken = normalizeToken(issuer);
  if (issuerToken) return issuerToken;
  const canonical = canonicalizeOfficialUrl(officialUrl);
  if (!canonical) return null;
  return normalizeToken(new URL(canonical).hostname);
}

function noticeSpecificDocUrl(input: {
  notificationPdfUrl?: string | null;
  url?: string | null;
}): string | null {
  const pdf = canonicalizeOfficialUrl(input.notificationPdfUrl);
  if (pdf && !isSharedPortalUrl(pdf)) return pdf;
  const page = canonicalizeOfficialUrl(input.url);
  if (page && !isSharedPortalUrl(page)) return page;
  return null;
}

function sourceDocUrls(source: ExistingNoticeSource): string[] {
  const urls = new Set<string>();
  const pdf = canonicalizeOfficialUrl(source.notificationPdfUrl);
  if (pdf && !isSharedPortalUrl(pdf)) urls.add(pdf);
  const page = canonicalizeOfficialUrl(source.url);
  if (page && !isSharedPortalUrl(page)) urls.add(page);
  return [...urls];
}

export type DeadlineResolutionResult =
  | {
      outcome: 'resolved';
      applicationLastDate: string | null;
      wasExtended: boolean;
      currentDocumentDate: string | null;
    }
  | {
      outcome: 'unresolved';
      applicationLastDate: string | null;
      wasExtended: boolean;
      currentDocumentDate: string | null;
      reason: 'ambiguous_document_order';
    };

export function resolveMonotonicDeadline(input: {
  existingLastDate: string | null;
  existingWasExtended: boolean;
  existingDocumentDate?: string | null;
  incomingLastDate: string | null;
  incomingDocumentDate?: string | null;
  isExtension: boolean;
  isOfficialCorrection?: boolean;
}): DeadlineResolutionResult {
  const {
    existingLastDate,
    existingWasExtended,
    existingDocumentDate,
    incomingLastDate,
    incomingDocumentDate,
    isExtension,
    isOfficialCorrection = false,
  } = input;
  const existingDocDay = existingDocumentDate?.slice(0, 10) ?? null;
  const incomingDocDay = incomingDocumentDate?.slice(0, 10) ?? null;

  if (!incomingLastDate) {
    return {
      outcome: 'resolved',
      applicationLastDate: existingLastDate,
      wasExtended: existingWasExtended,
      currentDocumentDate: existingDocDay,
    };
  }
  if (!existingLastDate) {
    return {
      outcome: 'resolved',
      applicationLastDate: incomingLastDate,
      wasExtended: isExtension,
      currentDocumentDate: incomingDocDay,
    };
  }

  const existingDay = existingLastDate.slice(0, 10);
  const incomingDay = incomingLastDate.slice(0, 10);
  if (incomingDay === existingDay) {
    return {
      outcome: 'resolved',
      applicationLastDate: existingLastDate,
      wasExtended: existingWasExtended || isExtension,
      currentDocumentDate:
        existingDocDay && incomingDocDay
          ? incomingDocDay > existingDocDay
            ? incomingDocDay
            : existingDocDay
          : (existingDocDay ?? incomingDocDay),
    };
  }

  if (existingDocDay && incomingDocDay) {
    if (incomingDocDay > existingDocDay) {
      return {
        outcome: 'resolved',
        applicationLastDate: incomingLastDate,
        wasExtended:
          isExtension || (isOfficialCorrection && incomingDay > existingDay),
        currentDocumentDate: incomingDocDay,
      };
    }
    return {
      outcome: 'resolved',
      applicationLastDate: existingLastDate,
      wasExtended: existingWasExtended,
      currentDocumentDate: existingDocDay,
    };
  }

  if (isOfficialCorrection || existingDocDay !== null) {
    return {
      outcome: 'unresolved',
      applicationLastDate: existingLastDate,
      wasExtended: existingWasExtended,
      currentDocumentDate: existingDocDay,
      reason: 'ambiguous_document_order',
    };
  }

  if (isExtension) {
    return incomingDay >= existingDay
      ? {
          outcome: 'resolved',
          applicationLastDate: incomingLastDate,
          wasExtended: true,
          currentDocumentDate: incomingDocDay,
        }
      : {
          outcome: 'resolved',
          applicationLastDate: existingLastDate,
          wasExtended: true,
          currentDocumentDate: existingDocDay,
        };
  }
  if (existingWasExtended && incomingDay < existingDay) {
    return {
      outcome: 'resolved',
      applicationLastDate: existingLastDate,
      wasExtended: true,
      currentDocumentDate: existingDocDay,
    };
  }
  return {
    outcome: 'resolved',
    applicationLastDate: incomingLastDate,
    wasExtended: existingWasExtended,
    currentDocumentDate: incomingDocDay ?? existingDocDay,
  };
}

export function matchNotice(
  incoming: NoticeIdentityInput,
  existingSources: readonly ExistingNoticeSource[],
): NoticeMatchResult {
  const authorityKey = normalizeAuthorityKey(
    incoming.issuer,
    incoming.officialSiteUrl ?? incoming.url ?? incoming.notificationPdfUrl,
  );
  const incomingAdv = normalizeAdvtNumber(incoming.advertisementNumber);
  const incomingDocUrl = noticeSpecificDocUrl(incoming);

  if (normalizeAdvtNumber(incoming.supersedesAdvtNo)) {
    const targetAdv = normalizeAdvtNumber(incoming.supersedesAdvtNo);
    const candidates = existingSources.filter(
      (source) => normalizeAdvtNumber(source.advertisementNumber) === targetAdv,
    );
    return {
      outcome: 'unresolved',
      candidateIds: candidates.map((source) => source.id),
      reason: 'supersession_requires_verification',
    };
  }

  const isExtension =
    incoming.noticeUpdateKind === 'extension' ||
    incoming.noticeUpdateKind === 'corrigendum';
  if (isExtension) {
    const targetAdv =
      normalizeAdvtNumber(incoming.extendsAdvtNo) ?? incomingAdv;
    if (!authorityKey || !targetAdv) {
      return {
        outcome: 'unresolved',
        candidateIds: [],
        reason: 'unresolved_extension_target',
      };
    }
    const targetKey = `advt:${authorityKey}:${targetAdv}`;
    const matches = existingSources.filter(
      (source) =>
        source.noticeKey === targetKey ||
        (normalizeAuthorityKey(
          source.issuer,
          source.officialSiteUrl ?? source.url,
        ) === authorityKey &&
          normalizeAdvtNumber(source.advertisementNumber) === targetAdv),
    );
    if (matches.length !== 1) {
      return {
        outcome: 'unresolved',
        candidateIds: matches.map((source) => source.id),
        reason: 'unresolved_extension_target',
      };
    }
    const target = matches[0];
    if (incomingDocUrl) {
      const competingDocMatches = existingSources.filter(
        (source) =>
          source.id !== target.id &&
          (source.noticeKey === `doc:${incomingDocUrl}` ||
            sourceDocUrls(source).includes(incomingDocUrl)),
      );
      if (competingDocMatches.length > 0) {
        return {
          outcome: 'unresolved',
          candidateIds: [
            target.id,
            ...competingDocMatches.map((source) => source.id),
          ],
          reason: 'conflicting_advt_and_pdf_candidates',
        };
      }
    }
    return {
      outcome: 'match',
      sourceId: target.id,
      noticeKey: target.noticeKey ?? targetKey,
      reason: 'corrigendum_extension',
    };
  }

  if (incomingAdv && authorityKey) {
    const advtKey = `advt:${authorityKey}:${incomingAdv}`;
    const advtMatches = existingSources.filter(
      (source) =>
        source.noticeKey === advtKey ||
        (normalizeAuthorityKey(
          source.issuer,
          source.officialSiteUrl ?? source.url,
        ) === authorityKey &&
          normalizeAdvtNumber(source.advertisementNumber) === incomingAdv),
    );
    if (advtMatches.length > 1) {
      return {
        outcome: 'unresolved',
        candidateIds: advtMatches.map((source) => source.id),
        reason: 'multiple_notice_matches',
      };
    }
    const sameDocUrl = incomingDocUrl
      ? existingSources.filter(
          (source) =>
            source.noticeKey === `doc:${incomingDocUrl}` ||
            sourceDocUrls(source).includes(incomingDocUrl),
        )
      : [];
    // On a listing page, another name or number at the same address means another recruitment.
    const sameNotice = sameDocUrl.filter(
      (source) =>
        normalizeToken(source.issuer) === normalizeToken(incoming.issuer) &&
        (normalizeAdvtNumber(source.advertisementNumber) ?? incomingAdv) ===
          incomingAdv,
    );
    // An unnumbered record left over could be an older recruitment, so that stays refused.
    const docMatches =
      incomingDocUrl !== null &&
      LISTING_PAGE.test(incomingDocUrl) &&
      (sameNotice.length === sameDocUrl.length ||
        sameNotice.every(
          (source) => normalizeAdvtNumber(source.advertisementNumber) !== null,
        ))
        ? sameNotice
        : sameDocUrl;

    if (advtMatches.length === 1) {
      const target = advtMatches[0];
      const competingDocMatches = docMatches.filter(
        (source) => source.id !== target.id,
      );
      if (competingDocMatches.length > 0) {
        return {
          outcome: 'unresolved',
          candidateIds: [
            target.id,
            ...competingDocMatches.map((source) => source.id),
          ],
          reason: 'conflicting_advt_and_pdf_candidates',
        };
      }
      const existingPdf = canonicalizeOfficialUrl(target.notificationPdfUrl);
      const incomingPdf = canonicalizeOfficialUrl(incoming.notificationPdfUrl);
      if (existingPdf && incomingPdf && existingPdf !== incomingPdf) {
        return {
          outcome: 'unresolved',
          candidateIds: [target.id],
          reason: 'conflicting_pdf_for_advt',
        };
      }
      return {
        outcome: 'match',
        sourceId: target.id,
        noticeKey: target.noticeKey ?? advtKey,
        reason: 'advt_number',
      };
    }

    if (incomingDocUrl) {
      if (docMatches.length > 1) {
        return {
          outcome: 'unresolved',
          candidateIds: docMatches.map((source) => source.id),
          reason: 'multiple_notice_matches',
        };
      }
      if (docMatches.length === 1) {
        const target = docMatches[0];
        const targetIssuer = normalizeToken(target.issuer);
        const incomingIssuer = normalizeToken(incoming.issuer);
        if (targetIssuer && incomingIssuer && targetIssuer !== incomingIssuer) {
          return {
            outcome: 'unresolved',
            candidateIds: [target.id],
            reason: 'conflicting_issuer_on_same_pdf',
          };
        }
        if (normalizeAdvtNumber(target.advertisementNumber) === null) {
          return {
            outcome: 'match',
            sourceId: target.id,
            noticeKey: advtKey,
            assignAdvertisementNumber: incomingAdv,
            reason: 'advt_upgraded_on_pdf',
          };
        }
        return {
          outcome: 'unresolved',
          candidateIds: [target.id],
          reason: 'conflicting_advt_on_same_pdf',
        };
      }
    }

    const sameAuthorityOtherNotice = existingSources.some(
      (source) =>
        normalizeAuthorityKey(
          source.issuer,
          source.officialSiteUrl ?? source.url,
        ) === authorityKey &&
        normalizeAdvtNumber(source.advertisementNumber) !== null,
    );
    return {
      outcome: 'distinct',
      noticeKey: advtKey,
      reason: sameAuthorityOtherNotice
        ? 'separate_advt_number'
        : 'no_candidates',
    };
  }

  if (!incomingDocUrl) {
    return {
      outcome: 'unresolved',
      candidateIds: [],
      reason: 'missing_advt_on_shared_portal',
    };
  }

  const docKey = `doc:${incomingDocUrl}`;
  const docMatches = existingSources.filter(
    (source) =>
      source.noticeKey === docKey ||
      sourceDocUrls(source).includes(incomingDocUrl),
  );
  if (docMatches.length > 1) {
    return {
      outcome: 'unresolved',
      candidateIds: docMatches.map((source) => source.id),
      reason: 'multiple_notice_matches',
    };
  }
  if (docMatches.length === 1) {
    const target = docMatches[0];
    const targetIssuer = normalizeToken(target.issuer);
    const incomingIssuer = normalizeToken(incoming.issuer);
    if (targetIssuer && incomingIssuer && targetIssuer !== incomingIssuer) {
      return {
        outcome: 'unresolved',
        candidateIds: [target.id],
        reason: 'conflicting_issuer_on_same_pdf',
      };
    }
    const hasAdvt = normalizeAdvtNumber(target.advertisementNumber) !== null;
    return {
      outcome: 'match',
      sourceId: target.id,
      noticeKey: target.noticeKey ?? docKey,
      reason: hasAdvt ? 'pdf_matched_existing_advt' : 'notice_specific_url',
    };
  }

  return {
    outcome: 'distinct',
    noticeKey: docKey,
    reason: 'no_candidates',
  };
}
