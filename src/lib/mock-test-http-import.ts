import {
  curatedPaperImportPayload,
  loadVerifiedRulesFromDisk,
  type CuratedPaperFixture,
  type CuratedPaperImportPayload,
  type RawExamRuleJson,
} from './mock-test-importer.js';

/**
 * Over HTTP, an unweighted rule binds every officially keyed paper of its exam,
 * so older SSC CGL sittings keep their full-paper timer. A weighted rule must
 * also match the sitting, or the server rejects the paper.
 */
function httpPayload(
  rule: RawExamRuleJson | undefined,
  paper: CuratedPaperFixture,
): CuratedPaperImportPayload {
  const bindsAnySitting =
    rule !== undefined &&
    rule.questionWeights === undefined &&
    rule.questionWeightRanges === undefined &&
    paper.questions.length > 0 &&
    paper.questions.every((q) => q.answerSource === 'official_final');
  return bindsAnySitting
    ? { paper, mode: 'rule-bound', ruleVersionId: rule.id }
    : curatedPaperImportPayload(rule, paper);
}

/** Posts papers one at a time to the admin import API. */
export async function importPapersOverHttp(
  baseUrl: string,
  token: string,
  papers: readonly CuratedPaperFixture[],
): Promise<unknown[]> {
  const rulesByExamKey = new Map<string, RawExamRuleJson>();
  for (const rule of loadVerifiedRulesFromDisk()) {
    if (!rulesByExamKey.has(rule.examKey)) {
      rulesByExamKey.set(rule.examKey, rule);
    }
  }
  const results: unknown[] = [];
  const sentRules = new Set<string>();
  for (const paper of papers) {
    // Sent even with a count-only paper: practice marks need the stored rule.
    const rule = rulesByExamKey.get(paper.exam.examKey);
    const includeRule = rule !== undefined && !sentRules.has(rule.id);
    if (includeRule) sentRules.add(rule.id);
    const response = await fetch(`${baseUrl}/api/admin/import-mock-tests`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        ...(includeRule ? { rule } : {}),
        ...httpPayload(rule, paper),
      }),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} importing ${paper.sourcePaper.sourcePaperId}: ${text}`,
      );
    }
    results.push(JSON.parse(text));
  }
  return results;
}
