# AdSense review: problems and decisions

Why we changed things for the AdSense review, one problem at a time. Add to
this file in the same commit as each fix.

## The rejection (seen 2026-12-29)

AdSense marked `hodivo.app` as "Needs attention: Low-value content". Google does
not name the failing pages, so the causes below are our inference from the live
site, not something Google confirmed.

We sampled pages from the live sitemap (1,384 URLs) and counted each page's own
words, ignoring lines repeated on other sampled pages.

## How we work on it

The owner's rule: fix one problem at a time, change only what that problem
needs, and write down why.

## Problem 1: mock test set pages are almost empty (fixed in code)

- **Seen:** 159 set pages in the sitemap, median about 31 own words.
- **Cause:** every set page asks for sign-in. A signed-out visitor, including
  Google, gets a title, a question count and a sign-in button. The old rule
  listed every full paper and every set with 5 or more questions.
- **Decision (owner, 2026-12-29):** pages that need sign-in are not offered to
  Google. All set pages are `noindex, follow` and left out of the sitemap.
- **Unchanged:** the pages still work for visitors. `/mock-tests` and each exam
  page stay indexed.
- **Cost:** search traffic that reaches set pages today will stop.
- **To reverse:** list a set page again only when a signed-out visitor can read
  real content on it, such as the questions.
- **Code:** `evaluateMockTestSetEligibility()` in `lib/seo-registry.ts`.

Left as is on purpose, to keep the change small (raised in review):

- IndexNow is still told about a set page when it is published. The engine then
  reads `noindex`. Google, which runs AdSense, does not use IndexNow.
- `app/sitemap.ts` still reads each exam's set list, although no set is listed
  now. It can be removed later as a cleanup.

## Paper pages that need sign-in (fixed in code)

- **Seen:** one paper PDF per exam opens without sign-in. Every other paper
  page asks for it.
- **Decision (owner, 2026-12-29):** only the open paper of each exam is indexed
  and listed in the sitemap. The others are `noindex, follow`.
- **Unchanged:** `/papers` and the exam pages stay indexed and still list and
  link every paper. The PDFs work as before.
- **Cost:** search traffic for a particular year or shift will stop.
- **Watch:** the open paper is the first in the exam page's order, so adding a
  newer paper moves it.
- **Not considered separately:** some hidden pages show sample questions
  without sign-in.
- **Left as is:** IndexNow is still told about every paper page.
- **Code:** `openPaperSlug()` in `components/papers/paper-hub-order.ts`.

## Sign-in decides who reads a paper (fixed in code)

- **Seen:** the sign-in button only hid the viewer. The page still carried the
  PDF's address, which anyone could open.
- **Decision (owner, 2026-12-29):** sign-in really controls reading, with a rate
  limit, for stored and third-party files alike.
- **Change:** except for each exam's open paper, the page carries no file
  address. `/api/papers/official-pdf` asks for sign-in, then streams a
  third-party file, or names the CDN address of a stored one so it does not use
  our server's bandwidth. Those pages lose their "Open official source" link.
  How it works and why: [PAPER_PDF_ACCESS.md](PAPER_PDF_ACCESS.md).
- **Still open:** a `files.hodivo.app` address that someone already has opens
  without sign-in (a Cloudflare Worker would close this). The public papers API
  still returns file addresses.

## Still open

Not changed yet, and each needs the owner's go-ahead.

2. Third-party PDFs on paper pages. The wording was removed on 2026-12-29; the
   files stay by the owner's decision.
3. Paper pages carry little text of their own (median about 99 words).
4. Some job listing pages are empty or nearly empty (`/jobs/assam` and
   `/jobs/telangana` had 0 open jobs).

Exam update and corporate job pages were also light; we have not decided on them.

Do not request the AdSense review until the open problems are decided.

## Problem 2: what the check found (before the change)

All 334 paper records, read from the public API.

- **Notes:** 82 pages show wording such as "Third-Party Testbook CDN" or "Direct
  CDN PDF" in the title, the stage line or the sample questions. The text is in
  the stored paper data, not in the code.
- **Where question paper previews load from** (answer keys not counted here):

| Source                                           | Pages |
| ------------------------------------------------ | ----- |
| Our storage, `files.hodivo.app`                  | 109   |
| Our server fetches it from a non-government site | 173   |
| Our server fetches it from a government site     | 26    |
| No PDF                                           | 26    |

- "Government" means a `.gov.in`, `.nic.in`, `.res.in`, `.ac.in` or `.gov` host.
- 14 previews come from Testbook. 27 of the 109 stored copies list a
  non-government site as their source.
- **How it works:** `withSignedPaperReaderUrls()` in
  `components/papers/paper-pdf-proxy.ts` sends outside PDFs through
  `/api/papers/official-pdf`, so our server downloads and passes them on. If
  that fails, `pdf-canvas-viewer.tsx` can retry the outside link directly from
  the browser, and "Open official source" also links straight to it.

### Decision (owner, 2026-12-29)

- PDFs and previews keep working exactly as they do now.
- Visible wording that says where a PDF came from is removed. The before and
  after list is in [PAPER_WORDING_CLEANUP.md](PAPER_WORDING_CLEANUP.md).
  Applied to the live site on 2026-12-29 through `POST /api/admin/import-papers`:
  90 papers updated, 334 papers before and after, no other public field changed.
- The "Open official source" link and "Official source" label are removed from
  the preview, so visitors stay on Hodivo (`pdf-canvas-viewer.tsx`). This is in
  code and needs a deploy.
- Raised with the owner: this hides the wording only. It does not give the right
  to serve another site's file, and without the labels a visitor may take these
  copies for official ones.
- Still visible: some page addresses name a source.

## Problem 3: thin paper pages (proposals, not decided)

From a read-only study. Each uses only stored facts.

1. On each paper page, list up to 6 other papers from the same exam.
2. On each exam hub, a by-year table of papers, languages, questions, time and marks.
3. On paper pages linked to a job, show that job's stored facts and a link to it.

## Empty job listing pages were indexable (2026-12-29)

**Problem.** `/jobs/assam` and `/jobs/telangana` showed "0 open jobs" but said
`index, follow` and could be listed in the sitemap.

**Reason.** Three places searched differently. The visible list sent the state
as keyword and as state filter. The robots tag sent only the keyword, so a job
that merely mentions the state in its education text counted. The sitemap used
its own matcher in code. A list that failed to load also counted as 0.

**Decision.** `hubListFilters` in `components/jobs/job-hubs.ts` is the one
search for the page, the robots tag and the sitemap. The sitemap asks the API
for each hub's count (one small request per hub, cached for an hour). At 0 the
page is `noindex, follow` and left out of the sitemap, and it returns by itself
when a job arrives. A failed list adds no `noindex`; a failed count fails the
whole sitemap, like its other sources. What visitors see did not change.

## Two preparation pages were little more than links (2026-12-29)

**Problem.** `/corporate/prepare` and `/prepare/government` had about 47 and 19
words outside the menus.

**Reason.** Each showed a heading, one short line and a list of links.

**Change.** A short introduction under each heading says what the page offers,
who it is for and how to use it. The counts and exam names come from the data
the page already loads. Videos, practice and papers are promised only as
"some courses", because not every course has them. Indexing and the sitemap are
unchanged.

## Site review after the fixes (2026-12-29)

**Why.** To check the whole site before asking Google to review it again. Google
did not say why it rejected the site, so this is our judgement, with a second
opinion from another AI model.

**Passed.** Policy pages exist, `ads.txt` is correct, crawlers can open the site.
178 of 994 sitemap pages sampled and 150 internal links checked: no errors or
duplicate titles.

**Open, most important first. None is decided.**

1. Open paper pages show PDFs with little of our own text. Of 101, the recorded
   source is non-government for 57, government or university for 31, none for 13.
2. Recommendation cards outweigh the content on short paper pages.
3. Job pages are summaries; they need something of our own.
4. `/prepare/government` still showed very little text on the live site.
5. The privacy page does not mention IP addresses or web beacons for ads.
6. No certified consent banner for Europe and UK found in the code; check
   AdSense "Privacy & messaging".
7. If Auto ads is on, exclude sign-in, typing and policy pages.

The job dates and structured data added the same day help search engines. They
are not expected to fix the "low-value content" rejection on their own.

## Search descriptions and privacy wording (2026-12-29)

- **Preparation pages:** every description promised practice and previous year
  papers, though most courses have neither. It is now built from what the course
  holds (`lib/prep/description.ts`), so new courses stay accurate.
- **Privacy page:** Google asks publishers to say that ad partners may use IP
  addresses and web beacons. Both are now named.

## Paper pages put the job first (2026-12-29)

**Problem.** A paper page was a title, a PDF and then ads and recommendation
cards. The PDF is not our writing, so the page offered little of its own.

**Reason.** What we know about the paper was split around the PDF, and the
linked job sat at the bottom, below the ad and the recommendation card.

**Change.** In order: the linked job with its last date (an open one first,
otherwise marked closed), official cutoffs from that job when it has them, the
paper, "About this paper" from stored fields only, up to 6 other papers of the
exam, and mock tests or a preparation course filed under the same exam. Ads,
recommendation and community blocks stay, below all of it. Sign-in, indexing
and the sitemap are unchanged.
