# Indexing fix plan

Written 2 January 2027 on branch `feat/indexing-fixes`. Status: **waiting for
Hemant's approval. No code has been changed.**

## Why

Search Console, data to 28 December 2026: 32 pages indexed, 748 "Discovered -
currently not indexed", 428 "Crawled - currently not indexed". The sitemap had
1,116 URLs on 2 January.

Found by crawling the live site (Claude) and checking the code (Codex):

- Exam updates: each tab shows 20 notices and no next page. About 165 of 205
  are not in those lists.
- Corporate jobs: the first page filters by the visitor's guessed country.
  Google mostly crawls from the US, so it likely sees mainly US jobs.
- Job hubs: about 50 are not linked from the directory pages.
- Job pages are all linked, but some are about 65 list pages deep.
- Paper pages have little text of their own.
- At least one notice exists twice (UIIC AO mains result).

A young domain is also part of the cause. Code cannot fix that.

## Goal, limit, proof, stop

- **Goal:** every page we want indexed is reachable by ordinary links, appears
  once, and has something of its own.
- **Limit:** no new dependency, no redesign, no AdSense slot changes. No change
  to the live database without Hemant's approval.
- **Proof:** the link check (task E) finds no sitemap page without a link.
  Search Console numbers are compared weekly; no date is promised.
- **Stop:** one pull request to `main`, not merged or deployed without approval.

## What large sites do

| Practice                                                     | Seen in                                | For us                  |
| ------------------------------------------------------------ | -------------------------------------- | ----------------------- |
| Every list page has its own `?page=n` address and `<a href>` | [Google pagination guide][1]           | Exam updates lacks this |
| Endless scroll sits on top of those links                    | [Google][1]; Discourse has a next link | Jobs already does this  |
| Each page is its own canonical, not page 1                   | [Google][1]                            | Apply to new pages      |
| Menu to category, category to every item                     | [Google site structure][2]             | Link hubs               |
| Search and filter addresses are kept out of crawling         | GitHub and dev.to `robots.txt`         | Mostly done             |
| Sitemap holds wanted pages, with true `lastmod`              | [Google sitemaps][3]                   | Drop thin pages         |

[1]: https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading
[2]: https://developers.google.com/search/docs/specialty/ecommerce/help-google-understand-your-ecommerce-site-structure
[3]: https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps

## Tasks

Each task owns its files. Do not edit another task's files.

| Task | Work                                                                   | Files it owns                                                                                                           | Coder           | Reviewer      |
| ---- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------- | ------------- |
| E    | Link check script: sitemap URLs with no link. Run first for a baseline | new file in `scripts/`                                                                                                  | DeepSeek Flash  | Claude        |
| A    | Exam update pages with Next links, older notices included, auto-load   | `app/exam-updates/page.tsx`, `components/exam-updates/`, `src/lib/exam-updates-public.ts`, `src/routes/exam-updates.ts` | Gemini Hydrogen | GPT-6.2 Sol   |
| B    | Footer links, hub links, page-number shortcuts, corporate first page   | `components/layout/footer.tsx`, `components/jobs/`, `app/corporate/`, `components/corporate/`                           | Claude Sonnet   | GPT-6.1 Terra |
| C    | List duplicate notices. Report only; Hemant approves each merge        | none (writes `docs/INDEXING_DUPLICATES.md`)                                                                             | Gemini Carbon   | Claude        |
| D    | Decide which paper pages are thin; leave them out of the sitemap       | `app/sitemap.ts`, `lib/seo-registry.ts`, `app/papers/`                                                                  | GPT-6.2 Sol     | Claude        |

E, A, B and C can run at the same time. D waits for decision 2 below. Adding
real text to paper pages is a later step.

## Rules for every task

- Follow `AGENTS.md`, `docs/agents/SEO_FEATURE_RULES.md` and
  `docs/SEO_ARCHITECTURE.md`.
- Branch from `feat/indexing-fixes` in your own worktree. Do not push to `main`.
- Reuse what exists. Jobs already has auto-load with page addresses in
  `components/jobs/jobs-archive-load-more.tsx`.
- The website reads the live backend API. A new API parameter must work when the
  backend is still old, and the backend is deployed first.
- Run the related tests, typecheck and Prettier before handing back.

## Decisions for Hemant

1. **Corporate first page:** show all countries by default, and let people pick
   theirs? Recommended: yes.
2. **Thin paper pages:** leave pages with only a PDF out of the sitemap until
   they have our own text? Recommended: yes.
3. **Duplicates:** approve each merge from task C's list.

## Update, 2 January 2027

- **Task D is dropped.** Paper pages keep their place in the sitemap. Of 108 on
  the live site, 62 show the linked job and 71 list other papers of the exam; 23
  show neither and are the ones to improve later.
- **Owner rules for all tasks:** reuse first, the fewest changes, tests updated
  with the code, files in the folder where a reader would look for them.
- **One slot per campaign per page** (all Hodivo ad slots): feeds now repeat ad
  slots, and each extra slot would bill another view. Later slots show the
  "Advertise" promo. A slot that reloads on the same page also shows the promo. The list resets
  when a slot on another page loads.
