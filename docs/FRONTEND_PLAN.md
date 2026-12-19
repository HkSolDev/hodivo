# Aptus frontend plan

Updated: 19 December 2026

## Default public frontend

The Next.js homepage opens on **All jobs**, with **List** layout and **Latest**
sorting by default. Visitors can search, filter by state or qualification, change
the sort, and switch to **Cards** without signing in.

- The homepage renders the first 10 jobs on the server and automatically
  fetches the next batch as visitors reach the end of the loaded results.
  **Browse by page** provides ordinary links to neighboring pages.
- The open directory at `/jobs` appends one batch automatically, then offers
  **Load more**. The closed archive and category hubs retain page navigation.
- **Site links ↓**, below the homepage job count, pauses automatic loading and
  jumps to the footer. **Back to top** appears after scrolling about one viewport.
- Direct paginated URLs render jobs and adjacent page links without JavaScript.
  Unfiltered paginated URLs have their own canonicals. The footer and its
  navigation links are included in the initial HTML.

See the [infinite scroll handoff](agent-progress/jobs-infinite-scroll.md) for
local verification and the Search Console checks to run after rollout.

## Public page ads

### Current implementation

- Start with responsive display ads between entries in the homepage Jobs,
  Results, and Admit Cards columns. Reuse the existing spacing and cap of three
  slots per column. A slot appears only when the feed has enough entries.
  [Homepage feed](../components/jobs/home-overview-feed.tsx) ·
  [Placement rules](../components/jobs/ad-placement-preview-plan.ts)
- The shared `AdSenseDisplayAd` client component accepts a Google slot ID, loads
  the shared script through Next.js, and queues one request per mounted ad.
  The homepage feed uses slot `9452328382`. The before-footer placement below
  the three overview columns uses slot `1717629396` for separate reporting.
  The script and site verification
  metadata share publisher ID `ca-pub-5030362193091967`.
  [Display component](../components/ads/adsense-display-ad.tsx) ·
  [Publisher configuration](../components/ads/adsense.ts) ·
  [ads.txt](../public/ads.txt)
- Open [the local homepage preview](http://localhost:8080/?previewAd=1) on the
  development stack to see placeholders. Scroll within each column to see
  later feed placements, or scroll below the columns to see the before-footer
  placement. Google requests are enabled after hydration on
  `hodivo.app` in production. Live Google serving and fill are unverified.

- Open Jobs uses responsive unit `2515384942` after the fourth and tenth
  listings when there are enough results, with the same renderer as the
  homepage. Each slot spans the grid. The existing study recommendations keep
  their own slots. [Open Jobs preview](http://localhost:8080/jobs?previewAd=1)

- Closed Jobs uses responsive unit `6556215078` in the same grid positions
  after the fourth and tenth listings when enough entries are available.
  [Closed Jobs preview](http://localhost:8080/jobs/closed?previewAd=1)

- Results uses responsive unit `2033003366` and Admit Cards uses
  `4467595010` for separate reporting. The server chooses the unit for the
  active tab and uses the existing feed positions, starting after the eighth
  entry. The browser requests the ad from Google on the production hostname.
  The exam-updates feed pre-footer still uses a local preview.
  [Results preview](http://localhost:8080/exam-updates?tab=results&previewAd=1) ·
  [Admit Cards preview](http://localhost:8080/exam-updates?tab=admit-cards&previewAd=1)

- Job Detail uses responsive unit `7623407248` once per viewport. At 1050 px
  and above, it appears below Job at a Glance when that panel exists.
  Otherwise it appears after How to apply. The bottom slot is a local preview.

- Published Result Detail and Admit Card Detail pages use responsive units
  `7192996555` and `2196654899`, respectively. Both slots appear before Recommended
  Open Jobs and below any affiliate card. City Update details use local previews.

- Prepare File uses responsive unit `8907046245` below the tool and community
  prompt, before the footer. Its desktop sidebar remains a local preview.
- Papers share responsive unit `8570491556`. The catalogue shows one slot below
  the unfiltered exam list. Hubs show one slot after the sixth paper in unfiltered
  lists of six or more. Paper Detail shows one below the PDF reader, before the
  community links and sample questions.

- Mock Test exam pages use responsive unit `3781520101` between Previous-year
  Practice Sets and Practice by Section & Topic. Practice sets and active timed
  or untimed attempts do not mount an ad.

### Direct advertising plan

#### Advertiser flow

1. Open `/advertise` to see samples in context. Sign in to open
   `/advertise/new`, add an image or text ad and its destination URL, and preview
   the creative at each card size.
2. Submit the creative for review. After approval, choose a prepaid budget and
   see the estimated delivery before paying through Razorpay.
3. Queue the approved campaign after the server verifies payment. Show its
   status in the advertiser dashboard as **In review**, **Ready to pay**,
   **Queued**, **Running**, or **Balance spent**. Campaign delivery has no fixed
   expiry.
4. Show the original budget, amount spent, remaining balance, qualified views,
   and qualified clicks in the dashboard.

#### Draft saving plan

- Preview edits and images stay in the browser until the advertiser selects
  **Save draft**. Save one creative per campaign, with one destination link and
  artwork variants for the selected card sizes. Use the signed-in account as
  the owner.
- Show saved drafts in **My ads** with a **Continue editing** action and the
  expiry date. Proposed rule: expire a draft seven days after its last successful
  save. Opening or previewing a draft does not extend that date.
- Store draft details and ownership in PostgreSQL and compressed artwork in
  private object storage. When a draft expires, block access and remove its
  artwork through retryable cleanup. Submission for review ends the draft
  expiry countdown. Cleanup must recheck expiry and status before deleting
  anything so it cannot remove artwork from an ad submitted for review.

#### Frontend structure for the first slice

**19 December 2026 — Creative editor decision.** Desktop keeps the editor on
the left and places size choices directly below the preview on the right.
Tablet and mobile keep the form, size choices, and preview in a single stack.
Size choices describe artwork formats. Page and audience targeting are a
separate product decision. One preview renderer uses matching artwork first
and labels the source when it crops artwork from another size. Text ads work
without artwork.

The Next.js page owns the shell and noindex metadata. The editor client
component owns form state and temporary image URLs. The route loading skeleton
uses the same responsive layout. This slice previews locally in the browser.
Storage, submission, and delivery are later stages.

Hydrogen implemented the editor. Helium reviewed the design requirements, and
the UX reviewer recommended grouping the desktop size choices with the preview.

- Use the existing Hodivo header, footer, theme tokens, and page spacing. Open
  with **Advertise on Hodivo**, a short explanation of where ads appear, and one
  clearly labeled sample in context. Show fictional results around the feed ad,
  a fictional job beside the detail ad, and sample paper cards above the
  before-footer ad. Use placement-specific artwork for the job-detail card
  and wide Papers strip from tablet up, with compact horizontal artwork on
  phones.
- Keep `app/advertise/page.tsx` a Next.js Server Component. It renders the
  heading, explanation, sample, and preview labels in the initial HTML. Use CSS
  to size the sample frame and reserve its space. The shared sign-in dialog
  and its create-ad link handle client interaction. Set route
  metadata with the existing helper and declare its discovery policy in the
  SEO registry before release.

**19 December 2026 — Public gallery redesign.** Desktop shows exam results
and job details side by side, with Papers across the full width. Tablet stacks
the three examples and keeps the job ad beside the example job. On phones the
job ad follows **How to apply**, and **Create an ad** spans the content width.
The samples use local artwork sized to its frame. The UX agent implemented the
gallery and Helium reviewed the patch. The review surfaced a breakpoint gap
and duplicate artwork sources, which were fixed before commit. Focused tests,
ESLint, and Chromium checks at 320, 390, 768, and 1280 px cover the gallery
layout, artwork loading, and signed-out sign-in dialog.
- Reuse the existing placement layout and style tokens. Keep a single sample
  rendering path across widths and use fixture content around it. The existing
  `DisplayAdPlacement` can mount AdSense, so the advertiser preview should use
  the presentation styles and a static fixture. Use semantic links and buttons
  with the shared `.button` styles. Extract shared markup only when two real
  callers need it.
- When advertisers preview their own creative, scope `'use client'` to the
  editor that reads the selected image and updates the preview. Keep form state
  there and reuse the same preview presentation. The server owns session and
  ownership checks, input validation, and review submission when those ship.
- Verify at 375, 768, and 1280 px in both themes. Check that the sample and
  placement explanation work with JavaScript disabled, that controls have
  visible keyboard focus, and that preview frames fit without horizontal page
  scrolling. Check the route's JavaScript and network requests in a production
  build on the isolated local stack. Previewing must send zero ad requests
  and zero billing events.

#### Pilot pricing and counting

Charge **₹0.01 per qualified view** and **₹0.50 per qualified click** from one
prepaid balance. Show **“₹1 gets up to 100 views or 2 clicks. Views and clicks
share your ₹1 balance.”** Mixed delivery draws from the same balance. A
qualified click on a billed view adds ₹0.49, for a total of ₹0.50 for that
interaction. The dashboard records the qualified view and click separately.

Count a view when the rendered ad comes into view. Each eligible placement can
record its own view. Count qualified clicks that redirect to the advertiser's
destination, and exclude previews, bot traffic, and repeat clicks from billing.
Idempotency prevents a retried event from charging twice. Detect repeat clicks
with distinct event IDs separately. Record charges and deduct the balance
atomically so retries and simultaneous events cannot overspend it.

#### Placement and delivery

Advertisers choose the destination URL. Hodivo chooses where the ad appears
across the existing eligible placements. For each slot, the server picks one
approved, funded campaign with a compatible creative. Start with equal odds
among eligible campaigns. Use Google when no direct campaign qualifies and
AdSense is enabled. Keep this selection outside cached page HTML so rotation
can vary across visits. Keep practice sets and active mock-test attempts ad-free.

#### Implementation order and open decisions

1. Build the advertiser page and responsive sample previews. Review them
   locally before adding the creative editor and review submission.
2. Measure visible inventory in one placement and verify the counting rules.
3. Add the campaign dashboard and Razorpay checkout after creative approval.
   Verify ₹1 checkout and confirm the pilot rates before publishing the offer.
4. Enable direct delivery in an existing placement, verify balance deductions
   and rotation, then expand to the other eligible placements.

Before taking payments, decide what happens to unused funds on cancellation
and confirm the rule for a balance that can still pay for views but cannot
cover a click. The proposed behavior is to keep serving eligible views and
record the click as unbilled while allowing the redirect.

## Original frontend plan and migration notes

## Direction

### Product decision: public browsing first

Confirmed by the developer on 3 October 2026:

- Anyone can browse saved job notifications without signing in or entering
  personal details. The home page must offer useful jobs immediately.
- Signing in and completing a profile is optional. It adds personalized,
  deterministic eligibility matches; it does not unlock the public catalogue.
- Signed-in users can still browse all jobs and switch to suitable matches.
- Keep manual-verification results distinct from confirmed rule comparisons.
  Missing eligibility data must never become a guessed recommendation.

The differentiator is a useful public job catalogue plus profile-based matching,
not a form/login wall before users can discover jobs.

Public browsing is now implemented before the profile form, with paginated
server-rendered cards and `/jobs/<id>` detail pages. Login/account ownership
is still not implemented by the browser's saved-profile checkbox or by an
API-returned user ID.

### Next implementation slices

1. Added `GET /api/jobs` on `codex/public-jobs-auth`; see
   [PUBLIC_JOBS_API.md](PUBLIC_JOBS_API.md) for its contract and live-test limit.
   This read-only, paginated endpoint is backed by PostgreSQL. Return
   public notification data only; never include profiles or internal pipeline
   credentials. Display all saved notifications with clear dates/status when
   available, not an invented claim that every notice is still accepting forms.
2. Added public browsing as the default view, reusing card/styles, with native
   page navigation and empty/server-error states. Only six posts are read per
   page. Search/filtering is not implemented yet. No profile is required.
3. Add real authentication and server-verified profile ownership before
   account-based recommendations. Keep All jobs and My matches available
   together; public browsing must continue working when signed out.
4. Optimize the matching query separately, keeping existing deterministic
   eligibility checks and uncertainty handling intact.

Use semantic HTML, CSS, and vanilla TypeScript for the first production UI.
TypeScript builds into ordinary JavaScript before deployment, not per request.
Keep the existing Node.js/TypeScript server and JSON APIs. Do not add a UI
framework or HTMX unless the product develops a concrete need for it.

The Grok concept is visual inspiration, not production data or a feature list.
The current user flow is the profile form, a match request, and match/manual
review results. Preserve existing local changes and backend behavior while
reorganizing the frontend.

## Implemented file layout

```text
public/
  index.html         # page shell; Node inserts the sections below
  parts/
    profile.html     # profile form
    results.html     # result states and containers
    templates.html   # reusable education row and job card
  css/
    tokens.css       # colors, typography, spacing
    base.css         # shared HTML styles and keyboard focus
    layout.css       # page structure and responsive rules
    components.css   # form controls, cards, notices, result states
  js/                # generated files, not edited or committed
frontend/
  app.ts             # connect form, storage, API, and results
  education.ts       # add/remove education rows and validate duplicates
  api.ts             # HTTP requests and response checks
  results.ts         # loading, empty, matches, and manual-review states
  job-card.ts        # reusable card and explanation button
  profile-storage.ts # opt-in browser storage; restore older profiles
  types.ts           # shared browser data shapes
  dom.ts             # find nodes and clone native HTML templates
src/lib/
  render-home.ts     # assemble HTML sections on the server
  static.ts          # serve only the page and permitted CSS/JS files
```

## Run and reading order

- `pnpm serve`: build browser JavaScript, then start the existing backend.
- `pnpm dev:web`: rebuild browser code as you edit; keep the server running
  in a second terminal and refresh the browser.
- `pnpm test:web`: run isolated browser tests with intercepted API responses;
  these tests do not save dummy profiles/jobs to the database.

Start with `frontend/app.ts`: follow form submission into `api.ts`, then
`results.ts` and `job-card.ts`. Read `public/parts/profile.html` beside the
form code. For visual changes, start with `tokens.css`, then `layout.css`.
Edit TypeScript sources, never generated `public/js` files. Open the app through
the running server, not a `file://` URL.

The UI uses the existing match/explain APIs. It does not change matching rules
or the current all-posts query. Cards only display fields returned by the API;
deadlines and PDF/apply links need backend response support before display.
“Read source notification” is not a claim that the link is an official PDF.
Profile storage in this browser is optional; the current match API still saves
profiles to the server database, which the form explicitly discloses.

The Node server must serve `/css/*` and `/js/*` as static assets before the
unknown-route response. Keep the HTML as the initial page; JavaScript enhances
the form and renders the API response. Do not paste all code into one HTML file.

## Delivery phases

### 1. Refactor and polish the existing flow

- Split the current page into the files above without changing its behavior.
- Keep `POST /api/match` and `POST /api/explain` payloads/responses compatible.
- Support loading, validation, network/server error, empty, matches, and manual
  review states.
- Use real API results only; never ship illustrative prototype jobs as live.
- Make source links, application deadlines, and “needs manual verification”
  easy to notice. Never present a partial rule check as guaranteed eligibility.
- Check mobile layout, keyboard/focus, readable contrast, and reduced motion.

### 2. Add public notice pages for search engines

When there is a real need for search traffic, add a stable URL per public job,
for example `/jobs/<stable-id-or-slug>`. The Node server should load that
notice from PostgreSQL and return complete HTML containing its title, details,
dates, source link, and metadata in the initial response. Add crawlable links
and a sitemap. Keep profiles and personalized match results out of indexing.

This requires a public GET route and a deliberate stable URL strategy; the
current server does not provide those yet. Client-rendered content alone is
not the same as server-rendered SEO pages.

### 3. Test with one real user, then iterate

Deploy only after internal endpoints are protected and personal profile data
has an appropriate privacy/retention plan. Start with one trusted tester and
real notices. Observe whether they can understand a result, verify it against
the official source, and spot when manual checking is needed. Fix correctness
and trust problems before adding chat, saved jobs, comparison, or notifications.

## Review rule for generated UI code

Before integrating an AI-generated proposal, check that it does not overwrite
unrelated working changes, invent API endpoints or job data, expose personal
profiles publicly, or claim eligibility beyond the current deterministic
checks. Run the app and tests after each small integration slice.
