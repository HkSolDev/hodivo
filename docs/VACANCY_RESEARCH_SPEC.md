# Manual Recruitment Vacancy Research Specification

This specification extends Hodivo's manual recruitment research prompt and [PRODUCTION_IMPORT.md](PRODUCTION_IMPORT.md) with the canonical vacancy data contract implemented in `src/lib/vacancy-normalization.ts` and `src/lib/researched-jobs-validation.ts`.

## Canonical Vacancy Contract (Per Post)

Every post in `posts[]` keeps three distinct, non-overlapping vacancy responsibilities:

- `posts[].vacancies` and `posts[].reviewedDetails.vacancies`: Official total vacancy count for that individual post (non-negative safe integer or `null`). Both must agree if both are supplied.
- `posts[].reviewedDetails.category_wise_vacancies`: Verified post-level **vertical** reservation category totals (`Array<{ category: string, count: number | null, original_label?: string | null }> | null`).
- `posts[].reviewedDetails.vacancy_breakdown`: Detailed vacancy distribution table (`Array<VacancyBreakdownRow> | null`), preserving `region_or_organisation`, optional `state`, `district`, `organisation`, `department`, `discipline`, `gender`, `reservation_type` (`"vertical" | "horizontal" | "total" | "other" | null`), `original_label`, and `source_page`.

## Mandatory Research AI Instructions

When researching an official recruitment notification, extract vacancy details in the **same single pass**:

1. **Inspect every relevant official vacancy table** in the main notification PDF/webpage.
2. **Inspect annexures, corrigenda, revised vacancy notices, and reservation footnotes** before finalizing counts.
3. **Extract each post's official vacancy total** into `posts[].vacancies` (and `reviewedDetails.vacancies`).
4. **Extract category-wise vertical totals** (`UR`, `OBC`, `SC`, `ST`, `EWS`, and verified state-specific vertical categories such as `BC-I`, `BC-II`, `EBC`, `MBC`, `SEBC`, `VJ-A`, `NT-B`, `SCA`) into `reviewedDetails.category_wise_vacancies`.
5. **Extract regional/dimensional tables** (state, district, zone, region, department, organisation, discipline, gender) into `reviewedDetails.vacancy_breakdown` without inventing missing dimensions.
6. **Separate horizontal and overlapping reservations** (`PwBD`, `PwD`, `Ex-Servicemen`, `Women`, `Sports`) into `vacancy_breakdown` with `"reservation_type": "horizontal"`. Never add horizontal counts to vertical totals or put `SC-PwBD` / `ST-PwBD` / `OBC-Women` into `category_wise_vacancies`.
7. **Preserve explicit zero counts** (`0` means officially confirmed zero vacancies).
8. **Return `null` for unavailable information** — never convert missing counts to `0`, and never compute missing categories by subtraction.
9. **Never assign a recruitment-wide total to every post** in a multi-post notification.
10. **Verify arithmetic without inventing missing numbers**: a partial vertical sum below the official total is valid; a vertical sum exceeding the official total must be flagged for review.
11. **Record source evidence** (official PDF URL, `source_page`, table heading, and post code/identifier) in the separate research evidence report.
12. **Flag discrepancies for manual review** instead of guessing or silently reconciling conflicting tables.
13. **Emit `category_wise_vacancies` directly inside each post's `reviewedDetails`** using canonical category codes.
14. **Emit `vacancy_breakdown` only as a valid JSON array of row objects or `null`** (never an arbitrary nested object).
15. **Return strict, parseable JSON** matching the validated import contract (see [docs/fixtures/vacancy-research-examples.json](fixtures/vacancy-research-examples.json)).
