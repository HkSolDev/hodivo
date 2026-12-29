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

## Still open

Not changed yet, and each needs the owner's go-ahead.

2. A paper page shows an internal note about a "Testbook CDN copy", which also
   suggests the PDF is another site's copy.
3. Paper pages carry little text of their own (median about 99 words).
4. Some job listing pages are empty or nearly empty (`/jobs/assam` and
   `/jobs/telangana` had 0 open jobs).

Exam update and corporate job pages were also light; we have not decided on them.

Do not request the AdSense review until the open problems are decided.
