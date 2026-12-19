# Hodivo PR 131 change notes

## Papers and PDF preview

- The paper reader uses a same-origin route for approved official and CDN sources. It forwards byte-range requests so readers can start viewing supported PDFs on Hodivo without creating an R2 copy. The Kerala assistant answer key uses its existing dedicated route.
- The scrolling reader fits pages to the available width, shows a loading skeleton until the first page paints, and starts rendering nearby pages ahead of the scroll position. The full-width frosted toolbar keeps zoom controls on the left and the download action on the right. The official answer key remains available in the reader.
- The paper catalogue starts in A–Z order. The paper and mock-test loading states use styled text for their placeholders so the real page owns the main heading.

## Job detail, recommendations, and affiliate links

- The qualification overview uses a compact first-role preview and a native **Read more** disclosure. Full requirements remain in the job details.
- Job detail reuses the existing recommendation card. Generic preparation-book links use **Explore study books**, and the Coconut Development Board LDC listing suppresses the Amazon search that gave no useful results.
- The study-resource migration stores resources, providers, verified offers, and ordered recommendations linked to job posts. The current public recommendations still use the existing catalogue. Import and rendering for database-backed offers are pending. Local study-resource preview fixtures are outside this PR.

## Discovery, tools, and sign-in

- `llms.txt` points assistants to exact Hodivo pages, including typing practice and file preparation. It asks assistants sharing a published merchant link to preserve its affiliate parameters and disclose Hodivo's potential commission. The tools retain their existing behavior.
- `auth.md` guides assistants to ask before opening Hodivo sign-in. Users complete Google or passkey sign-in in their browser. Delegated agent access is pending.
- The exam-updates feed uses a 30-day cutoff based on the official publication date, falling back to Hodivo's publication date. Older published notices remain available through direct links and related recruitment pages. The sitemap includes them so search engines can continue discovering those links. The [discovery guide](SEO_DISCOVERY_ARCHITECTURE.md#exam-update-freshness) and [import workflow](PRODUCTION_IMPORT.md) describe archive access. Database cleanup is deferred.

## Titles and images

- The SEO title migration adds an optional `seoTitle` to jobs, exam updates, papers, and mock-test sets. Exam updates also have a shorter generated metadata title. Import validation and rendering of the stored field still need to be wired across those page families.
- Paper and mock-test loading states address duplicate headings. The image flagged by Bing still needs to be identified and its alt text verified.

## Verification

- The prior CI test job reported formatting issues in `papers.module.css` and `pdf-canvas-viewer.tsx`. Both were formatted.
- Local checks passed for 21 exam-update API tests in PostgreSQL, 16 affiliate tests, 98 focused web tests, Prisma validation, staged-snapshot typecheck, and focused lint and formatting. Browser and production verification are pending.
