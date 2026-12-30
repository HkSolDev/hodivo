import {
  curatedPaperImportPayload,
  loadVerifiedRulesFromDisk,
  type CuratedPaperFixture,
} from './mock-test-importer.js';
import { firstRulePerExam } from './mock-test-rule-store.js';

/** Posts papers one at a time to the admin import API. */
export async function importPapersOverHttp(
  baseUrl: string,
  token: string,
  papers: readonly CuratedPaperFixture[],
): Promise<unknown[]> {
  const rulesByExamKey = firstRulePerExam(loadVerifiedRulesFromDisk());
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
        // Older SSC CGL papers stay rule-bound, and so timed, over HTTP.
        ...curatedPaperImportPayload(rule, paper, {
          unweightedBindsAnySitting: true,
        }),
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
