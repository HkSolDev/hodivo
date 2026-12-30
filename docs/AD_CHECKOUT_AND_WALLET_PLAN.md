# Hodivo ad checkout, R2 recovery, and ad-credit wallet

Ship **Plan A** first. Start **Plan B** after Plan A passes release verification and the wallet’s legal, tax, and operating decisions are approved. Direct ad serving, private owner previews, owner pause/resume/delete, admin-only reject, and separate AdSense vs. direct ad slots are planned in [AD_SERVING_AND_DISPLAY_PLAN.md](AD_SERVING_AND_DISPLAY_PLAN.md). Each step has its own acceptance checks and approval gate. Paths marked **new** are proposed implementation targets.

Use the isolated stack in [Local Development](docs/LOCAL_DEVELOPMENT.md) for implementation checks. Run database tests with the local primary and replica URLs from that runbook. Treat skipped database tests as incomplete verification.

## Conventions for all steps

- Write short, plain-English comments on new or updated functions explaining what they do and why, so future readers understand the reasoning immediately.
- After each step finishes, update this document with its commit SHA, what actually changed, why we did it that way, any intentional departures from the original plan, and remaining caveats.

## Progress overview

| Step      | Scope                                                          | Status   | Commit    |
| --------- | -------------------------------------------------------------- | -------- | --------- |
| **A1**    | Draft R2 I/O outside transactions + eager image compression    | **Done** | `8038eeb` |
| **A2**    | Server-side R2 `CopyObject` for campaign artwork               | **Done** | `7ceaa32` |
| **A3**    | Preload Razorpay, prefill email, and polish editor/checkout UI | **Done** | `37c5bac` |
| **A4**    | Checkout recovery and confirmation states                      | **Done** | `4c2f507` |
| **A5**    | Money handling tightening and Plan A release gate              | **Done** | `290ff62` |
| **B1–B5** | Hodivo-only ad credits and pay-the-difference wallet           | Started  | —         |

> **Note:** Initial plan creation was committed in `5deaae4`, which added `docs/AD_CHECKOUT_AND_WALLET_PLAN.md` and removed a stray `</content>` tag in `AGENTS.md`. The owner's decisions of 2026-12-30 unblocked Plan B; see [Step 1](#step-1-wallet-ledger-2026-12-30) and [Step 2](#step-2-add-money-fund-an-ad-release-it-2026-12-30) for what exists.

## Plan A · Ship first · Checkout, R2, and recovery fixes

### A1. Move draft R2 operations outside Neon transactions

**Goal**  
Keep draft saves and cleanup correct when R2 fails or requests overlap, without holding a Neon transaction open during object I/O.

**What changes**

- `src/routes/ad-drafts.ts` and `src/lib/ad-draft.ts` — Move the R2 reads and writes for `PUT /api/ad-drafts/:draftId` outside the transaction. Keep immutable UUID revision keys. Stage the new revision, then recheck ownership and the expected revision in the transaction before publishing its pointer. A losing or failed save may clean up only its own staged object. Preserve the committed revision through a failed save.
- `src/routes/ad-drafts.ts` — For GET-triggered cleanup, commit the guarded row changes first, then delete the detached keys. Log the actual error with the operation and draft identifier in the relevant catches. Keep cleanup errors separate from the outcome of an already-committed save.
- `lib/advertise/ad-draft-client.ts` and `app/advertise/new/ad-editor.tsx` — Check `response.ok` in the `persistAdDraft` path and propagate non-2xx responses into the editor’s save-error state.
- `scripts/ad-draft.test.ts` — Cover failed R2 read/write, overlapping saves, rollback cleanup, and a failed post-commit delete.

**How to verify**

```sh
pnpm exec node --import tsx --test scripts/ad-draft.test.ts scripts/ad-draft-gate.test.ts
```

On the local editor, save a draft, force the next storage write to fail, and reload. The editor must report the failed save and load the last committed revision. Inspect the server log for the underlying storage error. In the cleanup test, assert that deletion runs after commit and targets only detached keys.

**Exit gate**  
Approve once failure injection and overlapping saves preserve the last committed revision and all R2 calls in the affected PUT and GET cleanup paths run outside the transaction.

**Status & What Actually Happened — Done (`8038eeb`)**

- _Commit:_ `8038eeb` (`feat(ads): move draft R2 I/O out of transactions and compress eagerly`).
- _What changed:_
  - Moved draft R2 reads, writes, and cleanup outside `prisma.$transaction` in `src/routes/ad-drafts.ts`.
  - Added `removeAdDraftRevision` in `src/lib/ad-artwork.ts`.
  - Checked `response.ok` in `lib/advertise/ad-draft-client.ts`.
  - Added route and unit tests in `scripts/ad-draft.test.ts` and page tests in `tests/advertise-page.test.ts`.
  - Added eager browser-side image compression on file selection: optional 5th `maxDimension = 1800` parameter on `fitImage()` in `lib/prepare-file/image.ts`, `AD_IMAGE_TARGET_KB = 120` and exported `compressAdImage()` in `lib/advertise/ad-draft-client.ts`, and background compression with per-size stale-job guards and `Promise.all` wait on save in `app/advertise/new/ad-editor.tsx`.
- _Why we did it this way:_
  - Holding a Neon transaction open during R2 network I/O slows saves and risks locks or timeouts. Staging an immutable UUID revision outside the transaction and re-checking inside protects the last committed revision on failure or overlap.
  - Compressing right when the user picks a photo (while keeping `URL.createObjectURL` for an instant preview) removes the wait on Save/Continue and shrinks uploads (~120 KB target per image) without changing the server's 200 KB limit.
  - Reusing `fitImage()` with a default `maxDimension = 1800` keeps existing non-ad callers unchanged while keeping ad images crisp and fast.
- _Verification & notes:_
  - `scripts/ad-draft.test.ts` + `scripts/ad-draft-gate.test.ts` (12/12), `tests/advertise-page.test.ts` + `scripts/ad-draft.test.ts` (24/24), `pnpm typecheck`, ESLint `--max-warnings=0`. Local save confirmed on `http://localhost:8080/advertise/new`.
  - Minor follow-up: log the catch error in `src/routes/ad-drafts.ts` cleanup/edge paths if still quiet; WebP conversion can be revisited later if smaller payloads are needed.

### A2. Promote draft artwork with server-side R2 copy

**Goal**  
Create campaign artwork from the selected draft revision using R2 CopyObject while preserving the local-file path.

**What changes**

- `src/lib/r2-client.ts` — Add a same-bucket CopyObject helper using `signS3Request`, including the encoded `x-amz-copy-source` in the signature. Check the response for both HTTP failures and an embedded copy error.
- `src/lib/ad-campaign.ts` — In `saveLocalCampaign()`, copy the selected immutable draft revision to `campaign/.../artwork.json` before the database transaction. Preserve the local-file fallback. Recheck the draft revision when committing the campaign and clean up only the destination owned by that failed attempt if the transaction throws. Keep the source revision available to the draft.
- `scripts/r2-client.test.ts` and `scripts/ad-campaign.test.ts` — Cover signed copy requests, encoded keys, copy errors, local fallback, and cleanup after a transaction failure.

**How to verify**

```sh
pnpm exec node --import tsx --test scripts/r2-client.test.ts scripts/ad-campaign.test.ts
```

Create a campaign from an R2-backed draft and verify that its artwork matches the selected source revision. Repeat with local-file storage. Inject a database failure after a successful copy and check that the failed attempt’s destination is removed, the source remains readable, and no campaign points to the removed object.

**Exit gate**  
Approve after both storage paths pass and the rollback test proves a failed attempt cannot remove artwork belonging to a committed campaign.

**Status & What Actually Happened — Done (`7ceaa32`)**

- _Commit:_ `7ceaa32` (`feat(ads): promote draft artwork with server-side R2 CopyObject`).
- _What changed:_
  - Added `R2CopyError`, `encodeR2CopySource`, `extractR2ErrorDetails`, `buildCopyErrorMessage`, and `copyR2Object` in `src/lib/r2-client.ts` (SigV4-signed `PUT` with encoded `x-amz-copy-source`, empty payload SHA-256, `redirect: 'error'`, and HTTP error + embedded `<Error>` / missing `<CopyObjectResult>` XML detection without leaking secrets).
  - Added `copyAdDraftArtworkToCampaign` in `src/lib/ad-artwork.ts`: uses server-side R2 `CopyObject` when private R2 is configured; falls back to legacy local draft read + `writeAdArtwork` **only** when `R2CopyError.status === 404 && (!err.code || err.code === 'NoSuchKey')` so `NoSuchBucket` fails loudly; local-file mode uses `copyFile(..., constants.COPYFILE_EXCL)` + `chmod(0o600)`.
  - Updated `saveLocalCampaign` in `src/lib/ad-campaign.ts` to copy artwork before `prisma.$transaction`, select `updatedAt` alongside `creative`, re-check the draft row inside the transaction, and clean up failed-attempt artwork via `cleanupUncommittedCampaignArtwork` only after confirming on primary that the campaign row was not committed.
  - Added unit and rollback tests in `scripts/r2-client.test.ts` and `scripts/ad-campaign.test.ts`.
  - Added plain-English comments explaining what each new and updated helper does.
- _Why we did it this way:_
  - Previously EC2 downloaded draft artwork JSON from R2 and re-uploaded it back to R2. Server-side `CopyObject` keeps the bytes inside R2 and avoids doubling EC2 bandwidth and latency.
  - We chose `CopyObject` over global content-addressed `blobs/<sha256>.json` for now because per-owner isolation, reference-counting table migrations, and GC race safety add complexity for very small savings (~480 KB for 3 sizes; 2,000 campaigns ≈ 1 GB ≈ $0.015/month on R2).
  - Restricting the fallback to `404` + missing/`NoSuchKey` prevents masking misconfigured buckets (`NoSuchBucket`). Checking the primary database before cleanup prevents deleting artwork belonging to a committed campaign after an ambiguous transaction error.
- _Verification & notes:_
  - `scripts/r2-client.test.ts`, `scripts/ad-campaign.test.ts`, `scripts/ad-artwork.test.ts` (20/20), `pnpm typecheck`, ESLint `--max-warnings=0`, `git diff --check`.
  - Caveat: live R2 `CopyObject` is not exercised in local dev (local dev uses `/tmp/hodivo-local-ad-artwork/`). Verify on staging/prod R2 during release verification.

### A3. Preload Razorpay and preserve the last checkout check

**Goal**  
Reduce modal startup time while preserving the server’s immediate pre-open checkout decision.

**What changes**

- `app/advertise/new/campaign-setup.tsx` and `app/advertise/razorpay-checkout.ts` — Preload `checkout.js` on `CampaignSetup` mount via the shared loader. Reuse an in-flight load and allow a retry after failure.
- `app/advertise/campaign-payment.tsx` and `lib/advertise/ad-campaign-client.ts` — Keep `POST /checkout-status` immediately before opening the modal. Wait for script readiness before that final check. Open only on the server’s eligible response. Add the signed-in user’s email to Razorpay `prefill` when available, using the authenticated page data from `app/advertise/new/page.tsx` and `app/advertise/my-ads/page.tsx` where needed.

**How to verify**

In a fresh local browser session, open `/advertise/new` and watch Network. Confirm one `checkout.js` load begins when setup mounts. Select checkout and confirm `POST /checkout-status` is the final application request before the modal opens. Repeat with a blocked status response, one failed script load followed by retry, and an account without an email. Check that the modal opens only for eligible checkout and that prefill is optional.

**Exit gate**  
Approve after the browser trace confirms preload, the pre-open eligibility check, and successful checkout with or without email.

**Status & What Actually Happened — Done (`37c5bac`)**

- _Commit:_ `37c5bac` (`feat(ads): preload Razorpay checkout, prefill email, and polish editor/checkout UI`). Includes the user-requested frontend polish alongside A3.
- _What changed:_
  - `app/advertise/razorpay-checkout.ts` — Added optional `prefill?: { email?: string }` support (trimmed, omitted when empty) and kept single in-flight script loading with retry on failure.
  - `app/advertise/new/campaign-setup.tsx` — Preloads `checkout.js` silently on mount and passes `prefillEmail` to `CampaignPayment`.
  - `lib/advertise/session-email.ts` (**new**) — Added `extractSessionEmail`, `readOptionalHeaders` (catches only `/outside a request scope/i` so unit/static renders stay safe while real errors and Next.js signals rethrow), and `fetchSignedInEmail` (fail-safe server lookup matching `app/profile/page.tsx`).
  - `app/advertise/new/page.tsx`, `app/advertise/new/ad-editor.tsx`, `app/advertise/my-ads/page.tsx`, `app/advertise/my-ads/my-ads.tsx`, `app/advertise/my-ads/campaign-list.tsx` — Threaded `prefillEmail` and marked pages `export const dynamic = 'force-dynamic';`.
  - `app/advertise/campaign-payment.tsx` — Waits for `loadRazorpayCheckout()` before calling `POST /checkout-status`; only sets `paymentPending(true)` once checkout is confirmed `'pending'` or `'ready'` (so a failed pre-open status check does not lock the button); renamed `'Retry checkout'` → `'Retry'`; updated `shouldOpen` so clicking **Prepare checkout** on **My ads** chains straight into opening Razorpay in **1 click** once `preparation === 'ready'` (still running `POST /checkout-status` immediately before opening); renders live progress + spinner inside the active button with `sr-only` `role="status"` announcements; hides the redundant idle caption on `/advertise/new` while keeping `'Awaiting payment'` + `'Check payment'` on **My ads**.
  - `app/advertise/advertise.module.css` & `app/advertise/new/campaign-setup.module.css` — Replaced the chunky `#080808` 3D button lip with light/dark-safe Apple-style tokens from `public/css/tokens.css`, refined `.paymentPanel`, `.paymentStatus`, `.statusWarning`, `.statusDanger`, `.paymentAlert`, `.spinner`, `.fundedSummary`, and aligned **Back to ad** flush with the checkout action row (stacked cleanly on mobile).
  - `app/advertise/new/ad-editor.tsx` & `app/advertise/new/ad-editor.module.css` — Added inline field-level errors (`submitAttempted`, `imagesError`, `sizesError`), `focusInvalidTarget()` to scroll/focus the first invalid field in visual order on Continue/Save draft, and reserved `saveError` strictly for real compression, network, or server failures.
  - `tests/razorpay-checkout.test.ts` (**new**) — Covers single-script concurrent load, retry after error, already-loaded shortcut, `prefill` trim/omit, `extractSessionEmail`, and `fetchSignedInEmail`.
- _Why we did it this way:_
  - Preloading `checkout.js` on mount removes ~0.5–2 seconds from clicking checkout without delaying page render.
  - Keeping `POST /checkout-status` immediately before opening prevents launching a stale or already-paid Razorpay modal.
  - Waiting for `checkout.js` _before_ calling `/checkout-status` avoids making a server round-trip only to fail loading the script, and deferring `paymentPending(true)` until the server confirms `'ready'` or `'pending'` keeps the button recoverable on transient errors.
  - Chaining **Prepare checkout** → open Razorpay on **My ads** matches `/advertise/new` so advertisers get a consistent 1-click checkout experience while keeping the server safety check.
  - Moving live progress inside the button and switching to inline editor validation + restrained `tokens.css` styling keeps the flow calm, clear, and trustworthy.
- _Verification & notes:_
  - `tests/advertise-page.test.ts`, `tests/razorpay-checkout.test.ts`, `tests/ad-campaign-client.test.ts` (22/22), `pnpm typecheck`, ESLint `--max-warnings=0`, `git diff --check`.
  - Minor note: `prefillEmail` is resolved in Server Components (updates on navigation/load if an account switches client-side; Razorpay email prefill is optional and editable). `tests/razorpay-checkout.test.ts` uses query-parameter dynamic imports (`?case=...`); confirm it passes in CI as well.

### A4. Repair checkout recovery and confirmation states

**Goal**  
Let advertisers recover a checkout after provider failures or delayed capture without duplicate orders or stale campaign totals.

**What changes**

- `src/lib/ad-campaign.ts` — Derive `checkoutStarted` from the `AdCampaignPaymentOrder` relation in campaign summaries. Update the primary and replica summary queries that supply it.
- `src/lib/ad-campaign-payment.ts`, `src/lib/ad-campaign-reservation.ts`, and `src/lib/razorpay-test.ts` — Make definitive non-401 `createOrder` rejections recoverable through the existing reservation and retry mechanism. For ambiguous outcomes such as a timeout, reconcile by the saved receipt before allowing another creation attempt.
- `src/routes/ad-campaigns.ts` and `lib/advertise/ad-campaign-client.ts` — Return an updated `AdCampaignSummary` from a `captured` confirmation only after funding has committed or been verified as already applied. Read the response summary from primary so replica lag cannot make it stale.
- `app/advertise/campaign-payment.tsx` — Apply the returned summary immediately. Show `pending` as awaiting confirmation, offer **Check payment**, and prevent a second payment while the existing outcome is unresolved.
- `scripts/ad-campaign-order.test.ts`, `scripts/ad-campaign-confirm.test.ts`, `scripts/ad-campaign-payment.test.ts`, and `tests/ad-campaign-client.test.ts` — Cover the order relation, provider rejection and recovery, ambiguous creation, pending confirmation, and capture replay.

**How to verify**

With `DATABASE_URL` set to the isolated local primary:

```sh
HODIVO_TEST_CAMPAIGN_RESERVATION=1 pnpm exec node --import tsx --test --test-concurrency=1 scripts/ad-campaign-order.test.ts scripts/ad-campaign-confirm.test.ts scripts/ad-campaign-payment.test.ts tests/ad-campaign-client.test.ts
```

In the local browser, force a provider rejection and recover the checkout. Then simulate pending confirmation followed by capture. Verify that **Check payment** updates funding immediately and repeated confirmation leaves funding credited once.

**Exit gate**  
Approve after the database tests run without skips and the browser demonstrates recovery from rejection and pending states without duplicate collection.

**Status & What Actually Happened — Done (`4c2f507`)**

- _What changed:_
  - `src/lib/ad-campaign.ts` — Updated `campaignSummary()` to require `paymentOrder: { providerOrderId: string | null } | null` and derive `checkoutStarted` from `row.razorpayOrderId !== null || Boolean(row.paymentOrder?.providerOrderId)`. Updated `listLocalCampaigns()`, `updateBudget()`, and `saveLocalCampaign()` (fresh create passes `paymentOrder: null`; edits still route through `updateBudget()` with `paymentOrder`). Kept `updateBudget()` locked whenever any reservation row exists.
  - `src/lib/ad-replica.ts` — Updated `syncAdvertiser()` to read `adCampaigns` with `paymentOrder: true`, upsert `adCampaignPaymentOrder` on the replica right after upserting each campaign, and prune stale replica `adCampaignPaymentOrder` rows.
  - `src/lib/ad-campaign-payment.ts` — Added `isDefinitiveOrderRejection()` (`400`, `401`, `403`, `404`, `422`) and `persistProviderOrder()` (`prisma.$transaction` + `recordSyncOutbox` + `publishAdvertiserChanges`). Updated `prepareCampaignOrder()` to mark `creationRejected: true` on definitive rejections and attempt immediate `gateway.findOrder(order.receipt, amount)` reconciliation on ambiguous failures (`408`, `429`, `5xx`, network/parse errors) without duplicate POSTs. Updated `recordCampaignPayments()` to return the primary `AdCampaignSummary` (`fundedPaise > 0n`) only when `state === 'captured'`. Updated `campaignPayment()` to include `paymentOrder` in `campaignSummary()`.
  - `lib/advertise/ad-campaign-client.ts` — Added optional `campaign?: AdCampaignSummary` to `CampaignConfirmation`.
  - `app/advertise/campaign-payment.tsx` — Added `confirmedCampaign` state applied immediately on `captured`, set `paymentPending(true)` directly on `pending` (blocking duplicate payment without an extra `/checkout-status` call), and displayed `'Payment awaiting confirmation — check payment status before retrying'` with `warning` tone and **Check payment**.
  - `scripts/ad-campaign-order.test.ts`, `scripts/ad-campaign-confirm.test.ts`, `tests/ad-campaign-client.test.ts` — Covered `checkoutStarted` derivation, replica sync of `adCampaignPaymentOrder`, non-401 definitive rejections + retry, ambiguous failures (`500`/`408`/`429`) + immediate receipt reconciliation, `captured` summary return (plus replay and DB durability), `pending` without `campaign`, and client confirmation parsing.
  - Plain-English comments added on new and updated functions explaining what they do and why.
- _Why we did it this way:_
  - Checking `providerOrderId` (or legacy `razorpayOrderId`) ensures `checkoutStarted` is only `true` when a real Razorpay order exists (because `/confirm` 404s when `providerOrderId` is null).
  - Syncing `adCampaignPaymentOrder` in `syncAdvertiser()` lets **My ads** keep reading from the read replica (`prismaRead`) without stale `checkoutStarted: false` flags.
  - Treating `400/401/403/404/422` as definitive rejections unblocks stuck checkouts cleanly, while keeping `408/429/5xx`/network/parse failures ambiguous and reconciling by `receipt` prevents duplicate Razorpay orders.
  - Returning the updated primary `AdCampaignSummary` from `/confirm` on `captured` (only when `fundedPaise > 0n` inside the atomic transaction) updates the UI to **Funded** immediately without waiting for replica lag or page reload.
- _Verification & reviews:_
  - Reservation & confirm suite (`HODIVO_TEST_CAMPAIGN_RESERVATION=1` against local primary `127.0.0.1:55432` and replica `127.0.0.1:55433`): **9 passed, 0 failed, 0 skipped**.
  - UI & client suite (`tests/advertise-page.test.ts`, `tests/razorpay-checkout.test.ts`, `tests/ad-campaign-client.test.ts`): **23 passed, 0 failed, 0 skipped**.
  - Typecheck (`tsc --noEmit` + `tsc -p tsconfig.web.json --noEmit`), ESLint `--max-warnings=0`, and `git diff --check`: **0 errors/warnings**.
  - Two independent cross-family reviews run on the diff: **Kiro `claude-haiku-4.5`** and **Kiro `deepseek-3.2`** (`opencode/deepseek-v4.1-flash-free` timed out at 120s). Every blocker raised by both models was checked directly against the source code and found to be already satisfied (atomic transaction, PK `id` filter in `updateMany`, campaign upserted before `paymentOrder` in replica sync, `readOrder` validates exact `receipt`/`amount`/`currency`, `saveLocalCampaign` routes edits through `updateBudget()`, `ad-campaign-confirm.test.ts` verifies `saved.fundedPaise === 100n` on primary). Two minor clarity nits noted (comment mentioning legacy `razorpayOrderId` compatibility, asserting `amount`/`currency` in the new test mock).
  - Caveat: manual browser trace for rejection + pending → captured recovery can be exercised during the A5 release gate alongside Redis-unavailable recovery.

### A5. Tighten money handling and close the Plan A release gate

**Goal**  
Make money formatting, delivery estimates, and retry inputs predictable and verify the complete checkout path.

**What changes**

- `lib/advertise/campaign-budget.ts` — Format negative paise with one leading sign and normalize fractional paise to an integer before rendering. Clamp estimates for budgets below 50 paise to zero.
- `src/routes/ad-campaigns.ts` and `scripts/ad-campaign-order.test.ts` — Validate supplied `retryAttempt` values against the existing positive safe-integer and reservation rules. Cover missing, malformed, fractional, out-of-range, and stale values before provider creation.
- `tests/ad-campaign-budget.test.ts` and `tests/campaign-payment.test.ts` (**new**) — Cover negative and fractional paise, the 49/50-paise boundary, and `CampaignPayment` transitions through preparing, rejected, pending, and captured, including a stale response after capture. Include the draft R2 failure test from A1 in the release check.

**How to verify**

```sh
pnpm typecheck
pnpm lint --max-warnings=0
HODIVO_TEST_CAMPAIGN_RESERVATION=1 pnpm exec node --import ./tests/css-module-hook.mjs --import tsx --test --test-concurrency=1 scripts/ad-draft.test.ts scripts/r2-client.test.ts scripts/ad-campaign.test.ts scripts/ad-campaign-order.test.ts scripts/ad-campaign-confirm.test.ts scripts/ad-campaign-payment.test.ts tests/ad-campaign-budget.test.ts tests/ad-campaign-client.test.ts tests/campaign-payment.test.ts
git diff --check
```

On a release-equivalent local stack, follow draft save → campaign creation → Razorpay Test Mode confirmation → **My ads**. Repeat with Redis unavailable at capture, restore Redis, and use **Check payment** to exercise the existing recovery path. Verify one primary credit, outbox publication, worker consumption, and replica readback separately.

**Exit gate**  
Approve Plan A for shipment after focused tests, lint, typecheck, and the end-to-end checks pass. After authorized deployment, verify the running frontend, API, and worker revisions and the approved checkout flow. Record live evidence before starting Plan B implementation.

**Status & What Actually Happened — Done (`290ff62`)**

- _What changed:_
  - `lib/advertise/campaign-budget.ts` — Updated `formatCampaignMoney()` to round finite fractional paise (`Math.round`), return `'₹0.00'` for non-finite values and `-0`/`-0.2`, and split the minus sign before `BigInt` conversion (e.g., `-150` → `'-₹1.50'`). Updated `getCampaignDelivery()` to truncate finite paise (`0` for non-finite) and clamp `views`, `clicks`, and `viewsWithOneClick` to `0` below `CLICK_COST_PAISE` (`50`).
  - `src/routes/ad-campaigns.ts` — Extracted exported `parseRetryAttempt(body)` accepting `undefined`/`{}` (fresh attempt) or `{ retryAttempt: <safe int 1..2147483646> }`, returning `null` for malformed, array, extra-key, fractional, or out-of-range inputs so `POST /api/ad-campaigns/:id/checkout` responds `400` before touching Razorpay.
  - `app/advertise/campaign-payment.tsx` — Extracted exported `applyPaymentConfirmationState(currentConfirmed, incoming)` and wired `CampaignPayment` to use it so a stale non-`captured` response never downgrades an already `funded` campaign.
  - `src/lib/ad-campaign.ts` — Clarified the `campaignSummary()` comment on `checkoutStarted` to note backward compatibility with legacy `razorpayOrderId`. (A4 review nit.)
  - `tests/ad-campaign-budget.test.ts` — Added negative, fractional, `-0`/`-0.2`, `NaN`/`Infinity` formatting tests and the `49`/`50`-paise delivery floor tests.
  - `tests/campaign-payment.test.ts` (**new**) — Covered `applyPaymentConfirmationState()` (`pending`, `failed`, `awaiting`, `captured` with/without summary, and stale responses after capture) plus `CampaignPayment` SSR markup (`awaiting-payment` modes and `funded` summary).
  - `scripts/ad-campaign-order.test.ts` — Asserted `body.amount === 100` and `body.currency === 'INR'` in the recovery POST mock (A4 review nit), and added a Fastify `app.inject` test for `parseRetryAttempt()` and `/api/ad-campaigns/:id/checkout` validation and stale `retryAttempt` handling (before reservation: `404`, 0 POSTs; after rejected reservation: `200` returning existing `rejected` state, 0 new POSTs).
  - Plain-English comments added on all new and updated functions explaining what they do and why.
- _Why we did it this way:_
  - Splitting the negative sign and rounding before `BigInt()` fixes `₹0.-50` rendering bugs and prevents runtime crashes on fractional/non-finite inputs.
  - Clamping all estimates to `0` below `50` paise prevents negative or misleading view/click counts below the cost of a single click.
  - Extracting `parseRetryAttempt()` and `applyPaymentConfirmationState()` keeps route validation and stale-response protection easy to read and directly unit-testable without adding new npm dependencies.
- _Verification & reviews:_
  - `pnpm typecheck`: **0 errors**.
  - `pnpm lint --max-warnings=0`: **0 errors, 0 warnings** (entire repo).
  - `git diff --check`: **clean**.
  - Full ad campaign & payment suite (`HODIVO_TEST_CAMPAIGN_RESERVATION=1` against isolated local primary `127.0.0.1:55432` and replica `127.0.0.1:55433`): **64 passed, 0 failed, 0 skipped**.
  - Local stack health check: web (`http://localhost:8080/api/health`) and API (`http://127.0.0.1:8081/health`) both **ok**.
  - Two independent cross-family reviews run on the diff:
    - **Kiro `claude-haiku-4.5`**: **`VERDICT: PASS`** (`0.14` credits, 17s), zero blockers (minor nit: redundant `'retryAttempt' in body` after `Object.hasOwn`).
    - **Kiro `deepseek-3.2`**: flagged two blockers that were verified directly against the code and found false (`Object.hasOwn({ retryAttempt: undefined }, 'retryAttempt')` is `true` and non-number still returns `null`; `AdCampaignSummary['status']` is strictly `'awaiting-payment' | 'funded'`, not `'exhausted'`). `Number.MAX_SAFE_INTEGER` is already tested in `tests/ad-campaign-budget.test.ts`.
  - Remaining manual release checks before starting Plan B: end-to-end browser Test Mode checkout + Redis-unavailable capture/recovery walkthrough, live R2 `CopyObject` check on staging/prod (local dev uses `/tmp/hodivo-local-ad-artwork/`), and written B1 legal/tax/ops sign-offs.

## Plan B · Ship second · Hodivo-only ad credits and pay only the difference

### Owner decisions (2026-12-30)

These override the steps below where they differ.

- **Refunds are manual.** Pausing or deleting an ad returns unused budget to the balance, never automatically to the bank. An advertiser can ask through the contact page.
- **B1 no longer blocks the build.** Open risks: GST still applies, a dispute can take money back, and the RBI closed-system position is unconfirmed.
- **One balance, a budget per ad.** Unused budget can be moved from one ad to another through the balance.
- **The balance never goes below zero**, and one payment is never credited twice.
- **A funded campaign runs immediately.**
- **Automatic refill is wanted** (recurring payment), after manual top-up works.

### Proposed schema (approved for step 1)

Step 1 covers the first two rows and step 2 the payment order. The rest belongs to later steps.

| Model                           | Change                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AdWallet` (new)                | `authUserId` key, `balancePaise` with a database check `>= 0`                                                                                                |
| `AdWalletEntry` (new)           | Append-only: kind (top-up, allocate, release, refund, adjustment), signed `amountPaise`, optional `campaignId`, unique `idempotencyKey`, `balanceAfterPaise` |
| `AdCampaign`                    | `fundedPaise` means allocated budget; check `spentPaise <= fundedPaise`; add `artworkRemovedAt`                                                              |
| `AdCampaignPaymentOrder`        | `campaignId` optional; add `authUserId` and purpose (campaign or top-up)                                                                                     |
| `AdPaymentMandate` (new, later) | Provider customer and token, status, limit, refill threshold and amount                                                                                      |

- Pause and release can happen in one locked transaction: `recordAdDeliveryEvent` already rejects charges for a campaign that is not active.
- Write tests first for: double credit, concurrent allocation, negative balance, release twice, refund.

### Live migrations

Applied to Neon and the replica on 2026-12-30. Never edit these files; correct them with a new migration.

- `20261230120000_add_ad_wallet`
- `20261230130000_add_ad_wallet_funding`
- `20261230130100_validate_ad_wallet_funding`
- `20261230140000_add_ad_delivery_destination`
- `20261230150000_add_ad_delivery_artwork`

Still to apply: `20261230160000_add_ad_campaign_artwork_removed` ([step 4](#step-4-daily-image-cleanup-2026-12-30)).

### Step 1: wallet ledger (2026-12-30)

Built, not yet deployed. This replaces B2's `AdCreditAccount` names and its `src/lib/ad-credit-ledger.ts` path.

**What was built**

- `AdWallet` and `AdWalletEntry` in `prisma/schema.prisma`, with migration `20261230120000_add_ad_wallet`. The database itself refuses a negative balance.
- `postWalletEntry` in `src/lib/ads/wallet-ledger.ts`: the only code that may write either table.
- `scripts/ad-wallet-ledger.test.ts`: signs, repeats, conflicts, overdraw, amounts up to the 64-bit limit, rollback, and pairs of posts where the second is proven to wait for the first, against a real local PostgreSQL.

**Why this way**

- **The caller owns the transaction**, so step 2 can fund a campaign and take the money in one commit.
- **Two transaction locks, user then key.** A row lock cannot protect a wallet or key that does not exist yet. The key lock also stops two users racing with one key from raising a unique violation, which would abort the caller's transaction.
- **READ COMMITTED only.** The locks are safe only at this level (PostgreSQL's and Prisma's default), where each statement sees what the previous lock holder committed. A stricter level keeps an older view of the balance, so `postWalletEntry` throws there instead of posting.
- **Above the 64-bit limit is `invalid`.** Nothing is written, so an impossible amount cannot abort the caller's transaction.
- **`AdWallet.authUserId` has no foreign key** (changed in step 2, before release), so the money history survives a deleted account.
- **A refusal is a returned outcome, not an error**, so the caller can still commit or answer the user.
- **`campaignId` has no foreign key**, so history survives a deleted campaign.

**What was borrowed**

These are ideas from general knowledge of the designs; no code was copied and their docs were not re-read for this step.

- Stripe: a repeated idempotency key returns safely, and the same key with different details is refused. Its customer balance transactions also store the balance after each entry.
- Double-entry ledgers such as TigerBeetle and Modern Treasury: entries are never edited; a mistake is fixed with a new `ADJUSTMENT`. We kept one signed entry per movement, because there is only one kind of account today.

**Still missing**

- Replica projection and outbox event. Step 2 reads the balance from primary instead.
- Append-only is a code rule. The database does not block an update or delete of an entry.
- The locks prevent double posting and overdraw, not every deadlock. A caller must lock in one order (campaign, then wallet) and post for only one user per transaction. PostgreSQL ends a deadlock by failing one request, which can be retried with the same key.
- The migration must be applied by hand to Neon and the replica (done, see [Live migrations](#live-migrations)).

### Step 2: add money, fund an ad, release it (2026-12-30)

Built, not yet deployed. Backend only, off unless `HODIVO_AD_WALLET_ENABLED=1` (exactly `1`). Off, the new routes answer 404 and pause, resume, delete and checkout work as before.

**What was built**

| Request                                                        | Result                                                                                               |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /api/ad-wallet`                                           | Own balance and the last 50 entries                                                                  |
| `POST /api/ad-wallet/topups` `{amountPaise, requestId}`        | Creates or returns the Razorpay order, ₹1 to ₹1,00,000                                               |
| `POST /api/ad-wallet/topups/:id/confirm`                       | Credits a captured payment, from the signed callback or by asking Razorpay                           |
| `POST /api/ad-campaigns/:id/budget` `{budgetPaise, requestId}` | Sets the ad's total budget and moves the difference; 409 with `shortfallPaise` if the balance is low |
| Existing pause, resume, delete                                 | Pause and delete return unused money; resume takes the rest of the budget again, or answers 409      |

- `src/lib/ads/payment-order.ts`: order and payment code moved out of `ad-campaign-payment.ts`, now shared by campaign orders and top-ups.
- `src/lib/ads/wallet-topup.ts`, `campaign-funds.ts`, `campaign-wallet-budget.ts`, `wallet-request.ts` and `src/routes/ad-wallet.ts`: the new behaviour.
- Migration `20261230130000_add_ad_wallet_funding`: payment orders may have no campaign, applied budget requests are saved, and the database enforces spent <= funded <= budget. The old check refused to release an ad that had spent under ₹1. `20261230130100_validate_ad_wallet_funding` then checks the existing rows.
- `scripts/ad-wallet-funding.test.ts`: races, replays, late payments, releases and ownership against local PostgreSQL.

**Why this way**

- **A payment is credited by its Razorpay payment ID**, so confirm, recovery and webhook can all report it and only one entry is posted.
- **`requestId` is the order's ID and receipt.** A double click finds the same order. After a rejected order, or one stuck in `preparing`, the client starts again with a new `requestId`.
- **Money for a campaign that no longer needs it goes to the balance.** If an ad was funded from the balance, paused, deleted or given a smaller budget while Checkout was open, the captured payment becomes a top-up. Except for a paused ad, this holds with the switch off too, so a rollback cannot trap a late payment in a deleted ad.
- **Test money never becomes live balance.** Outside local development the wallet accepts live payments only. An ad funded by a test payment, or by hand with no payment behind it, keeps its old rules there: no budget change, no release on pause, no delete while funded. This needs no second balance per mode. It relies on a development process never being pointed at the live database.
- **An ad the wallet has touched is never offered direct Checkout**, even after its money was released. Its budget comes from the balance on resume, so a direct payment would only be diverted there.
- **Every applied budget request is saved** in `AdCampaignBudgetRequest`, in the same transaction, even when no money moved. The ledger alone was not enough: it has no entry for such a request, so a late retry brought the old budget back. The same `requestId` with another budget answers 409.
- **A repeated top-up asks Razorpay before Checkout may open**, with the same check campaigns use (`openCheckout`). It answers `ready`, `pending` (payment in progress, or not yet verified: call confirm), `paid`, `preparing` or `rejected`.
- **A paid top-up is credited by the webhook even with the switch off** or the account deleted. The switch stops new payments, not money already taken.
- **Resume takes only what is missing** (`budgetPaise - fundedPaise`), so an ad paused before the switch, which still holds its money, does not pay twice.
- **A paused ad may get a new budget.** Otherwise an advertiser with a low balance could not lower it and resume. The money moves at once; the ad stays paused.
- **Rejected ads are unchanged:** no budget change, and no delete while they hold money.
- **Lock order is campaign, then wallet**, in one READ COMMITTED transaction.

**Deployment**

1. Apply all three wallet migrations to Neon and to the replica before the new code runs. Prisma reads the new columns even with the switch off, and the replica needs the new check or sync fails.
2. Before that, on Neon, list ads holding more than their budget: `SELECT "id", "budgetPaise", "fundedPaise" FROM "AdCampaign" WHERE "fundedPaise" > "budgetPaise";`. The code cannot create one, but a hand-seeded ad can be: the local database had one (budget ₹1, funded ₹10). Correct each one by hand first: decide its true budget, at least the funded amount. The migration never edits a budget. If such a row exists it stops with a clear message before changing anything; correct the row, run `prisma migrate resolve --rolled-back 20261230130000_add_ad_wallet_funding` and deploy again. The live rows have not been checked. The check runs before the tables are locked, so deploy at a quiet time; a bad row created in between makes the third migration fail, and it needs the same correction.
3. The second migration briefly locks `AdCampaign` and `AdCampaignPaymentOrder` and gives up after 5 seconds. If it does, nothing is left behind: run `prisma migrate resolve --rolled-back 20261230130000_add_ad_wallet_funding` and deploy again. It adds the checks as `NOT VALID`; the third migration reads the existing rows without blocking writes.
4. Deploy with `HODIVO_AD_WALLET_ENABLED` unset. `docker-compose.prod.yml` already passes it to the API.
5. Turn it on only when the screens ([step 5a](#step-5a-wallet-screens-on-my-ads-2026-12-30)) are deployed. Top-ups also need the live Razorpay keys, the live webhook, and `HODIVO_RAZORPAY_LIVE_PILOT_CHECKOUT_ENABLED=1`.
6. To roll back, unset the switch and keep this code. Older code cannot read a top-up order, so its webhook would fail and the payment would wait uncredited.

A local database that already ran step 1 still has the old foreign key. Run `ALTER TABLE "AdWallet" DROP CONSTRAINT IF EXISTS "AdWallet_authUserId_fkey"` on primary and replica, or recreate them. One that ran the first version of the step 2 migration must be recreated.

**Money risks and gaps**

- **Balances carry no TEST or LIVE mode.** This is safe only because production has never held wallet rows and never credits test money. Do not switch a database used with test keys over to live keys without reconciling it first. Do not just empty `AdWalletEntry` and `AdWallet`: that erases the release history that stops an old Checkout reopening on a released ad. Use a fresh database, or settle each affected ad and its payment order before clearing.
- **Refunds and disputes made at Razorpay do not reduce the balance.** Until this is built, whoever refunds must first post a `REFUND` entry by hand, or the advertiser keeps the credit as well. There is no admin tool for it.
- **A payment partly refunded before it was credited is never credited** (existing rule for campaigns too).
- **Deleting an account still deletes its campaigns**, their payment records and any unused money inside them. Release each ad first. No code deletes accounts today.
- **An abandoned payment relies on the webhook.** No job looks for top-ups that were paid but never confirmed.
- **An unpaid ad that is paused takes its full budget from the balance on resume**, because it looks the same as a released one. The screen must say so.
- **Existing rule, unchanged:** where the test webhook is configured, a test payment can still fund an ad directly. Production does not pass that secret today.
- **Turning the switch off after use freezes balances.** Released ads can resume but will not be shown, because they hold no money.
- Not built: screens, admin view of balances, refill, GST invoices, replica copy of the wallet, and a reconciliation of the ledger against Razorpay.

### Step 3: edit a running ad (2026-12-30)

Built, not yet deployed. Not behind the wallet switch. Two migrations, `20261230140000_add_ad_delivery_destination` and `20261230150000_add_ad_delivery_artwork`.

**What was built**

`POST /api/ad-campaigns/:id/creative` `{draftId}` puts one of the owner's saved drafts on their existing ad and returns the usual campaign summary. The draft is made and checked by the existing draft API. It has the same session, origin and availability checks as `POST /api/ad-campaigns`.

| Case                                                                                                     | Answer                        |
| -------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Applied, or the same request again                                                                       | 200                           |
| Body is not exactly one valid `draftId`                                                                  | 400                           |
| Unknown, deleted or another owner's ad                                                                   | 404                           |
| Draft missing, submitted, expired, changed meanwhile, without its image, or already used to create an ad | 404                           |
| Ad rejected by an admin                                                                                  | 409                           |
| Campaign setup off, or the image could not be copied                                                     | 503, the old ad keeps running |

- `src/lib/ads/campaign-edit.ts` holds the logic. `src/lib/ads/usable-draft.ts` holds the draft rules, now shared with creating a campaign.
- Only the creative changes: text, link, format, sizes and image. Budget, money, counts, payment records and the paused or active state stay as they are.
- `scripts/ad-campaign-edit.test.ts` runs against local PostgreSQL.

**Why this way**

- **A new image is a new file.** It gets a random name in the campaign's folder, saved as `artworkFile` in the campaign's `creative`. Without that field the image is `artwork.json`. The replica may still point at the old file, so it is never overwritten or deleted.
- **Copy first, then commit.** The ad row and the draft change in one transaction, under the same campaign lock as pause and budget. If the edit is refused, the new file is removed. If the save fails without a clear answer, the file stays: the edit may have been saved, and the replica may already use it.
- **The draft remembers the ad** (`appliedToCampaign` in its `creative`). A late retry of an older edit therefore succeeds without bringing the older ad back. My ads leaves these drafts out, because the edit is live, not in review.
- **A click opens the link of the ad that was shown.** `AdDelivery.destinationUrl` is saved when the ad is placed. Without it, an advertiser could send a visitor to a domain they never saw. Older deliveries have no value and use the ad's current link.
- **Image URLs name their file** (`?v=`, for visitors, owner and admin; `artworkRevision` in the ad details). A page opened before an edit keeps its own image, and no cache can show the old image for the new ad. The name must be `artwork.json` or a UUID and is read only inside that ad's folder. The balance, active and ownership checks still apply. A URL without `v` returns the current image.
- **Visitors get a replaced image only if it was shown to someone.** `AdDelivery.artworkFile` records the image at placement. A file that is not the current one is served only while such a delivery is open (30 minutes); anything else is refused before storage is read. An image replaced before it was ever shown stays private. The public image route allows 300 requests a minute per visitor address.
- **One draft feeds one ad.** An edit locks the campaign first, then the draft; creating an ad locks only the draft (`lockUnchangedDraft`). Whichever reaches the draft second is refused. Repeating a creation still returns the ad it made.

Known limit: a delivery issued before the `artworkFile` migration has no recorded file. If its ad is edited within that delivery's 30 minutes, the replaced image returns 404. Accepted: no edit screen exists at release.

**Deployment**

1. Apply both migrations to Neon and the replica before the new code runs. Each adds one empty column, so the old code keeps working.
2. Each briefly locks `AdDelivery` and gives up after 5 seconds. If one does, it leaves nothing behind: run `prisma migrate resolve --rolled-back <its name>` and deploy again.

**What step 4 cleanup had to do** (built, see [step 4](#step-4-daily-image-cleanup-2026-12-30))

- Read `artworkFile` on the primary. For an ad that still shows, keep that file (or `artwork.json` without the field) and delete the other files in its folder only after the replica has the edit and any copy in progress has finished. Pages already open also still ask for the old file. An age limit such as one day covers all three. This also removes files left by failed saves.
- For a paused or deleted ad, delete the whole folder. `removeAdArtwork('campaign', ...)` deletes only `artwork.json` from R2, so list the folder instead.
- Delete the images of applied drafts too. Today's draft cleanup skips every submitted draft.

**Risks and gaps**

- **No review before an edit goes live**, as for new ads. Admins see the new version in their list, but nothing marks an ad as edited and old versions are not kept.
- **An image that loads more than 30 minutes after its ad was placed** fails if the ad was edited meanwhile, and the page shows the text ad instead.
- **Rollback:** older code ignores `artworkFile` and would show the first image with the new text, or none if the ad began as text. Keep this code once an edit is live.
- **Until the step 4 cleanup is switched on, every image edit leaves one file behind.** A crash or an unclear failure can leave an unused one.
- Not built: the edit screen.

### Step 4: daily image cleanup (2026-12-30)

Built, not yet deployed, and off by default. One migration, `20261230160000_add_ad_campaign_artwork_removed`, adds `AdCampaign.artworkRemovedAt` (marked before the files go) and `artworkFilesGoneAt` (no file is left). Backend only.

**Rules**

| What                                              | Removed when                                                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Unsubmitted draft: images and record, every owner | Untouched for 7 days, or deleted by its owner                                                                                     |
| Images of a draft applied as an edit              | 7 days after the edit; the record stays, because it remembers the edit                                                            |
| Every image of a paused, rejected or deleted ad   | 10 days after that, with no open delivery, and the replica also shows it stopped. An edit of a paused ad starts the 10 days again |
| An image that an edit replaced                    | File at least 1 day old, last edit at least 1 day ago, not shown by an open delivery, not current on the replica                  |

- An image ad whose images were removed answers 409 on resume and asks for a new image, before any money moves. An edit with a new image clears both columns. An edit to a text ad can also resume.
- Campaign summaries and details carry `artworkRemovedAt` while an image ad needs a new image, otherwise null.
- The logic is `src/lib/ads/image-cleanup.ts`, the job `scripts/cleanup-ad-images.ts`, the test `scripts/ad-image-cleanup.test.ts`.

**Switch:** `HODIVO_AD_IMAGE_CLEANUP`

| Value         | Effect                                                             |
| ------------- | ------------------------------------------------------------------ |
| `delete`      | Deletes                                                            |
| `report`      | Logs one `ad_image_cleanup_would_delete` line per item, no changes |
| Anything else | Does nothing                                                       |

**Why this way**

- **The ad is marked first, then its files go.** The mark is made under the campaign's row lock after its state is read again, so a resume either comes first and keeps the image, or is refused. No lock is held while files are deleted.
- **A new delivery must show the ad's current image**, checked on the primary under the campaign's lock. A replica that is behind can therefore not bring a replaced or removed image back. While the replica is behind, a slot that picks an ad with an edited image stays empty.
- **An ad the replica does not have, or a replica that cannot be read, keeps its files.**
- **Draft files are listed before the draft is claimed, and only those are deleted.** The draft list request also cleans drafts; if one cleaner stalls, a draft that its owner saved again keeps its new files.
- **A draft with a file uploaded in the last hour is left for a later run**, because a save uploads before it writes the draft. The record goes only when its folder is empty, so a later run still finds any file.
- **A campaign someone else is changing is skipped** until the next run.
- **A new file that is not the ad's own is kept**: an edit may be saving it at that moment.
- **A failed deletion is logged and the run continues.** Every later run tries again until the files are gone. The job then exits with 1.
- **Without storage settings the job stops with an error.** Otherwise every folder would look empty and ads would be marked while their files stay.
- Work is done 100 records at a time. Each stopped or edited ad costs one storage listing.

**Deployment**

1. Apply the migration to Neon **and** the replica before the new code runs. Prisma reads the new column at once, and the sync worker writes it. It locks `AdCampaign` briefly and gives up after 5 seconds. If it does, run `prisma migrate resolve --rolled-back 20261230160000_add_ad_campaign_artwork_removed` and deploy again.
2. Copy the new `HODIVO_AD_IMAGE_CLEANUP` line of `docker-compose.prod.yml` to `/opt/hodivo` by hand; a release does not sync that file. Check there that the API also receives the `AD_ARTWORK_R2_*` and R2 endpoint settings: the file in this repo does not pass them.
3. Run it once with `HODIVO_AD_IMAGE_CLEANUP=report` in `.env.ec2` and read the lines it logs.
4. Only when no older API version is running, set `delete` and add the host cron entry, next to the job visitors one and with the same kind of lock (server clock, daily):

   ```cron
   15 3 * * * cd /opt/hodivo && flock -n /tmp/hodivo-ad-images.lock docker compose --env-file .env.ec2 -f docker-compose.prod.yml run --rm --no-deps -T aptus-api node --dns-result-order=ipv4first --no-network-family-autoselection --import tsx scripts/cleanup-ad-images.ts
   ```

   It runs in its own short-lived container, so it cannot use up the API's memory.

5. To stop it, clear the switch or remove the cron line. Deleted images cannot be restored.

**Risks and gaps**

- **Older API code does not know the mark** and would resume an ad without its image. Turn cleanup off before rolling back.
- **An unused file from a crashed first edit** stays until its ad has been stopped for 10 days. If the ad was already cleaned, it stays until a later edit.
- **Once an owner-deleted draft is cleaned, an editor still open on it can save it again** as a new draft.
- **Images on a server's own disk** (from before R2) are not reached from the separate container.
- Real R2 was not exercised; the tests use local files and a simulated R2 listing.
- Not built: the screen that shows the removed image and asks for a new one.

### Step 5a: wallet screens on My ads (2026-12-30)

Built, not yet deployed. Shown only while `GET /api/ad-wallet` answers; with the switch off (404) both screens stay as they were.

**What was built**

- My ads: an "Ad balance" card with the amount, "Add money" and the last five movements (`ad-balance-card.tsx`, `add-money.tsx`).
- Ad page: a "Budget" card with budget, spent and left, to start the ad or change its budget from the balance (`[id]/ad-budget-control.tsx`). Pause, resume and delete say how much money moves. A low balance says how much is missing and offers "Add money".
- `lib/advertise/ad-wallet-client.ts` and `use-ad-wallet.ts` hold the client calls. The money input and the payment alert are now shared with campaign setup and direct Checkout.
- One backend addition: `GET /api/ad-campaigns/:id` returns `usesWallet` while the switch is on.

**Why this way**

- **`usesWallet` comes from the server**, using the same rule as pause and delete. The screen cannot tell a test-funded ad from a wallet ad, and would promise money back that the server refuses to return.
- **A retry of the same amount keeps its `requestId`.** A new one is made for another amount, after success, or when Razorpay never created the order.
- **Once Checkout has opened, an unclear answer counts as pending** and only "Check payment" is offered. Only a capture, a failure, or closing Checkout with no payment listed unlocks "Pay".
- **The unfinished payment is kept in `localStorage` per user** (`pending-topup.ts`) and checked before "Pay" is offered again, after a reload and in other tabs. After 15 minutes "Start a new payment" appears, so nobody is blocked for ever; if both arrive, both are credited.
- **No direct Checkout on these screens while the wallet is on.** An ad with an earlier Checkout keeps "Check payment". If the balance fails to load, direct payment stays hidden too.
- **A released ad reads "Paused"**, not "Awaiting payment", so it can be resumed.

**Still missing**

- Another device or browser does not know about an unfinished payment. The webhook still credits it.
- `/advertise/new` still pays by direct Checkout.
- A real Razorpay payment was not tried; the browser check used a stand-in.

### Payment receipt email (2026-12-30)

Each captured payment sends one email from `contact@hodivo.app`: an ad payment links to that ad, a wallet top-up (or a late payment that went to the balance) links to My ads. Code: `src/lib/ads/payment-email.ts`, using the sender and the designed layout the job alerts already use.

- Sent by the one call that records the money, after its transaction commits, so confirm, recovery and the webhook together send it once.
- The payment request does not wait for it, and a failed email never fails a payment.
- Sent through Resend first, then Brevo, then Mailtrap. The next one is tried only when a key is missing or a quota is used up, not after other errors, so one receipt is never sent twice. Resend's 100 a day is shared with the job alerts. Mailtrap has not verified `hodivo.app` yet, so it cannot send until that is done.
- Needs `RESEND_API_KEY`, `BREVO_API_KEY` or `MAILTRAP_API_TOKEN` for `aptus-api`, in the server's `.env.ec2` and compose file. Without one the failure is logged (`ad_payment_email_failed`) and nothing is sent.
- Still missing: no retry. A failed send, or a restart right after the payment, loses that email. Nothing is sent when an ad is funded from the balance, paused or finished.

### B1. Approve the legal, tax, and operating model

**Goal**  
Agree how Hodivo may sell, account for, refund, and reconcile ad credits before implementing wallet behavior.

**What changes**

- `docs/AD_CHECKOUT_AND_WALLET_PLAN.md` (this document) — Record counsel’s RBI closed-system assessment and Razorpay’s written position for credits usable only for Hodivo’s own ad services. Confirm treatment of transfers, cash redemption, and refunds to the original payment method. [RBI closed-system guidance](https://www.rbi.org.in/commonman/Upload/English/Notification/PDFs/16MC9102DB7D5FE742CCB5D0715A77F6666E.PDF#page=5)
- In the same document, record the CA’s decisions on GST for advances, receipt vouchers, invoice timing, credit or refund vouchers, and how the customer-facing amount due is calculated. [CGST Act](https://cbic-gst.gov.in/hindi/CGST-bill-e.html) · [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html)
- Record the operating policy for partial and full refunds, disputes, already-spent credit, fees and losses, and who can approve adjustments. Specify signed webhook events, deduplication, out-of-order handling, holds and reversals, and reconciliation ownership. [Razorpay webhook documentation](https://razorpay.com/docs/webhooks) · [Razorpay dispute documentation](https://razorpay.com/docs/payments/disputes)

**How to verify**

Walk counsel, the CA, Razorpay, and the operations owner through four cases using concrete rupee amounts: unused top-up refund, partial refund after spend, chargeback after delivery, and a refund webhook delivered twice. Record the expected customer balance, campaign funds, tax documents, and operations action for each.

**Exit gate**  
Obtain written sign-off and freeze the approved balance, tax, refund, and dispute semantics before schema work.

### B2. Add a Neon credit account, append-only ledger, and replica projection

**Goal**  
Make every change in available ad credit, campaign allocation, spend, or held funds auditable and replay-safe.

**What changes**

- `prisma/schema.prisma` and `prisma/migrations/<timestamp>_add_ad_credit_ledger/migration.sql` (**new migration**, timestamp assigned at implementation) — Add an advertiser-owned `AdCreditAccount` and append-only `AdCreditLedgerEntry` for top-up, allocation, spend, release, hold, and reversal. Use integer INR paise, database constraints, and unique business-event identifiers. Define opening balances for existing advertisers without converting legacy campaign funds into new wallet credit.
- `src/lib/ad-credit-ledger.ts` (**new**) and `src/lib/sync-outbox.ts` — Post entries and balance changes in one Neon primary transaction with the outbox record. Keep corrections as compensating entries. Define an owner-scoped read projection.
- `src/worker/sync-worker.ts` and `scripts/sync-worker.test.ts` — Apply the projection to the slave DB through the existing Redis Streams consumer. Make replay idempotent and prevent older events from overwriting newer balances.
- `scripts/ad-credit-ledger.test.ts` (**new**) — Test ledger arithmetic, constraints, duplicate events, transaction rollback, and reconciliation between ledger totals and projected balances.

**How to verify**

```sh
pnpm dev:local setup
pnpm exec prisma validate
pnpm exec node --import tsx --test --test-concurrency=1 scripts/ad-credit-ledger.test.ts scripts/sync-worker.test.ts
```

Verify the migration on both local databases. Hold the worker while posting a credit, then resume and replay the event. Check the primary ledger, worker application, and owner-scoped slave DB balance independently.

**Exit gate**  
Approve after the schema and event contract are frozen, primary totals reconcile from ledger entries, and the replica converges after interruption and replay.

### B3. Allocate atomically and collect only the shortfall

**Goal**  
Fund the full campaign budget once while charging Razorpay only for the difference and preserving available credit when checkout is cancelled.

**What changes**

- `prisma/schema.prisma` and `prisma/migrations/<timestamp>_add_ad_credit_checkout/migration.sql` (**new migration**, timestamp assigned at implementation) — Persist the frozen campaign budget, quoted wallet contribution, exact Razorpay shortfall, and payment purpose on the order path. Preserve legacy order handling.
- `src/lib/ad-credit-ledger.ts`, `src/lib/ad-campaign-reservation.ts`, `src/lib/ad-campaign-payment.ts`, and `src/routes/ad-campaigns.ts` — Make funding decisions against primary under consistent account and campaign locks. When credit covers the full budget, allocate it immediately and skip provider order creation. For a shortfall, freeze the quote and create a Razorpay order for that amount while leaving existing credit available. After verified capture, post the top-up once and allocate the full budget in the same transaction when sufficient funds remain.
- `src/routes/razorpay-test-webhook.ts` and `src/lib/razorpay-test.ts` — Reuse the verified payment path for confirmation and webhooks. Route by payment purpose and mode, deduplicate captures, and apply the B1 refund and dispute rules with compensating ledger entries.
- `scripts/ad-credit-checkout.test.ts` (**new**) — Cover exact balance, shortfall, cancellation, two concurrent campaigns, mismatched capture, refund and dispute replays, and credit consumed between quote and capture.

If another campaign spends available credit while the modal is open, credit the verified top-up once and return a state that calls for a fresh quote when the full budget can no longer be allocated. Keep the campaign unfunded until full allocation succeeds.

**How to verify**

```sh
pnpm exec node --import tsx --test --test-concurrency=1 scripts/ad-credit-checkout.test.ts scripts/ad-credit-ledger.test.ts scripts/ad-campaign-confirm.test.ts
```

With a ₹700 wallet and a ₹1,000 budget, check that Razorpay receives ₹300. Cancel and confirm ₹700 remains available. Complete a fresh checkout and verify one ₹300 credit and one ₹1,000 allocation. Race two campaigns against the same ₹700 balance and inspect primary ledger totals and both campaign states.

**Exit gate**  
Approve after concurrent tests prove that available credit cannot be double-spent, capture cannot credit twice, and a campaign cannot become funded for less than its full budget.

### B4. Drain in-flight delivery before releasing credit

**Goal**  
Pause delivery safely and return unused allocation to the wallet only after outstanding delivery charges are resolved.

**What changes**

- `src/lib/ad-delivery-pilot.ts`, `src/lib/ad-delivery-ledger.ts`, and `src/routes/ad-delivery.ts` — Stop issuing new tokens when a campaign pauses. Account for outstanding tokens using their validity window and settled or expired state. Accept eligible in-flight charges once against allocated funds and reject late or replayed charges according to the frozen token contract.
- `src/routes/ad-campaigns.ts`, `src/lib/ad-campaign.ts`, and `src/lib/ad-credit-ledger.ts` — Serialize pause, settlement, release, and resume with the same funding locks. Release residual allocation once after all outstanding tokens settle or expire. Before resume, verify or restore sufficient allocation through the funding path.
- `scripts/ad-delivery-routes.test.ts`, `scripts/ad-delivery-ledger.test.ts`, and `scripts/ad-credit-ledger.test.ts` — Cover token issuance racing with pause, settlement racing with release, expiry, repeated release, and resume after release.

**How to verify**

```sh
pnpm exec node --import tsx --test --test-concurrency=1 scripts/ad-delivery-routes.test.ts scripts/ad-delivery-ledger.test.ts scripts/ad-credit-ledger.test.ts
```

Issue two tokens, pause, settle one, expire the other, and request release twice. Check that new issuance stops immediately, the settled charge appears once, and the wallet receives the residual once. Spend the released credit elsewhere and verify resume requires the necessary funding.

**Exit gate**  
Approve after the delivery owner signs off on token settlement and expiry rules and the race tests show that released amounts cannot be charged or released again.

### B5. Show credit and amount due, then verify the advertiser flow

**Goal**  
Let advertisers understand and control credit use from campaign setup through payment, pause, release, and resume.

**What changes**

- `app/advertise/new/campaign-setup.tsx`, `app/advertise/campaign-payment.tsx`, and `lib/advertise/ad-campaign-client.ts` — Show available ad credit, the credit applied to the campaign, and the Razorpay amount due. Use the server quote for payment decisions, refresh an invalidated quote, and use a direct funding action when the amount due is zero.
- `app/advertise/my-ads/page.tsx`, `app/advertise/my-ads/my-ads.tsx`, and `app/advertise/my-ads/campaign-list.tsx` — Show the owner-scoped wallet projection and campaign balances. Add pause, release, and resume controls with clear feedback while delivery drains or balances sync.
- `tests/ad-credit-wallet-browser.test.ts` (**new**) and `scripts/ad-credit-checkout.test.ts` — Cover the visible split between credit and Razorpay, wallet-only funding, cancellation, pending capture, replay, release, and concurrent attempts from two tabs.

**How to verify**

```sh
pnpm typecheck
pnpm lint --max-warnings=0
pnpm test:web
pnpm exec node --import tsx --test --test-concurrency=1 scripts/ad-credit-ledger.test.ts scripts/ad-credit-checkout.test.ts scripts/ad-delivery-routes.test.ts scripts/ad-delivery-ledger.test.ts scripts/sync-worker.test.ts
git diff --check
```

On the release-equivalent local stack, verify the flow in `/advertise/new` and `/advertise/my-ads` with wallet-only, shortfall, and cancelled checkouts. Race two tabs, then pause a funded campaign with an outstanding token and verify its release after settlement. Interrupt the worker and confirm that the UI displays committed payment results accurately and that wallet balances converge after the worker resumes.

**Exit gate**  
Approve launch after B1 sign-offs, both database migrations, worker replay, Test Mode capture and refund checks, and end-to-end browser verification are recorded. After authorized deployment, verify running revisions and webhook delivery before approving a controlled live transaction.

---

Plan A steps **A1–A5** are committed (`8038eeb`, `7ceaa32`, `37c5bac`, `4c2f507`, `290ff62`). Plan B is built in the numbered steps above; **B1–B5** remain as background where the owner decisions do not override them.

**Known limit of image cleanup (final review, 2026-12-30):** both cleaners skip files uploaded in the last hour. If a first save stalled for over an hour between upload and database insert, while a second save of the same draft was stored and then deleted, the stalled draft could be saved without its image. Accepted as very unlikely; the reviewer (GPT-6.2 Sol) did not accept it. Run `report` mode and read its output before switching to `delete`.

**Known limits of the top-up screen (review by GPT-6.2 Sol, 2026-12-30, verdict: request changes, accepted by the lead):** (1) With Checkout left open in one tab for over 15 minutes, a second tab can start and pay another top-up; both are credited to the balance. (2) Reloading during an unpaid Checkout can keep Pay locked for up to 15 minutes, and **Check payment** may need a second press to show **Start a new payment**. A server-side list of unfinished top-ups would remove both.
