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
  The homepage feed columns carry only Hodivo Direct slots for now (see
  [ad serving plan](AD_SERVING_AND_DISPLAY_PLAN.md)). The before-footer placement
  below the three overview columns uses slot `1717629396`.
  The script and site verification
  metadata share publisher ID `ca-pub-5030362193091967`.
  [Display component](../components/ads/adsense-display-ad.tsx) ·
  [Publisher configuration](../components/ads/adsense.ts) ·
  [ads.txt](../public/ads.txt)
- Open [the local homepage](http://localhost:8080/) on the development stack to
  see the placement previews and their **Preview your ad** links. Add
  `?previewAd=0` to hide local placements. Scroll within each column to see
  later feed placements, or scroll below the columns to see the before-footer
  placement. Google requests are enabled after hydration on
  `hodivo.app` in production. The link appears in the AdSense renderer when
  Google reports the slot as `unfilled`. Live Google serving and fill are unverified.
- The Hodivo promotion links to `/advertise` with **Preview your ad**. Compact
  feeds use **Your ad could appear here**, sidebars use **Reach exam aspirants**,
  and wide placements ask **Have something exam aspirants would find useful?**
  Inline placements switch at a container width of 32rem. The local preview
  shows the promotion directly. The promotion links to the editor preview flow.

- Open Jobs uses responsive unit `2515384942` after the fourth and ninth
  listings when there are enough results, with the same renderer as the
  homepage. Each slot spans the grid. The existing study recommendations keep
  their own slots. [Open Jobs preview](http://localhost:8080/jobs?previewAd=1)

- Closed Jobs uses responsive unit `6556215078` in the same grid positions
  after the fourth and ninth listings when enough entries are available.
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

- Mock Tests uses responsive unit `3781520101` below the main exam catalogue
  and between Previous-year Practice Sets and Practice by Section & Topic on
  exam pages. Practice sets and active timed or untimed attempts do not mount
  an ad.

### Direct advertising plan

#### Advertiser flow

1. Open `/advertise` to see samples in context. Sign in to open
   `/advertise/new`, add an image or text ad and its destination URL, and preview
   the creative at each card size.
2. Select **Save draft for later** to stay in the editor, or **Continue** to
   save the creative and open **Campaign budget**. Neither action submits the
   ad for review. **My ads** lets the owner reopen saved drafts.
3. Enter a budget of at least ₹1.00 with up to two decimal places. The budget
   screen shows both delivery limits from one balance. At ₹1.00 the separate
   limits are 100 views or 2 clicks. One possible mix is 51 views, including
   the clicked view, and 1 click. Actual delivery can vary.
4. **Continue to payment** validates and saves the campaign locally before
   opening the payment summary. **My ads** shows the saved amount and
   **Awaiting payment** status. **Back to budget** and **Back to ad** preserve
   the current input while the editor is open. The summary has no charge action.

#### Local draft implementation

- Sign in to save one text or image creative with an HTTPS destination and
  selected sizes. Image artwork is compressed as JPEG. The private draft ID
  goes into the editor URL after saving. The API scopes draft records and
  artwork to the signed-in owner.
- Draft metadata and ownership live in PostgreSQL, including the headline,
  description, business name, destination URL, and selected sizes. The editor
  previews a newly selected image in the browser. **Save draft for later** and
  **Continue** both persist image artwork through the API. In an R2-configured
  environment, artwork goes to a private bucket and the owner reopens it through
  the existing draft API. The default isolated local stack uses temporary files.
- Drafts expire seven days after the last successful save. Opening a draft
  leaves its expiry unchanged. Listing **My ads** attempts cleanup of expired
  artwork in limited batches, with retries on later visits.
- Saving a draft marks the account as an advertiser for navigation. The profile
  and account menu share the advertiser-only **My ads** link. The public
  advertiser entry point remains available for first-time advertisers.
- The local API retains the prototype review endpoint and can show existing
  in-review records. The editor saves with PUT for both actions. The existing
  local advertiser gate still controls access.

#### Campaign budget implementation and verification

- `lib/advertise/campaign-budget.ts` owns integer-paise validation, rate
  constants, delivery limits, and INR formatting. The campaign component owns
  the form and summary. It reuses editor buttons, field styles, theme tokens,
  and heading focus behavior. Delivery tiles sit side by side on larger screens
  and stack on phones.
- Gemini Hydrogen reviewed the budget arithmetic and layout risks. Its initial
  mixed example added a separate view charge to the clicked impression. The
  coordinator checked the pricing rule below and kept the documented ₹0.50
  total for that interaction. Gemini Helium reviewed UI hierarchy, validating
  the amount, live announcements, and focus. Both provided suggested commit
  subjects. For the documentation handoff, Hydrogen drafted the implementation
  summary and Helium reviewed the release wording. The coordinator checked
  their notes against the code: cleanup is for expired drafts, the exact
  startup command includes `start`, and the Chrome layout checks used an
  isolated component rather than a signed-in session.
- Local checks covered budget arithmetic, invalid decimals, ad rendering,
  artwork encoding, TypeScript, and focused ESLint. Isolated Chrome checks
  covered 320, 390, 768, and 1280 px. The signed-in visual flow and screen-reader
  behavior remain unverified. Use `pnpm dev:local start` to start the stack for
  review.

#### Stage 3 local campaign persistence

- `POST /api/ad-campaigns` takes a draft UUID and integer `budgetPaise`. The
  server derives the owner from the session, validates the budget, and returns
  the saved amount. `GET /api/ad-campaigns` lists that owner's campaigns.
- An advertiser has one awaiting-payment campaign per source draft in this
  slice. Another submission keeps the campaign ID and its original creative
  snapshot, and updates the amount. Lock the amount and creative to the
  payment order when checkout is introduced.
- Campaigns make a separate artwork copy so draft expiry can't remove the
  snapshot. With private R2 configured, draft and campaign artwork use separate
  object prefixes. The browser continues using the existing advertiser API.
  This storage work does not activate campaigns in public placements.
- **Delete draft** in **My ads** confirms before expiring the owner's draft.
  The expired record prevents a stale editor from recreating it, and the
  existing list cleanup removes its draft artwork. The campaign snapshot
  and its artwork remain available independently.
- **My ads** shows the separate estimated view and click limits for an awaiting-
  payment campaign. To test the creative, reopen its draft and use the existing
  placement previews. Live view/click counts and pause/resume belong to funded
  delivery. Checkout, delivery, and production replica wiring are separate steps.

#### Local delivery simulation

Signed-in developers can open **My ads** in development and use **Local
campaign simulator**. The sample starts with a completed test payment and
₹1.00 in browser state. **Simulate view** spends ₹0.01. **Simulate click**
spends a further ₹0.49 on that view and counts the click separately. **Pause**
blocks both events, and **Resume** preserves counts and balance. Refresh to
reset. These controls only update the sample in the browser.

#### 20 December 2026 advertiser work log

- Closed this session at `842be4a` on `feat/adsense-placement-preview`. The
  commit contains local campaign persistence, independent artwork snapshots,
  draft deletion, and the browser-only delivery simulator. All 23 focused
  tests passed before the commit. Local checkout still ends at **Awaiting
  payment**. There was no push or deployment.
- Next session starts with the campaign reserve in Razorpay Test Mode. Keep
  the saved budget in integer paise. Store the Razorpay order against the
  campaign and freeze the budget for that order. After the server verifies a
  captured payment against the saved order, amount, and currency, record the
  payment and fund the campaign once in a database transaction.
- Stop the first reserve slice when **My ads** still shows **Funded ₹1.00 ·
  Spent ₹0.00 · Remaining ₹1.00** after a refresh and a replayed confirmation.
  Check that a cancelled checkout leaves the campaign awaiting payment.
  Persisted pause and resume, delivery charges, and refunds come later.

#### Campaign reserve handoff — Stage 4 local checkout

Work in the existing `aptus-adsense-preview` IDE checkout on
`feat/adsense-placement-preview`. The last pre-payment advertiser commit is
`842be4a`. Stage 1 is `d6bfe0d`, Stage 2 is `af186f7`, and Stage 3 is
`9633d75`. Stage 4 opens Razorpay Checkout in Test Mode.

##### Why the reserve is split into stages

| Stage             | Decision and reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Schema         | Keep one order reservation per campaign and separate rows for provider payment attempts. Each attempt can have its own provider ID and outcome. Storing the amount in integer paise gives later verification an exact amount to compare.                                                                                                                                                                                                                                                                  |
| 2. Reservation    | Lock the owner's campaign row for reservation and budget edits so two tabs share one frozen amount and one creation claim. Use the saved reservation UUID as the receipt so both tabs can look up the same provider order.                                                                                                                                                                                                                                                                                |
| 3. Provider order | Commit the reservation before contacting Razorpay so a slow provider call cannot keep the campaign row locked. The saved receipt lets Hodivo recover a lost response. Save the provider ID before Checkout opens so both tabs use it. A documented authentication rejection permits an explicit retry with the same receipt and frozen amount. The attempt number prevents a stale tab from retrying a newer rejection. An uncertain result remains in receipt lookup because an order may already exist. |
| 4. Checkout       | Open the popup from the browser after an explicit click. Have the server check the saved order and provider attempts immediately before the popup opens so a stale tab cannot rely on an earlier payment status. A popup callback or dismissal requests another read-only check. Payment verification and funding have their own stages.                                                                                                                                                                  |

**Stage 1 is complete locally.** [Prisma](../prisma/schema.prisma) has an
`AdCampaignPaymentOrder` with one reservation per campaign, a unique receipt,
an optional unique provider order ID, a frozen INR amount in integer paise,
and the last verified provider status. Its related
`AdCampaignPaymentAttempt` rows each keep a unique provider payment ID,
amount, and status. The campaign retains budget, funded, and spent amounts.
Remaining balance is funded minus spent.

- The [additive migration](../prisma/migrations/20261220120000_add_campaign_payment_records/migration.sql)
  was applied to local primary and replica after
  `20261220110000_add_campaign_test_funding`. The local primary had zero
  payment-bearing campaign rows when checked before the new migration.
- Prisma validation, client generation, type checking, and a rollback-only
  PostgreSQL check passed. The SQL check allowed multiple attempts for one
  order and rejected a duplicate campaign order, a duplicate provider payment
  ID, and an order below ₹1. It used synthetic records.
- Gemini Hydrogen drafted the schema and migration in an isolated worktree.
  The coordinator integrated them and used BigInt for attempt amounts so they
  cover the order range. Gemini Helium inspected the final schema and SQL.
  It flagged cascading deletion of payment history and the need to validate
  provider IDs and reconcile amount and status across tables at the write
  boundary. The Gemini review was static.
- The legacy confirmation path in
  [ad-campaign-payment.ts](../src/lib/ad-campaign-payment.ts) still reads
  existing legacy provider IDs on `AdCampaign`. Stage 3 saves new IDs to
  `AdCampaignPaymentOrder`. Keep the legacy columns and applied migrations
  intact until the cutover is verified.

**Stage 2 reservation is implemented and tested locally.** In
[ad-campaign-reservation.ts](../src/lib/ad-campaign-reservation.ts), the server
locks the signed-in owner's campaign row, looks for an existing order, and
creates a reservation with the locked budget if needed. Only the creating
request gets `created: true`. The new order UUID doubles as the merchant
receipt and is shared across tabs. There is no per-tab ID. Budget edits take
the same row lock, so a reservation snapshots either the original budget or
a completed edit. Later edits leave the reserved amount intact.

The [local concurrency test](../scripts/ad-campaign-reservation.test.ts)
passed with simultaneous reservation requests, a budget edit, an attempted
reservation by a different owner, and a later budget edit. It first failed
because the reservation module did not yet exist. The Stage 2 reservation
and test are tracked in their own commit. Stage 3 builds on that transaction
and handles a creation claim with no saved provider order ID.

| Stage                         | Scope and acceptance                                                                                                                                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Schema                     | Complete locally. One order per campaign and many provider attempts per order.                                                                                                                                                                                                             |
| 2. Reservation                | Implemented and locally tested. Create or reuse one local order with a stable receipt and frozen budget. Concurrent requests get the same reservation and one creation claim. A request from another owner is rejected.                                                                    |
| 3. Provider order             | Create the Razorpay Test Mode order after reservation and save its ID before opening checkout. If a response is lost, reconcile the original receipt and order before any new creation attempt. Verify the provider's receipt lookup and duplicate-response behavior before relying on it. |
| 4. Checkout                   | Open the saved Razorpay order. A second tab can check or resume the same order. While an authorization is pending, show **Check payment** and hold retry until the provider allows it.                                                                                                     |
| 5. Verification               | Verify the Checkout signature against the server's saved order ID, fetch current provider state, validate order, amount, and INR, and synchronize each payment attempt. Credit only a verified capture.                                                                                    |
| 6. Webhooks and funding       | Verify signed webhook payloads and handle duplicates and out-of-order delivery. Checkout confirmation, webhook, and manual recovery share one transaction to record the accepted capture and fund the campaign once. Test capture followed by a failed database write and later recovery.  |
| 7. My ads                     | Show awaiting, verifying, pending, failed, or funded from the persisted records. Reuse the existing campaign controls. A ₹1 capture shows **Funded ₹1.00 · Spent ₹0.00 · Remaining ₹1.00** after refresh, and cancellation leaves the campaign unpaid once verified.                       |
| 8. Refunds and reconciliation | Decide how unused and spent funds affect refunds, retain history according to the agreed retention policy, and reconcile changes with Razorpay before live use.                                                                                                                            |
| 9. Test Mode validation       | Verify duplicate confirmation, two tabs, timeout and missed callback recovery, cancellation, ownership, and a full test checkout. Run focused tests at each earlier stage too.                                                                                                             |

**Stage 3 local checkpoint.** The checkout endpoint reuses the Stage 2
reservation and Razorpay REST client. The request with the creation claim
sends the frozen amount in paise and the saved receipt. Later requests
recover by receipt until the provider order ID has been attached. The
existing campaign payment control shows **Preparing checkout** or
**Checkout ready**. Stage 4 opens the saved order in Checkout.

The PostgreSQL [order test](../scripts/ad-campaign-order.test.ts) used a
fake Razorpay server response. It checked one POST across overlapping
requests, pending state after a lost response, rejection of mismatched
amount and receipt, and reuse of the saved order ID and status. The Stage 2
concurrency test also passed. The developer independently found the prepared
₹1.00 order in the Razorpay Test Mode dashboard with order status **Created**.

**Stage 3 retry follow-up.** A create request rejected by Razorpay with its
documented authentication failure (`401`) shows **Retry checkout**. An
explicit retry claims the current rejected attempt under the same campaign
lock and sends the original receipt and frozen amount. The attempt number
prevents stale tabs from claiming a newer rejection. A timeout or other
uncertain outcome stays on receipt lookup, and an empty lookup still needs
operator review if it persists. See [Razorpay's order creation errors](https://razorpay.com/docs/api/orders/create/#errors).

The new PostgreSQL regression first failed with **Preparing checkout**
instead of a definite rejection. With the additive migration applied to both
local databases, it passed with one retry across overlapping requests, stale
retry rejection, and lookup-only handling after a lost retry response. This
check used a fake Razorpay response.

**Stage 4 local checkout.** The shared [campaign payment control](../app/advertise/campaign-payment.tsx)
loads the [Razorpay Checkout SDK](../app/advertise/razorpay-checkout.ts)
in the browser when the user clicks **Pay with Razorpay**. The private
checkout-status request checks ownership and reads the saved order from
Hodivo and current payment attempts from Razorpay. It returns the public
Test Mode key and frozen INR amount only when another attempt is allowed.
Pending, completed, and uncertain provider states show **Check payment**.
The popup's built-in retries are disabled so every retry gets a fresh server
check. Two tabs may both see an eligible order before either tab starts
payment. Both popups use the same provider order, and Razorpay controls
payment attempts against that order.

The Stage 4 eligibility test failed before the provider check was implemented.
It then passed along with the PostgreSQL order tests, type checking, and
focused ESLint. A two-tab headless Chrome check used a stub Checkout SDK and
synthetic API responses. It confirmed the same order ID and amount in both
tabs, recovery after a script load error, and a read-only recheck after
dismissal or completion. The real Razorpay popup and pending authorization
still need a Test Mode browser check.

#### Stage 5 handoff — verify and record Razorpay payment attempts

Work is in the `aptus-adsense-preview` IDE checkout on
`feat/adsense-placement-preview`. Stage 4 is `a2f5e9a` and the advertiser
read split is `9c450a7`. Stage 5 passed local verification and independent
review in this checkout.

- The [Checkout control](../app/advertise/campaign-payment.tsx) submits the
  signed success callback. **Check payment** can recover a missed callback
  through the [campaign route](../src/routes/ad-campaigns.ts). Checkout
  eligibility remains read-only.
- The [payment service](../src/lib/ad-campaign-payment.ts) loads the owner's
  reservation on the primary. The [Razorpay client](../src/lib/razorpay-test.ts)
  verifies the signature against the saved order ID and checks the payment
  ID, order ID, frozen amount in paise, currency, and provider status.
  Verified attempts are recorded on the primary and deduplicated by provider
  payment ID. Stage 6 owns campaign credit, webhooks, and the funding outbox.
- Legacy campaigns with a saved Razorpay order ID and a missing reservation
  are blocked at Checkout. Restoring one requires evidence linking the
  original provider order to the specific campaign and verifying the original
  receipt, amount, and currency. Restore on the primary before checking the
  payment. If My ads needs a recovered display state, propagate that data
  through the existing advertiser sync flow. No recovery backfill ran.

**Regression results.** The original invalid-signature test returned HTTP 200
before the signature check was implemented and expects HTTP 400. The final
[confirmation test](../scripts/ad-campaign-confirm.test.ts) verifies that a
stale authorization leaves a captured attempt intact while the response stays
pending. A partial refund leaves recovery awaiting payment, and a collection
count mismatch returns HTTP 503. A matching-length collection with conflicting
records for the same payment initially returned HTTP 200. It now returns HTTP
503 without recording a new attempt. Attempts use the frozen 100 paise even
when the campaign budget is 125 paise. The test checks zero campaign credit,
zero spend, and zero outbox events for the fixture owner, campaign, or order.

**Local PostgreSQL and fake Razorpay.** The implementation agent, a separate
Codex reviewer, and the coordinating assistant each ran the final five-file
suite with the [isolated local databases](LOCAL_DEVELOPMENT.md). Each run
passed all 7 tests with zero skips. The reviewer and coordinator also passed
focused ESLint, both TypeScript targets via `pnpm typecheck`, and
`git diff --check`.

```sh
DATABASE_URL=postgresql://hodivo:hodivo-dev@127.0.0.1:55432/hodivo \
SLAVE_DATABASE_URL=postgresql://hodivo:hodivo-dev@127.0.0.1:55433/hodivo \
DOTENV_CONFIG_PATH=/dev/null NODE_ENV=development HODIVO_LOCAL_AUTH=1 \
HODIVO_TEST_CAMPAIGN_RESERVATION=1 pnpm exec tsx --test \
  scripts/ad-campaign-confirm.test.ts scripts/ad-campaign-order.test.ts \
  scripts/ad-campaign-payment.test.ts scripts/ad-campaign-reservation.test.ts \
  scripts/ad-campaign.test.ts
pnpm exec eslint app/advertise/campaign-payment.tsx app/advertise/razorpay-checkout.ts \
  lib/advertise/ad-campaign-client.ts src/routes/ad-campaigns.ts \
  src/lib/ad-campaign-payment.ts src/lib/ad-campaign-reservation.ts src/lib/razorpay-test.ts \
  scripts/ad-campaign-confirm.test.ts scripts/ad-campaign-order.test.ts \
  scripts/ad-campaign-payment.test.ts scripts/ad-campaign-reservation.test.ts \
  scripts/ad-campaign.test.ts
pnpm typecheck
git diff --check
```

**Browser verification.** With headless Chrome, a stub Checkout SDK, and
intercepted API responses, `node /tmp/hodivo-stage5-stale-browser.mjs`
reproduced a stale “Test payment verified” label after HTTP 503. It passed
after the component started clearing confirmation before **Check payment**.
The independent reviewer ran `node /tmp/hodivo-stage5-review-browser.mjs`
and verified that the SDK handler sends all three callback fields, **Check
payment** sends a bodyless POST, and a 503 clears the previous verified label.
These were temporary local harnesses. See the Stage 6 handoff for the later
signed-in Razorpay Test Mode checks.

#### Stage 6 handoff — campaign funding and signed webhooks

Checkout confirmation, Check payment, and the Test Mode webhook share the
primary funding transaction. It records the accepted payment ID on the
reservation, credits the frozen amount, and writes an `ADVERTISER` outbox
event. The campaign row lock serializes competing confirmations. The two
additive migrations were applied to the disposable local primary and replica.
The application transaction enforces the link between credit and the
reservation's accepted payment.

Checkout forwards the signed callback for immediate server verification.
Webhook delivery gives Razorpay a second path when the tab closes or the
callback is delayed. Check payment can recover using the saved order. All
three fetch authenticated provider evidence before taking the campaign lock,
which keeps provider latency outside the database transaction. The capture
must still match the saved order, frozen INR amount, and zero refunded
paise. The webhook is a point-in-time notification, so a current provider
read is required even after the webhook signature verifies.

If the primary write fails after Razorpay captured the money, Hodivo returns
503 and Razorpay retains the capture. The funding transaction rolls back
the marker, balance, and outbox together so replay can safely credit once.
If the commit succeeded and the response was lost, the accepted marker
prevents a second credit or event. The webhook secret is configured with
`HODIVO_RAZORPAY_TEST_WEBHOOK_SECRET` in the ignored
`.env.hodivo-dev-razorpay` file. The temporary tunnel hostname is replaced
when the tunnel restarts.

The implementation and independent Codex review each passed the five-file
local PostgreSQL suite above with fake Razorpay responses (7/7, zero skips),
plus these static checks:

```sh
pnpm exec eslint src/app.ts src/routes/razorpay-test-webhook.ts \
  src/lib/razorpay-test.ts src/lib/ad-campaign-payment.ts \
  src/lib/ad-campaign-reservation.ts scripts/ad-campaign-confirm.test.ts
pnpm typecheck
git diff --check
```

The forced outbox failure returned HTTP 200 before funding was implemented.
It now returns 503 with the database writes rolled back. Retry and concurrent
delivery produce one credit and one outbox event. The webhook regression
initially returned 404. The finished route verifies the original request bytes
and fetches current Razorpay evidence before entering the funding transaction.

Signed-in Razorpay Test Mode netbanking checkouts for ₹1 and ₹100 both showed
success. Authenticated Razorpay reads confirmed capture in INR and zero
refunds, and primary readback confirmed each accepted payment, its exact
campaign credit, and zero spend. A temporary public HTTPS tunnel exposed only
`POST /api/webhooks/razorpay-test`. Synthetic probes returned 204 for a signed
non-capture event, 400 without a signature, and 404 for an unrelated path.

Razorpay-originated webhook delivery remains unconfirmed. The Test Mode
endpoint was enabled, but Dashboard delivery history showed no requests and
the receiver logged no matching delivery. First-seen partial-refund
persistence, extra-order reconciliation, and replica propagation remain open.
Stage 7 owns the funded, spent, and remaining display in My ads.

#### Stage 7 handoff — campaign balances and advertiser promotion

Deferred until tomorrow: Razorpay webhook work in Test and Live Mode, and
advertiser prepaid balance and campaign allocation. The current priority is
advertiser discovery and green CI on PR #132.

The next funding stage uses one prepaid advertising balance per advertiser.
A verified Razorpay top-up credits that balance once. The advertiser allocates
a fixed amount to each campaign, and the existing delivery ledger spends only
that campaign's allocation. Unused campaign funds can return to the advertiser
balance for another campaign. The product does not offer a cash refund action;
Razorpay-side reversals still require reconciliation before live rollout.

Top-ups and allocations must commit their balance changes with the advertiser
outbox event. The worker syncs the balance summary and campaigns to the read
replica. The current Test Mode capture also publishes its committed outbox
event through the existing advertiser publisher. A replay can retry publication
without granting a second credit.

**My ads** shows total funded, spent, and remaining across the owner's
campaigns and repeats the balances per funded campaign. Qualified views and
clicks display zero in this preview. The separate simulator is excluded from
the totals and does not record delivery.

Advertisers can add image or text artwork, preview supported sizes, and save
a private draft. Creating an image campaign copies its artwork to a separate
snapshot in the configured artwork store. Test Mode funding can credit that
campaign. Public placements render AdSense or the Hodivo promotion. Paid
creative delivery still needs eligible campaign selection, rendering and
measurement. Private R2 configuration and access are unverified live. Live checkout and Razorpay-originated webhook
delivery are outside the verified preview.

When Google marks a slot `unfilled`, rotate eligible Hodivo campaigns with
Hodivo’s **Preview your ad** promotion so visitors can discover advertising
even while campaigns are running. A campaign qualifies when it is approved,
active, funded, has remaining budget, and has a creative that fits. Use the
promotion when no campaign qualifies. The local pilot reserves 20% of slot
requests for the promotion. The promotion never issues a billable delivery.
While Google is still deciding or has filled the slot, keep the Google placement.

Local Chrome verified the Results feed switches between the wide and compact
messages at 1440px and 390px viewports, and that the homepage promotion opens
`/advertise`. Synthetic AdSense statuses verified that only `unfilled`
reveals the fallback. Focused checks passed with 41 tests:

```sh
TSX_TSCONFIG_PATH=tsconfig.next.json node --import ./tests/css-module-hook.mjs --import tsx --test tests/ad-placement-preview.test.ts tests/advertise-page.test.ts tests/seo-discovery.test.ts
git diff --check
```

**Advertiser replica routing.** Campaign and draft mutations that change
**My ads** commit an `ADVERTISER` outbox event with the primary write. The
existing Redis-driven worker rereads the affected owner's rows and applies
them to the replica. Normal lists and draft opening read the replica with
the verified session owner. The existing expiry maintenance uses a replica
candidate and rechecks it on the primary before changing anything. Checkout
eligibility and reservation checks stay on the primary because a lagging
copy may miss a reservation or funding update. Payment-order and attempt
records stay on the primary for the current stages.

Start an updated worker before running the
[local advertiser backfill](LOCAL_DEVELOPMENT.md#verify-advertiser-replica-routing)
for existing accounts. Before a production rollout, start a worker that
understands `ADVERTISER`, backfill existing data with explicit primary and
replica settings, and verify owner-scoped readback before enabling the
advertiser routes. Pending publishes can use the existing admin outbox retry.
The worker needs no scheduled Neon polling.

Use `pnpm dev:local start` to start the isolated stack and apply migrations.
The API reads the gitignored `.env.hodivo-dev-razorpay` file. It expects
`HODIVO_RAZORPAY_TEST_KEY_ID` and `HODIVO_RAZORPAY_TEST_KEY_SECRET`. Check
the variable spelling and use Razorpay test credentials locally. The user's
example had a leading `Z` before the key ID variable. Keep values out of
logs and review prompts. A real Razorpay Test Mode checkout has yet to be
verified. Use [local sign-in](http://localhost:8080/api/auth/local-sign-in)
and **Continue as Local Student** for the developer's own review.

References for the next slice are the [Razorpay Web Standard Checkout guide](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/),
[order lifecycle](https://razorpay.com/docs/payments/orders), and
[webhook guide](https://razorpay.com/docs/webhooks). Live payment approval,
refund terms, and retention are separate decisions. The reserve is
campaign-specific prepayment for Hodivo ads. Review its classification before
live use under the [RBI PPI Master Directions](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12156).
The simulator's pause, resume, and delivery counters remain browser-only.

##### Learning and agent workflow

- For each stage, record why the design was chosen, what it protects, the
  check that proved it, and what still needs verification. Keep this
  rationale in the handoff alongside the stage and commit.
- Start with one question for the developer: if both requests read “no order”
  before either writes, which database operation guarantees exactly one
  creation claim? Ask them to predict the results from both requests before
  running the concurrency test.
- Together, write the failing test first. Assert one reservation ID, one
  creation claim, and one frozen amount. Let the developer implement or
  explain the transaction, then rerun the same test and trace only the code
  that makes it pass. Finish with the concurrent budget-edit case and one
  short teach-back about why provider calls run outside the transaction.
- Keep each turn to the current stage. Start from this handoff and
  `git status --short`. Read the relevant schema, campaign save path, and
  test, then expand to other files only when a caller or contract requires it.
  Record the failing assertion, the passing check, and the next open decision
  here so the following agent can resume without reconstructing the chat.
- Use Gemini Hydrogen for a scoped implementation or deeper review when the
  developer delegates it. Use Gemini Helium for read-only verification.
  Give each model the exact diff, acceptance conditions, and focused checks.
  Keep credentials and account data out of prompts. Distinguish static review
  from tests that actually ran, and reuse the existing ad components and
  local test setup.

#### Batch 1 advertiser identity and job updates

- Use one sign-in account with two independent **Account tags** in Hodivo's
  admin view. Show **Student** when the account has set up a job-seeker profile
  or opted into job updates. Show **Advertiser** when the account has saved a
  draft or has a campaign. Show both tags when both conditions apply and leave
  the tags empty for an account with neither. Store them in
  `AuthUser.accountTags` and populate them from those actions when the flows are
  wired. The schema defaults existing and new accounts to an empty list. Tags
  describe account activity and have no effect on access or job-update eligibility.
- Job updates use their own audience rules. Sending a general job roundup
  requires an active job-update subscription. Saving or submitting an ad never
  enrolls an account. An advertiser who subscribes can receive the same updates
  as any other subscriber. Verify each sender's recipient selection before
  relying on this separation.
- Individuals, tutors, and informal coaching groups can advertise with a
  verified sign-in. The business name stays optional. Business registration
  and a separate advertiser verification step are outside Batch 1.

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
uses the same responsive layout. Preview editing happens in the browser and
the draft API persists the creative after an explicit save.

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
If the click is accepted before the view report arrives, charge ₹0.50 for
the click. A later qualified view for that delivery increments the view count
with no additional charge.

Count a view when the rendered ad comes into view. Each eligible placement can
record its own view. Count qualified clicks that redirect to the advertiser's
destination, and exclude previews, bot traffic, and repeat clicks from billing.
Idempotency prevents a retried event from charging twice. Detect repeat clicks
with distinct event IDs separately. Record charges and deduct the balance
atomically so retries and simultaneous events cannot overspend it.

For the delivery pilot, issue a server-owned delivery ID for each selected
placement. The visible creative reports its view against that ID. A click
submits a same-origin POST and receives a 303 redirect to the saved campaign
destination. GET requests never bill a click. Store
accepted view and click state by delivery ID. In one primary database
transaction, check the campaign and its available balance, apply the charge
and counters, and record the advertiser sync event. **My ads** reads the
synced totals from the replica. The delivery API must verify eligibility and
event ownership before passing the event to the charge calculation.

For the homepage pilot, give each rendered placement its own delivery ID,
including when the same campaign fills several slots. Reuse the affiliate
impression observer’s visibility rule for the pilot proposal. At least half
the creative must stay visible for one continuous second in a visible tab.
Three independently qualified slots produce three view events.

Use one in-memory queue per page. Send up to 10 delivery IDs per request,
flush a partial batch after two seconds, and try to send any pending views
when the page goes into the background. Retry transient failures with the
same delivery IDs. The API reports which IDs were counted, duplicates, or
rejected so a single invalid event cannot block the rest. Click processing
uses its own immediate request and shares the same delivery record.

The delivery ID belongs to a slot so replays can be deduplicated without
collapsing separate placements for the same campaign. The two-second flush
keeps a three-slot homepage visit from waiting indefinitely for a full batch.
The click POST prevents crawlers and link prefetchers from charging a campaign
by following a URL. A click can arrive before a queued view, so both events
must use the same stored delivery state when calculating the charge.

The shared charge calculator, simulator, batch queue, and primary ledger are
implemented for the local homepage pilot. The pilot uses an explicitly selected
funded campaign, the proposed visibility threshold, and an unbilled redirect
when the remaining balance cannot cover a click. Production still needs campaign
approval and selection, abuse controls, and delivery-record retention before
enabling public billing. My Ads displays the campaign totals from the replica.

#### Placement and delivery

Homepage feed slots alternate AdSense and **Preview your ad** in placement
order. Jobs and Admit Cards start with AdSense. Results starts with the
Hodivo promo. The first slot follows the fourth Jobs listing or the third
Results or Admit Cards listing. Four listings separate subsequent slots. Local
previews label Google placements without making ad requests. Eligible job
details have a Google placement and a separate Hodivo promo lower down.
Loaded pages extend the same order. The existing homepage
footer slot stays on AdSense. Jobs listings use Google after four entries
and the house promo four entries later. Exam Updates starts the same way
and returns to Google after three more entries when available. Published
result and admit-card details show Google after the official actions and the
Hodivo promo after notice information and recommendations. Paper hubs show
Google after the sixth paper and the house promo four papers later. Paper
details keep Google below the reader and show the house promo at the bottom
when at least three sample questions or related jobs separate the slots.
Prepare File and mock-test browsing retain one existing Google placement.
Google slots show the house promo after Google
reports `unfilled`. A pending request keeps its slot without a timer.

Advertisers choose the destination URL. Hodivo chooses where the ad appears
across the existing eligible placements. When AdSense reports `unfilled`, the
server picks one approved, active, funded campaign with available budget and
a compatible creative when the slot is available for paid delivery. Start with
equal odds among eligible campaigns. Reserve some slots for **Preview your ad**
even when campaigns qualify. Keep selection outside cached
page HTML so rotation can vary across visits. Keep practice sets and active
mock-test attempts ad-free.

#### Implementation order and open decisions

1. Review the advertiser page, editor, and local draft and budget flows.
2. Measure visible inventory in one placement and verify the counting rules.
3. Add the campaign dashboard and real checkout. Verify ₹1 checkout and
   confirm the pilot rates before publishing the offer. Show original budget,
   amount spent, remaining balance, qualified views, and qualified clicks.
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

## Paper PDF downloads

The paper reader asks visitors to sign in before using Hodivo’s PDF download
button. This gives readers a reason to create an account while keeping the
paper page and inline preview publicly accessible. The preview still streams
the original public PDF, so direct file URLs remain public.

### Live Razorpay pilot release checks

When enabled, Live Mode checkout is available to signed-in advertisers
with an eligible draft they own. Configure these values on the backend:

- `HODIVO_RAZORPAY_LIVE_KEY_ID` and `HODIVO_RAZORPAY_LIVE_KEY_SECRET` with
  the matching Live Mode API credentials.
- `HODIVO_RAZORPAY_LIVE_WEBHOOK_SECRET` with a dedicated signing secret,
  separate from both the API secret and the Test Mode webhook secret.
- `HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED=1` only when the pilot can
  accept new payments. Omit the setting or use `0` while preparing.

1. Apply the payment mode migration before deploying the API. Existing
   reservations are Test Mode. Existing drafts can use the private R2 path
   when enabled. Leave visitor delivery disabled.
2. Deploy the API and verify the existing advertiser outbox publisher and
   Redis worker before enabling new checkout. Register
   `POST /api/webhooks/razorpay-live` on the API origin in Razorpay Live Mode
   for `payment.captured`. Keep the Test Mode webhook on its existing path.
3. Verify the budget screen shows the amount and reach estimates and opens
   Razorpay directly from Continue to checkout. Verify signed-out access and
   cross-owner requests are denied. Verify the page discloses paused delivery.
   After authorization for the first live payment, check the provider
   capture, the accepted payment and exact campaign credit on primary,
   outbox consumption and owner-scoped readback in My ads.
4. To pause the pilot, turn off the checkout flag while leaving live
   credentials and webhook registration in place. Signed webhooks and
   owner confirmations remain available for persisted live orders.
   Reconcile late or missing deliveries against Razorpay using the saved
   order and payment IDs before removing credentials.

Refunds and disputes need an operator process before accepting pilot
funds. A provider-side reversal does not automatically deduct a campaign
credit. Keep delivery off, reconcile the Razorpay settlement and local
ledger for every pilot payment or reversal, and keep checkout paused until
any mismatch is resolved. This backend slice does not implement automatic
refund accounting.

### Live checkout incident notes (2026-12-23)

1. **HTTP `415 Unsupported Media Type` on checkout POSTs**
   - **Cause:** `lib/advertise/ad-campaign-client.ts` sent bodyless `POST`s with no `Content-Type` header on `/checkout`, `/confirm`, and `/checkout-status`. Production proxies forwarded them as chunked / empty-media-type requests, which Fastify rejected with `415` before auth or env checks ran (`src/app.ts` returned the 52-byte `"Please check your request and try again."` response).
   - **Fix (rolling-deploy order):**
     - **PR #152 (`b9bc86c`, `aptus-api` first):** `src/routes/ad-campaigns.ts` treats a plain empty `{}` identically to `undefined` on `/checkout` and `/confirm` (keeping `null`, arrays, primitives, and unknown keys rejected with `400`).
     - **PR #153 (`8595ca5`, Cloud Run frontend second):** `lib/advertise/ad-campaign-client.ts` always sends `content-type: application/json` and a JSON object body (defaulting to `'{}'`).
2. **Vercel Analytics `404`s on Cloud Run**
   - **Cause:** `app/layout.tsx` still mounted `<WebAnalytics />` (`/_vercel/insights/script.js` and `/_vercel/speed-insights/script.js`).
   - **Fix:** Removed `<WebAnalytics />` from `app/layout.tsx` in PR #153. Cloudflare Web Analytics is edge-injected and untouched.
3. **Stuck on `"Preparing checkout"` (`400 BAD_REQUEST_ERROR: Access Denied`)**
   - **Cause:** `akash9568`'s dynamic ISP IP rotated from `106.215.163.42` to `106.215.163.107`, so Razorpay's IP whitelist blocked Live API calls with `400 Access Denied`. `prepareCampaignOrder` (`src/lib/ad-campaign-payment.ts`) only marks `creationRejected` on `401` and silently swallowed other errors.
   - **Fix:** Added `106.215.163.107` to the Razorpay Live IP whitelist (took ~15 min to propagate). Verified `GET /v1/orders?count=1` from `aptus-api` returned `200 OK`.
   - **Follow-up:** Log sanitized Razorpay error status/code in `prepareCampaignOrder`, and consider moving `aptus-api` to a static-IP VM so ISP IP rotation stops breaking the whitelist.
4. **High Neon latency & draft save `503`s**
   - **Cause:** Primary Neon database was in AWS `us-east-2` (Ohio, `~277 ms` TCP from India). Running bare `node` without the container's `CMD` flags also hit dead IPv6 addresses (`EHOSTUNREACH`); `deployment/api.Dockerfile` already runs `src/server.ts` with `--dns-result-order=ipv4first --no-network-family-autoselection`.
   - **Fix:** Migrated primary Neon to **AWS Asia Pacific 1 (Singapore, `ap-southeast-1`)** via `pg_dump` / `pg_restore` (`~/aptus-backups/neon-ohio-20261223.dump`, `50/50` tables verified identical). Updated `DATABASE_URL` in Coolify on `aptus-api` and `hodivo-sync-worker`, verified TCP latency dropped from `277 ms` → `92 ms` (~3x faster), and deleted `/tmp/new-neon.url`.
5. **Outcome:** Verified live end-to-end — `hodivo.app` and `api.hodivo.app/health` return `200`, draft saving works, and Razorpay Live Checkout modal opens cleanly.
