# Hodivo title clarity and SEO plan

Review in Antigravity on `feat/seo-and-titles`. The audit baseline was `e49e1e2`. Check the branch and working tree before starting a stage and preserve the existing `AGENTS.md` edit. Keep the current layout and components. Improve the information people see and the metadata search engines read.

## Evidence and scope

The audit sampled jobs, exam updates, papers, and mock tests. Homepage cards show raw job names and may omit the organization. Some job descriptions contain punctuation artifacts and repeated locations. The audited HPPSC role listed 42 vacancies while its SEO title used the combined notice total of 52. The AFCAT public API exposed a truncated SEO title. The SSC MTS FRTA title omitted “Result” and its stage rendered as “Written exam.” Related FRTA pages require a source comparison before any deduplication. The deployed revision, complete page inventory and Search Console data still need confirmation.

## Stages

1. **Homepage and jobs cards.** Reuse the shared job card and current layout. Make the role and organization clear, avoid repeating the organization, and keep vacancies and the deadline easy to scan. Remove unambiguous advertisement references from the card. Keep the original notice details and official PDF link on the detail page as available. Preserve role, trade and identifying post codes when they distinguish listings. Keep the original wording if removal would be ambiguous. Test missing organization, missing PDF, multiple roles, mixed brackets and long titles. Preview `/` and `/jobs` on desktop and mobile and follow a card to its detail page.
2. **Job descriptions and detail text.** Fix artifacts like `:; Any one of:;`, duplicate location fragments and raw timestamps. Use readable sentences or meaningful lists. Preserve the distinction between alternatives and required conditions. Check the existing qualification formatter’s callers in visible content, search and social metadata, and structured data. Review ICMR and HPPSC examples locally.
3. **Department logo URLs.** Reuse the logo component and set explicit display dimensions. Use the verified department-hosted image URL as supplied. A null or broken URL should use the existing fallback. Upload no images to R2 and add no bundled image files. Check importer validation, rendering and compatibility with legacy paths. Review local-file consumers such as the share-image generator separately. Test valid, missing and broken URLs.
4. **Titles by category.** Review the card, visible heading, HTML title and description together. For jobs lead with organization and role, with verified role-specific vacancy counts where useful. For exam updates include the exam, year and clear result or admit-card type. For papers include exam, year, applicable tier or shift, and confirmed answer-key availability. For mock tests make full papers and partial or sectional sets distinguishable and use accurate counts and timing. Keep titles concise and distinct and handle missing data without guessing. Use the existing builders and preserve useful overrides. Review HPPSC, AFCAT and SSC MTS as separate record corrections. Confirm deployed behavior and field preservation before any production write. The paper importer can change `autoCheckEnabled`. The exam-update importer needs the existing source identity and may overwrite other fields or replace linked jobs. Preserve URLs, canonical behavior, crawlable pagination and publication flows.
5. **Measure and refine.** Use the reported average positions around 8–9 as a starting observation. When a Search Console export is available, compare query and URL pairs by impressions, clicks, CTR, position, device and comparable dates. Capture what Google actually displays for selected queries. Compare similar positions and account for changing demand, device mix and search-result features. Track the wording and release date for each change. Check homepage card clicks separately from Google search clicks when site analytics are available. Treat low CTR as a signal to investigate and report ranking and CTR outcomes separately.

## Research that informs the choices

- Google recommends concise, descriptive and distinct titles. It can use visible headings and other signals when generating title links. Avoid a fixed character cutoff. [Google title links](https://developers.google.com/search/docs/appearance/title-link)
- Google’s `JobPosting.title` guidance treats the role title separately from identifiers. In Hodivo cards, moving advertisement codes out of the headline is a readability hypothesis. The research found no reliable evidence that this alone increases clicks on Indian recruitment listings. [Google JobPosting guidance](https://developers.google.com/search/docs/appearance/structured-data/job-posting)
- Aspirant discussions use year, shift, tier, timed practice and answer availability to describe what they want. These are useful naming cues and anecdotal evidence. [SSC paper discussion](https://www.reddit.com/r/ssc/comments/1yrmf14/ssc_cgl_shiftwise_previous_year_papers_free/) · [SSC CGL mock discussion](https://www.reddit.com/r/SSCCGL/comments/1vgdzp5/past_3_pyp_mocks/)
- Compare CTR with position and inspect search results for intent and competing features before attributing performance to wording. [Google Search Console optimization guide](https://developers.google.com/search/blog/2022/04/performance-optimization-bubble-chart)

## Team workflow and IDE review

Follow `AGENTS.md`, the coordination protocol and the applicable contracts. The coordinator prepares one scoped packet per stage with before-and-after examples, affected paths and acceptance checks. Assign implementation and independent review to different agents. Check OpenCode and AGY model availability before dispatch. Use the repository’s preferred models where available and record the actual model and checks for each assignment. Use separate worktrees for implementation and bring the reviewed diff into the existing IDE checkout. Add the focused failing regression first, implement the smallest fix, then run the focused suite, `pnpm typecheck` and `pnpm lint --max-warnings=0`. Have the independent verifier check the local browser entry points with fixtures and report the actual preview links. Show the diff in IDE Source Control and keep one scoped commit per reviewed stage. Record the commit, checks, preview links and unresolved findings here before starting the next stage.

**Status.** Local implementation and verification complete through the readability and logo stages on `feat/seo-and-titles` (no production changes, no deployment, `AGENTS.md` preserved).

### Commits on `feat/seo-and-titles`

- `192b7aa` — Clarify homepage and jobs listing card titles.
- `9a4c94a` — Simplify job listing card headings.
- `1183477` — Improve job qualification metadata readability.
- `d415791` — Clarify qualification list connectors.
- `b3078d5` — Avoid repeating identical exam-update recruitment titles. Trimmed `recruitment.title` and used `toLowerCase()` after independent review by `opencode/deepseek-v4.1-flash-free`.
- `34372e4` — Support HTTPS department logo URLs and hide broken SSR images. Added trailing-dot host normalization, IPv6 literal rejection, `referrerPolicy="no-referrer"`, and a ref callback checking `complete && naturalWidth === 0` after independent review and live Chrome reproduction of pre-hydration 404 images.
- `8702ad1` — Deduplicate repeated job locations on read (`normalizeJobLocations` in `src/lib/public-job-presentation.ts`), fixing `Ahmedabad, Gujarat, Gujarat` → `Ahmedabad, Gujarat` across `/jobs`, detail view, meta description, and `JobPosting.jobLocation` without modifying stored DB data. Reviewed by `opencode/deepseek-v4.1-flash-free` (Ready, with non-blocking notes on multi-level comma chains and internal comma spacing).
- `d72d1a3` — Keep full exam-update titles intact instead of truncating the middle (`components/exam-updates/exam-updates-data.ts`). Preserves legacy answer-key shortening (with `headBudget > 0` guard) and stops dropping key words like `"Screening Exam City Intimation"` and `"CBT-1 Exam Dates Announced"`. Reviewed by `opencode/deepseek-v4.1-flash-free` (Ready).
- `373eb6b` — Clean up paper detail meta descriptions (`components/papers/papers-data.ts`). Adds `formatPaperDescription()` and `titleMentionsExam()` to avoid false `"official question paper"` claims on answer-key-only PDFs, stop repeating year/exam acronyms/answer-key phrases, add natural phrasing when `answerKeyStatus === 'NONE'`, and omit PDF preview wording when no PDF URL is present. Edge cases from `opencode/deepseek-v4.1-flash-free` review addressed and verified with 52/52 tests, `pnpm typecheck`, `pnpm lint --max-warnings=0`, and live localhost checks.
- **Claude Sonnet 5.5 review fixes (`claude-sonnet-5-5-medium`, verified 114/114 tests, `pnpm typecheck`, `pnpm lint --max-warnings=0`):**
  - `1c69a07` — Use `useRef` + `useEffect` (instead of inline ref arrow) and `loading="lazy"` + `decoding="async"` for department logos; added IPv6 mapped and hex host tests.
  - `9fe3f79` — Share `mergeQualificationConnectors()` in `lib/jobs/format-qualification.ts` and handle `or`/`and` endings in `formatQualificationSummary()`.
  - `f1e0f99` — Remove unused `{organizationLine}` in the preview branch of `job-card.tsx` and format `listingTitle`.
  - `9241662` — Guard `titleMentionsExam` against empty `examName`, merge duplicate `NONE`/non-`NONE` branches, and cap paper meta descriptions at 160 chars (`truncateDescription`).

### Checks completed (local only)

- **Focused unit/web tests:** 82/82 passing (`exam-updates-detail`, `job-card`, `job-detail-content`, `job-sharing`), `scripts/import-jobs.test.ts` SEO/logo validation test passing (1/1), and `tests/public-job-locations.test.ts` passing (4/4; combined run 62/62).
- **Typecheck & lint:** `pnpm typecheck` passed (0 errors) and `pnpm lint --max-warnings=0` passed (0 warnings).
- **Local browser checks (headless Chrome against `http://localhost:8080`):**
  - `/` (`200`), `/jobs` (`200`), and `/jobs/english-stenographer-grade-ii-district-judiciary-2026-2z9fp3at` (`200`) rendered cleanly.
  - Expanded minimum qualification section on the English Stenographer detail page: zero standalone `"plus"` bullets (`standalonePlus: []`); each requirement begins with `plus ...` and the existing summary remains intact.
  - Broken local logo `/job-logos/gujarat-high-court.png` previously stayed broken on SSR (pre-hydration 404); after `34372e4`, `brokenImages: []` on `/`, `/jobs`, and the detail page.
  - After flushing local dev Redis (`56379/0`) and revalidating `/api/revalidate-jobs`, `Ahmedabad, Gujarat, Gujarat` disappeared on `/jobs`, detail page body, meta description, and `JobPosting.jobLocation` (now a single `Ahmedabad, Gujarat` `Place`).
- **Local stack note:** Existing local API process on port `8081` (`PID 39301`) returned `200 /health`; Next.js runs on `http://localhost:8080` via `pnpm dev:local start`. Live production data and Search Console were not accessed.

## Logo follow-up

A null logo renders nothing. The URL implementation hides an image after a load failure (including pre-hydration SSR 404s via ref callback), sets `referrerPolicy="no-referrer"` on external HTTPS URLs, and rejects HTTP, credentials, IPv4/IPv6 literals, and trailing-dot local hostnames (`.localhost`, `.local`, `.internal`, `.test`). Remaining limits: hostname validation cannot prove public DNS resolution, `components/layout/record-share-image.tsx` only handles local `/job-logos/` files, `docs/SEO_DISCOVERY_HANDOFF.md` still notes `/job-logos/`-only validation, and the supplied Gujarat external URL preview remains deferred. Existing broken local paths need correction through normal API data updates. No uploads or new bundled assets are planned.

## Remaining work (next stages)

- Category-by-category title review (Stage 4): HPPSC (42 vs 52 posts), AFCAT truncated stored `seoTitle` (watch `autoCheckEnabled`), SSC MTS FRTA missing “Result” and `WRITTEN_EXAM` stage label, and any related FRTA source comparison. Confirm deployed revision and field-preservation behavior before any authorized production write.
- Optional small follow-up on `normalizeJobLocations` if real records show multi-level comma chains (`['Ahmedabad, Gujarat', 'Gujarat, India', 'India']`) or inconsistent comma spacing (`'Ahmedabad,Gujarat'`).
- Check raw collection dates and any remaining Stage 2 artifacts against live local fixtures.
- Stage 5 measurement once a Search Console export is available.
