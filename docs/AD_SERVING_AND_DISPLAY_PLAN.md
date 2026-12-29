# Hodivo Direct Ad Serving, Owner Controls, and Dedicated Slot Plan

This plan sits **between Plan A and Plan B** in [AD_CHECKOUT_AND_WALLET_PLAN.md](AD_CHECKOUT_AND_WALLET_PLAN.md). It connects funded campaigns to:

1. **Private owner preview in My ads** (advertiser sees their exact creative, sizes, live status, and stats).
2. **Instant-active live serving on dedicated Hodivo ad slots** (no pre-launch review queue; starts showing as soon as payment is captured).
3. **Owner controls (`active` ↔ `paused`, plus `delete`)** and **admin-only moderation (`rejected` takedown)**.

> **Product decisions (Hemant — locked):**
>
> - **Branch:** `feat/direct-ad-serving` (branched from `feat/seo-and-titles` / PR #165).
> - **No pre-launch review queue:** As soon as payment capture succeeds (`fundedPaise > spentPaise`), a campaign goes straight to `active` and begins serving on **Hodivo’s own dedicated ad slots**. Update public copy (`public/llms.txt`, `lib/markdown-negotiation.ts`, `app/terms/page.tsx`) to state that ads go live automatically after payment and are subject to takedown only if annoying, misleading, or abusive.
> - **AdSense vs. Direct separation:** **AdSense** keeps its own dedicated slots (`googleAdIndices` / AdSense placements) and is never overwritten by Hodivo direct ads.
> - **Global slot matching + lightweight relevance:** Any active campaign can serve on **any dedicated Hodivo Direct Ad slot** across pages as long as its creative supports that slot’s size (`compact`, `tall`, or `wide`). When only one active campaign matches, show it across all matching slots. When multiple match, prefer campaigns whose headline/description/business name shares words with the current page/job context (random pick among matches; random fallback across all size-matching active campaigns when none match).
> - **0% house-promo skip:** Always serve paid ads when at least one eligible active campaign exists (remove the pilot’s `Math.random() < 0.2` skip). Show `<FeedPlacementPromo />` only when no eligible campaign is available.
> - **Pause-only for funded campaigns until Plan B wallet:** Hide and block **Delete** on funded campaigns while remaining balance > ₹0 (owners simply **Pause / Resume** to stop or restart delivery). Keep `deletedAt` nullable in the schema so delete unlocks cleanly once Plan B wallet refunds ship.
> - **Admin-only moderation:** Only an operator/admin (`requireOperator()`) can mark a campaign `rejected` (takedown); owners cannot undo a rejection.

## Conventions for all steps

- Write short, plain-English comments on new or updated functions explaining what they do and why.
- Follow the read-split invariant: read from `prismaRead` for lists/previews; lock and mutate on primary `prisma` with `recordSyncOutbox(tx, 'ADVERTISER', authUserId)` and `publishAdvertiserChanges(authUserId)`.
- Before committing any step, run `pnpm typecheck`, `pnpm lint`, targeted tests, and `pnpm exec prettier --check .`.
- Reuse existing building blocks (`requireSession`, `requireOperator`, `AdPreviewCard`, `PlacementPreviews`, `ad-delivery-ledger.ts`, `ad-view-queue.ts`, `ad-replica.ts`).

---

## Current state vs. target state

| Area                   | Today (after Plan A)                                                   | Target (this plan)                                                                           |
| ---------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **My ads display**     | Text-only `headline` + budget + hardcoded `"delivery paused"` note     | Private owner detail/preview using `AdPreviewCard` & `PlacementPreviews` + live controls     |
| **Launch gating**      | Locked to 1 `HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID` env var + local dev | Multi-campaign selector gated by server flag; goes `active` automatically on capture         |
| **Campaign states**    | Derived `'awaiting-payment' \| 'funded'` only                          | Explicit `deliveryState` (`active \| paused \| rejected`) + soft-delete `deletedAt`          |
| **Owner actions**      | None (cannot pause, resume, or delete)                                 | Pause / resume (`active ↔ paused`); **Delete hidden/blocked while funded > ₹0** until Plan B |
| **Admin actions**      | None                                                                   | Operator-only `rejected` takedown (+ optional reason) using existing `requireOperator()`     |
| **Promo skip rate**    | Pilot skipped paid ads 20% of the time (`Math.random() < 0.2`)         | **0% skip** — always serve paid ads when eligible; show promo only when none are available   |
| **Slot targeting**     | Pilot matched only 1 campaign on homepage                              | Any matching-size direct slot site-wide; keyword-match preference + random fair rotation     |
| **AdSense vs. Direct** | Pilot wraps `GoogleAdSlotPreview` fallback inside `googleSlot`         | Separate dedicated fields: AdSense stays on `googleAdIndices`; direct ads use own slots      |
| **Artwork serving**    | Base64 JSON embedded inside `POST /api/ad-delivery/placements`         | Owner-only private preview route + cached public `image/jpeg` route for live active ads      |

---

## Step-by-step plan

### S1. Phase 1 — Private owner preview & campaign detail (safe, no public risk)

**Goal:** Every advertiser immediately sees their own campaign creative and settings privately in **My ads**, even before public serving is turned on.

**Changes:**

- `src/lib/ad-campaign.ts` — Expand `campaignSummary()` (or add `getLocalCampaignDetail(authUserId, campaignId)`) to expose non-sensitive creative fields (`format`, `sizes`, `hasArtwork`, `businessName`, `description`, `destinationUrl`, `deliveryState`, `deletedAt`, `rejectedReason`).
- `src/routes/ad-campaigns.ts`:
  - `GET /api/ad-campaigns/:id` — Session-guarded, owner-only (`authUserId` match), `cache-control: private, no-store`.
  - `GET /api/ad-campaigns/:id/artwork/:size` — Session-guarded, owner-only, reads validated JPEG bytes from `readAdCampaignArtwork()`, decodes data URL to raw `image/jpeg`, returns `cache-control: private, no-store`.
- `app/advertise/my-ads/campaign-list.tsx` & **new** `app/advertise/my-ads/[id]/page.tsx` — Click any campaign row to view its live `AdPreviewCard` + `PlacementPreviews` (compact / tall / wide), balance, qualified views/clicks, and status.
- Replace hardcoded `"Ad delivery is currently paused."` copy with actual campaign state.

**Verify:** Owner can view own campaign detail & artwork; another signed-in user receives `404` on both routes; signed-out requests receive `401`.

---

### S2. Schema, instant-active state machine, and replica sync

**Goal:** Support direct launch on capture, owner pause/resume/delete, and admin-only reject without breaking financial audit history.

**Schema changes (`prisma/schema.prisma` + additive migration):**

On `AdCampaign`:

- `deliveryState` (`String`, default `'active'`): `'active' | 'paused' | 'rejected'`
- `pausedAt` (`DateTime?`)
- `rejectedAt` (`DateTime?`)
- `rejectedReason` (`String?`, `@db.VarChar(300)`) — plain text, trimmed, max 300 chars; DB-enforced length.
- `deletedAt` (`DateTime?`) — **soft delete**, never hard-delete rows that have `AdCampaignPaymentOrder` or `AdDelivery` history.
- `unspentOnDeletePaise` (`BigInt?`) — snapshot of `fundedPaise - spentPaise` when soft-deleted with remaining balance, so operators always have an explicit audit trail of unused funds.
- **Indexes:** `@@index([deliveryState, deletedAt])` (for S5 eligible-campaign lookup) and `@@index([authUserId, deletedAt])` (for My ads).
- **SQL `CHECK` constraints (in the additive migration):**
  - `CHECK ("deliveryState" IN ('active', 'paused', 'rejected'))`
  - `CHECK ("deliveryState" <> 'rejected' OR "rejectedAt" IS NOT NULL)`
  - `CHECK ("rejectedReason" IS NULL OR "rejectedAt" IS NOT NULL)`
  - `CHECK ("rejectedAt" IS NULL OR "deliveryState" = 'rejected')` (allows admin Restore only when clearing `rejectedAt` + `rejectedReason` → `paused`)
  - `CHECK ("deletedAt" IS NOT NULL OR "unspentOnDeletePaise" IS NULL)`
- **Delete guard (closes late-webhook race):** Block owner `delete` (`409`) whenever `fundedPaise > spentPaise` **or** a payment reservation exists (`razorpayOrderId !== null` or `paymentOrder !== null`). Filter `deletedAt: null` in My ads list/detail/artwork reads.
- **Deferred (not in S2):** Keep `authUserId` non-null + `onDelete: Cascade` for now (changing it to nullable `SetNull` would be a breaking change across `@@unique([authUserId, draftId])`, payment capture, and `syncAdvertiser`); revisit in a dedicated account-deletion/audit task.

_(Eligibility to serve publicly is strictly: `fundedPaise > spentPaise && fundedPaise - spentPaise >= VIEW_COST_PAISE && deliveryState === 'active' && deletedAt === null`.)_

**State transitions (enforced server-side inside `prisma.$transaction` with `FOR UPDATE` row lock / conditional `WHERE`):**

| Trigger / Actor                   | Allowed transition                                                         | Notes                                                                             |
| --------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Payment capture (server)          | New funded campaign → `deliveryState='active'`                             | Starts serving immediately with zero pre-review step                              |
| Owner: Pause                      | `active` → `paused` (`WHERE deliveryState='active' AND deletedAt IS NULL`) | Sets `pausedAt`; stops new delivery issuance & charges immediately                |
| Owner: Resume                     | `paused` → `active` (`WHERE deliveryState='paused' AND deletedAt IS NULL`) | Clears `pausedAt`; **blocked (`409`) if `rejected` or deleted**                   |
| Owner: Delete (deferred funded)   | Unpaid / ₹0 balance only until Plan B wallet ships                         | Blocked (`409`) and hidden in UI while `fundedPaise > spentPaise` (pause instead) |
| Admin (`requireOperator`): Reject | `active \| paused` → `rejected`                                            | Sets `rejectedAt` + plain-text `rejectedReason` (max 300 chars)                   |

_(Using row-locked conditional transitions prevents an owner `resume` from racing with and overwriting a concurrent admin `reject`.)_

**Replica sync:**

- Update `src/lib/ad-replica.ts` (`syncAdvertiser()`) to copy the new columns on `adCampaign` upserts.
- Every state change writes `recordSyncOutbox(tx, 'ADVERTISER', authUserId)` and calls `publishAdvertiserChanges(authUserId)`.

**Important financial note on owner delete (locked until Plan B):**

- Until **Plan B (wallet)** ships, **hide Delete in the UI and return `409 Conflict` from `DELETE /api/ad-campaigns/:id` for any funded campaign with remaining balance > ₹0** — owners simply **Pause** to stop delivery without risking unused money.
- Keep `deletedAt` and `unspentOnDeletePaise` nullable in the schema now so we do not need a second migration when Plan B unlocks soft-delete + wallet return. Never hard-delete rows that have `AdCampaignPaymentOrder`, `AdCampaignPaymentAttempt`, or `AdDelivery` history.
- **`rejectedReason` constraints:** Plain text only (no HTML), trimmed, max **300 characters**, visible only to the owning advertiser and operators (rendered safely escaped in React).
- Consider deleting R2 artwork only if no dispute/audit retention requirement applies — or keep it until a retention window elapses.

**Verify:** Primary + replica DB tests covering capture→`active`, pause/resume, rejected lock (owner resume returns `409`), soft-delete hiding from public serving & My ads while preserving payment records, and replica sync of all new columns.

---

### S3. Owner control APIs + admin-only reject API

**Goal:** Wire safe, CSRF/origin-checked mutation endpoints reusing existing auth guards.

- **Owner endpoints** (`src/routes/ad-campaigns.ts`, `requireSession(auth)` + owner check + origin check):
  - `POST /api/ad-campaigns/:id/pause` — `active` → `paused`
  - `POST /api/ad-campaigns/:id/resume` — `paused` → `active` (refuses `rejected` or `deletedAt != null`)
  - `DELETE /api/ad-campaigns/:id` — until Plan B wallet ships, returns `409` whenever `fundedPaise > spentPaise` ("Pause this campaign instead; deleting funded campaigns unlocks with wallet support"). For unpaid or zero-balance campaigns, sets `deletedAt = now()` and `paused` so nothing can serve under a race condition.
- **Admin endpoint** (**new** `src/routes/admin-ad-campaigns.ts` or inside `src/routes/ad-campaigns.ts` using existing `requireOperator(auth, env)` from `src/auth/require-operator.ts` + `originCheck` matching `src/routes/review-drafts.ts`):
  - _Verified:_ `requireOperator()` already runs `auth.api.getSession({ query: { disableCookieCache: true, disableRefresh: true } })`, checks `emailVerified`, enforces the `APTUS_REVIEW_OPERATOR_EMAILS` allowlist on every request, sets `no-store, private`, and returns `401` / `403` / `503` cleanly. _(Note: its generic error copy mentions "job review"; consider generalizing wording if helpful.)_
  - `GET /api/admin/ad-campaigns` — Lists live/paused/rejected funded campaigns for quick monitoring and takedown (`?limit=50&offset=0`, default 50 recent).
  - `POST /api/admin/ad-campaigns/:id/reject` — Marks `deliveryState = 'rejected'`, saves `rejectedAt` and trimmed plain-text `rejectedReason` (≤300 chars), writes `SyncOutbox`, and publishes replica sync.
  - Optional: `POST /api/admin/ad-campaigns/:id/restore` — Admin-only un-reject if a takedown was a mistake.
- **UI wiring:**
  - Owner **Pause / Resume** buttons inside `/advertise/my-ads/[id]` (and quick Pause/Resume badge in `CampaignList`), showing clear **Live**, **Paused**, **Rejected (by Hodivo)**, or **Out of budget** states. Hide **Delete** for funded campaigns with remaining balance > ₹0 and show a short helper note (_"Pause to stop delivery anytime."_ — avoid promising a refund timeline until Plan B ships).
  - Minimal `/admin/ads` page (operator-only, matching existing `/admin` layout patterns) showing active/paused campaigns with artwork preview and a **Reject** button + reason input.

---

### S4. Dedicated slot separation (AdSense vs. Hodivo Direct Ads)

**Goal:** AdSense and Hodivo self-serve ads each own **separate, dedicated slot fields** so they never collide, fight for the same container, or confuse reporting.

Existing layout in [home-overview-feed.tsx](../components/jobs/home-overview-feed.tsx#L160-L191) and [ad-placement-preview-plan.ts](../components/jobs/ad-placement-preview-plan.ts#L42-L65) **already** separates `googleAdIndices` from `adIndices`:

- **AdSense field (`googleSlot` / `googleAdIndices`):** Always renders `<AdSenseDisplayAd>` in production (`hodivo.app`) and `<GoogleAdSlotPreview>` locally. **Never** replaced by a Hodivo direct campaign.
- **Hodivo Direct Ad field (dedicated non-Google slots, e.g., `directAdIndices` or `adIndices \ googleAdIndices`):**
  - Renders `<HodivoDirectAd placement={...} fallback={<FeedPlacementPromo />} />`.
  - Both `AdSenseDisplayAd` and `HodivoDirectAd` may appear on the same page in separate slots — they never share a container or compete.
  - When a matching `active` funded campaign exists, the direct ad renders here.
  - When no campaign is eligible (or balance hits zero), it falls back cleanly to `<FeedPlacementPromo />` ("Advertise on Hodivo").
- **Labeling:** Keep both labeled clearly (`Advertisement` for AdSense; `Sponsored` / `Advertisement` for Hodivo direct ads) with fixed container dimensions so layout shift (CLS) stays zero.
- **Dedicated slot field mapping:**
  - `home-job`, `home-result`, `home-admit-card` → `compact`
  - `home-bottom`, `paper-catalogue`, `prepare-file-bottom` → `wide`
  - `job-detail-sidebar` (desktop quick-facts sidebar) → `tall`
  - _(Add more placements incrementally after homepage direct slots verify cleanly.)_

---

### S5. Public multi-campaign delivery & fast image serving

**Goal:** Replace the single-UUID local pilot with a multi-campaign server-flagged delivery service that serves approved-by-payment (`active`), non-deleted, non-rejected funded campaigns immediately.

#### Status & commit log (`feat/direct-ad-serving`)

| Step    | Commit               | Notes                                                                                                                         |
| ------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **S1**  | `483a6af`            | Private owner preview, campaign detail page, and ₹1 ad copy                                                                   |
| **S2**  | `ffb6556`            | `deliveryState` / `deletedAt` schema, migration, CHECK constraints, locked transitions                                        |
| **S3**  | `2e060c8`            | Owner pause/resume/delete & admin reject/restore APIs + UI, shared `<CampaignStatusBadge />`                                  |
| **S4**  | `846cb5e`, `7cf76cd` | Strict Google AdSense vs. Hodivo Direct separation, `/papers` & `/mock-tests` slots, `data-ad-size`, `tsconfig.next.json` fix |
| **S5a** | `fc32dde`            | Shared `lib/advertise/ad-placements.ts`, ledger hardening, public `/media` route                                              |
| **S5b** | `1c82d68`            | Multi-campaign selector, rate-limited routes, `Origin`/`Referer` guard, `410` click guard                                     |
| **S5c** | _uncommitted_        | Apple-style `hodivo-direct-ad.tsx` wired into dedicated Hodivo Direct slots + `204` fast-path                                 |

#### Verification snapshot (2026-12-25)

- **Code & tests verified:** `pnpm typecheck`, `pnpm exec tsc -p tsconfig.next.json --noEmit`, `pnpm lint --max-warnings=0`, `pnpm exec prettier --check .`, 75/75 frontend tests (`hodivo-direct-ad`, `ad-placement-preview`, `papers-frontend`, `advertise-page`), and 15/15 backend tests (`ad-delivery-service`, `ad-delivery-routes`, `ad-delivery-ledger`, `ad-delivery-media`; 1 DB-gated ledger test skipped).
- **Not yet verified (next session checklist):**
  1. Commit S5c (+ this doc update) and push `feat/direct-ad-serving` (not pushed to `origin` yet).
  2. Apply S2 migration `20261224232500_add_ad_campaign_delivery_state` on local Postgres, Neon primary, and `slave-db`.
  3. Run live browser walkthrough (light, dark, mobile 360px, tablet, desktop) on `/`, `/papers`, `/papers/[examKey]/[paperSlug]`, `/advertise/my-ads`, `/advertise/my-ads/[id]`, and `/admin/ads`.
  4. Verify `sync-worker` is running and consuming Redis before flipping `HODIVO_DIRECT_ADS_ENABLED=1`.
  5. Note: `HODIVO_DIRECT_ADS_ENABLED` is a **new** server-only env var (unset by default = off). Set `HODIVO_DIRECT_ADS_ENABLED=1` on `aptus-api` (or local `.env`) to enable; set `0` anytime to stop instantly with zero frontend rebuild.
  6. Note: `src/app.ts` uses `trustProxy: false`, so rely on Cloudflare/edge rate limiting for per-client IP limits behind Cloud Run / Coolify Nginx.
  7. Pre-existing dirty file `content/affiliates/providers/amazon.json` is unrelated — keep untouched.

#### Staged S5 breakdown

- **S5a — Shared placements, ledger hardening & public media endpoint:**
  - Single source of truth: `lib/advertise/ad-placements.ts` exporting `HODIVO_DIRECT_PLACEMENTS`, `HodivoDirectPlacement`, `isHodivoDirectPlacement()`, and `hodivoDirectSize(placement)` (`tall` | `compact` | `wide`), reused by both backend and frontend. (`deployment/frontend.Dockerfile` already copies `lib/advertise`.)
  - Harden `src/lib/ad-delivery-ledger.ts`: enforce `AND "deliveryState" = 'active' AND "deletedAt" IS NULL` inside both `issueAdDelivery()` and `recordAdDeliveryEvent()` `FOR UPDATE` transactions; make `allowedCampaignId` optional so public callers resolve `campaignId` from `AdDelivery` (never trusting client input); return `outcome: 'rejected'` with `chargePaise: 0` and actual `deliveryState` when inactive/rejected/deleted.
  - Add `getPublicCampaignArtwork(campaignId, size)` in `src/lib/ad-campaign.ts` reusing `creativeHasArtwork()` and `readAndDecodeCampaignArtwork()`, verifying `deliveryState: 'active'`, `deletedAt: null`, `fundedPaise - spentPaise >= VIEW_COST_PAISE`, and `creative.sizes` includes `size`.
  - Add `GET /api/ad-delivery/media/:campaignId/:size` in `src/routes/ad-delivery-media.ts`, gated by server-only `HODIVO_DIRECT_ADS_ENABLED === '1'`, returning raw `image/jpeg`, `Cache-Control: public, max-age=60` (**no `immutable`**, so pause/reject takedowns expire fast), and `X-Content-Type-Options: nosniff`. Returns `404` (`no-store`) when flag is off, inactive, rejected, deleted, out of budget, or size missing.

- **S5b — Multi-campaign selector, rate limiting & public delivery routes:**
  - New `src/lib/ad-delivery-service.ts`, gated strictly by server-only `HODIVO_DIRECT_ADS_ENABLED === '1'` (zero `NEXT_PUBLIC_*` flag or URL).
  - Selects active, non-deleted campaigns with `fundedPaise - spentPaise >= VIEW_COST_PAISE` supporting the requested `hodivoDirectSize(placement)` (`tall | compact | wide`). **0% house-promo skip** (removes pilot's `Math.random() < 0.2`).
  - Optional sanitized `contextText` (capped ~200 chars, tokenized lowercase alphanumeric ≥3 chars minus explicit `STOP_WORDS`), scoring overlap against `headline`, `description`, `businessName`; random pick among top matches, random fallback across eligible size-matching campaigns.
  - Per-IP rate limiting on public unauthenticated `/placements`, `/views`, and `/click` (reusing `src/auth/rate-limit.ts` pattern) so bots cannot drain a ₹1 campaign.
  - On `POST /api/ad-delivery/click`: check `Origin` OR `Referer` origin (handles `<form method="post">` behind Next.js/Cloud Run proxy), re-validate `https:` destination URL (no credentials), resolve `delivery` → lock `AdCampaign` → if `deliveryState === 'rejected'`, **do NOT redirect**, log `{ event: 'ad_click_rejected', deliveryId, campaignId, status: 410, reason: 'campaign_rejected_at_click_time' }`, and return **`410 Gone`**. For `paused` or out-of-budget (not rejected), redirect `303` without charging.
  - Keep `POST /api/ad-delivery/views` processing sequential single-campaign transactions (avoids cross-campaign deadlocks) with batch max 10 IDs.

- **S5c — Frontend direct ad card (Apple-style, zero CLS):**
  - Rename/generalize `components/ads/hodivo-pilot-ad.tsx` → `hodivo-direct-ad.tsx` (keeping `ad-view-queue.ts` unchanged).
  - Switch `<img src>` to `/api/ad-delivery/media/:campaignId/:size` with clean `tall` / `compact` / `wide` dimensions, `"Sponsored"` label, proper `alt` text, and zero inline style hacks.
  - Pass server-side `directAdsEnabled` (or fast-path `204`) so pages don't hammer `/api/ad-delivery/placements` when `HODIVO_DIRECT_ADS_ENABLED=0` — zero frontend rebuild required to toggle.
  - Mount **only** on dedicated Hodivo Direct slots (`isDirect` / `!googleSlot` / `!isGoogle`), never touching Google AdSense slots.

#### Pre-launch checklist (before `HODIVO_DIRECT_ADS_ENABLED=1` in production)

- Confirm S2 migration (`20261224232500_add_ad_campaign_delivery_state`) is applied on primary (Neon) and `slave-db`.
- Verify `sync-worker` is running and consuming Redis (`AdCampaign` count matches primary vs. replica).
- Run `pnpm typecheck`, `pnpm exec tsc -p tsconfig.next.json --noEmit`, `pnpm lint --max-warnings=0`, and `pnpm exec prettier --check .`.
- Smoke-test: fund campaign → serves on 2+ direct placements → view/click debits correctly → `/media/:id/:size` returns `image/jpeg` (`max-age=60`) → admin Reject stops serving & click returns `410 Gone`.
- Confirm Google AdSense slots remain `data-ad-network="google"` (`"Advertisement"`, responsive, unfilled collapse) with zero Hodivo direct content inside them.

---

## Kill switch & rollback

- Set `HODIVO_DIRECT_ADS_ENABLED=0` on the API server (no frontend rebuild needed because no `NEXT_PUBLIC_*` flag is used).
- New `POST /api/ad-delivery/placements` calls immediately return `204` (showing `<FeedPlacementPromo />`), and `recordAdDeliveryEvent()` can be gated to stop billing immediately while investigating.
- For a single bad campaign, use `/admin/ads` → **Reject** (blocks new placements, stops billing, returns `410` on clicks, and stops serving media once the 60s cache expires).

---

## Independent review log

- **S5a, S5b & S5c implementation reviews:** `kiro-cli` (`claude-haiku-4.5`) — all `APPROVE WITH CHANGES`, zero real blockers after direct code verification:
  - _S5a (16s, 0.14 credits):_ Confirmed `decideAdDeliveryCharge().chargePaise` always returns `bigint` in `lib/advertise/ad-delivery-charge.ts`.
  - _S5b (21s, 0.22 credits):_ Confirmed `{ ...result, destination: undefined }` overwrites rather than leaks `destination`, and `recordAdDeliveryEvent()` omits `destination`. Logged `trustProxy: false` edge rate-limiting note.
  - _S5c (18s, 0.15 credits):_ Confirmed `loadedImage` is keyed by unique UUID `delivery.deliveryId`, `reportWhenVisible()` returns `stop` for unmount cleanup, and `<form method="post">` submits synchronously with hidden `deliveryId`. Approved Apple-style CSS, light/dark tokens, responsiveness, CLS, focus outlines, and strict AdSense separation.

- **S5 plan review:** `kiro-cli` (`claude-haiku-4.5`, 41s, 0.55 credits) + `opencode` (`hy4-flash-free`, 2m21s, stopped on free limit) — verdict: `APPROVE WITH CHANGES`, folded into S5a/S5b/S5c above:
  - _Accepted:_ Shared `lib/advertise/ad-placements.ts`, per-IP rate limiting on public `/placements`, `/views`, `/click`, `Origin` or `Referer` check on `<form method="post">`, `410` pre-redirect order, no `immutable` on 60s media cache, server-side flag gate to avoid wasted calls when off, and pre-launch checklist.
  - _Caught & fixed immediately (`7cf76cd`):_ OpenCode ran `tsc -p tsconfig.next.json --noEmit` and caught `AdPreviewPlacement` typing errors missed by `pnpm typecheck`. Always run `tsc -p tsconfig.next.json --noEmit` on frontend changes.
  - _Filtered out after repo check:_ S2 migration is already committed (`ffb6556`), `expiresAt` is already checked for clicks in `recordAdDeliveryEvent()`, and sequential per-ID transactions cannot deadlock.

- **S2 schema review:** `kiro-cli` (`claude-haiku-4.5`) — verdict: `APPROVE WITH CHANGES` (0.55 credits, 39s). Cross-checked directly against `prisma/schema.prisma`, `src/lib/ad-campaign-payment.ts`, and `src/lib/ad-replica.ts`:
  - _Accepted:_ SQL `CHECK` constraints for `deliveryState` / `rejectedAt` / `deletedAt` consistency (adjusted so `rejectedReason` stays optional when rejecting), `@db.VarChar(300)` on `rejectedReason`, and indexes `[deliveryState, deletedAt]` + `[authUserId, deletedAt]`.
  - _Added during cross-check:_ Block owner delete when any payment reservation exists (`razorpayOrderId` / `paymentOrder`) to close the late-webhook-after-delete race; filter `deletedAt: null` in owner list/detail/artwork queries.
  - _Deferred:_ Changing `authUserId` to nullable `onDelete: SetNull` is a breaking change across `@@unique([authUserId, draftId])`, payment capture, and `syncAdvertiser`; defer to a dedicated account-deletion task.
  - _Already handled:_ `src/lib/ad-replica.ts` already spreads `{ ...campaign }` into `upsert`, so regenerated Prisma Client syncs all new columns automatically (verified by S2 tests).

- **Second review (updated plan):** `kiro-cli` (`claude-haiku-4.5`) — verdict: `APPROVE WITH CHANGES` (0.15 credits, 23s). Verified directly against source:
  - _Accepted:_ Explicit check order on `POST /api/ad-delivery/click` (return `410` before `reply.redirect()`), explicit `STOP_WORDS` constant for keyword relevance, `?limit=50&offset=0` pagination on `GET /api/admin/ad-campaigns`, softer Pause helper copy (no promised wallet timeline), and action-oriented conversion copy for advertiser pages/slots.
  - _Already handled / not needed:_ R2 decode errors already fail closed via `decodeJpegDataUrl()` → `404`; post-pause charges are already blocked (plan refuses to debit when `deliveryState !== 'active'`, so no deferred-pause charge happens); soft-delete replica lag is moot for funded campaigns while Delete stays blocked until Plan B.

- **Reviewed by:** `kiro-cli` (`claude-haiku-4.5`) — verdict: `APPROVE WITH CHANGES`, folded in above:
  - In-flight delivery billing race → re-check `deliveryState === 'active' && deletedAt === null` inside `recordAdDeliveryEvent()` before debiting.
  - Owner delete with unspent balance → added `unspentOnDeletePaise` snapshot + `{ confirmStopFunded: true }` confirmation + explicit warning (and noted block-delete alternative).
  - Concurrent owner resume vs. admin reject → row-locked conditional state transitions.
  - Verified `src/auth/require-operator.ts` directly (checks `disableCookieCache: true`, `emailVerified`, `APTUS_REVIEW_OPERATOR_EMAILS`, `no-store, private`).
  - `rejectedReason` bounds → plain text, trimmed, max 300 chars, owner/operator only.
  - Media cache TTL reduced from 300s → 60s for faster takedowns; added structured logging for `410` rejected clicks.
  - Added server-only env rule (`BACKEND_INTERNAL_URL` + `HODIVO_DIRECT_ADS_ENABLED`, zero `NEXT_PUBLIC_*` flag/URL) and kill-switch section.

---

## Architecture review & risks to keep visible

Because there is **no pre-launch human review**, these risks must be explicitly accepted and mitigated before flipping `HODIVO_DIRECT_ADS_ENABLED=1` in production:

1. **Unmoderated content / phishing risk (High):** Anyone paying ₹1 can go live immediately.
   - _Mitigations:_ Existing `https:`-only URL validation (no userinfo) + strict JPEG magic-byte validation; clear `/admin/ads` takedown page with one-click **Reject**; `410` (no redirect) for `rejected` clicks; short media cache (`max-age=60`, or purgeable); **do not** store arbitrary HTML or SVG; consider blocking known URL shorteners / mismatched domains in a follow-up check.
2. **Owner delete vs. payment history & refund expectations (Medium):** Hard-deleting funded rows breaks accounting and Razorpay reconciliation.
   - _Mitigation:_ Soft-delete (`deletedAt`) only, require explicit confirmation before deleting a funded campaign, and state clearly that unused balance is not auto-refunded until Plan B wallet lands.
3. **AdSense policy / accidental overlap (Medium):** Placing a custom ad inside an AdSense slot or disguising ads violates AdSense policies.
   - _Mitigation:_ Keep `googleAdIndices` strictly separate from Hodivo direct ad slots, keep clear `"Advertisement"` / `"Sponsored"` labels, and never render direct ads adjacent to/inside the same `<ins>` container.
4. **Primary DB load on public impressions (Medium):** `issueAdDelivery()` currently locks `AdCampaign FOR UPDATE` on every slot load.
   - _Mitigation:_ Acceptable at early traffic; once traffic grows, move eligible-campaign lookup to a short-TTL in-memory/Redis cache synced from `sync-worker`, keeping only final debit/settlement strictly serialized on primary Postgres.
5. **Cross-origin & CSRF checks:** Keep `originCheck` on all owner pause/resume/delete and admin reject mutations, and enforce `cache-control: private, no-store` on owner preview/artwork endpoints.
6. **Pre-existing `content/affiliates/providers/amazon.json`:** Unrelated; never touch in these steps.

---

## Multi-size ad creative & legacy fallback fix (2026-12-25)

### Problem observed

On the live homepage center **Results** column (`home-result` → `compact`), a funded **Hodivo Direct** campaign (`Hodivo` / `RUN YOUR AD` / `Learn more`) rendered **text-only with no image**, even though the advertiser had uploaded an image.

### Investigation & multi-AI cross-check

- **Daria** (AGY `gemini-helium-medium`, via `graphify query`), **Kiro CLI** (`claude-haiku-4.5`), and **OpenCode** (`opencode/deepseek-v4.1-flash-free`) independently traced the same root cause:
  1. Draft upload validation (`ad-editor.tsx`, `src/lib/ad-draft.ts`) only required _at least one_ uploaded image across any size, and preview fell back via `resolvePreviewArtwork()`.
  2. `ad-delivery-service.ts` emitted `/api/ad-delivery/media/<campaignId>/compact` whenever `creative.hasArtwork === true && creative.format === 'image'`.
  3. `readAndDecodeCampaignArtwork()` in `src/lib/ad-campaign.ts` checked **only** `parsed[size]` with no fallback, returning `null` → `404`.
  4. `HodivoDirectAdCard` caught `onError`, flipped `showImage` to `false`, and silently collapsed to `textOnly` (and `compact` hides `description`).
- **Ruled out:** Placement-to-size mapping, R2/local copy (`src/lib/ad-artwork.ts`), CSP/CORS, auth, route matching, and CSS.
- **Additional frontend/UX findings (Kiro `claude-haiku-4.5`):** Preview `.previewMediaBanner` width/aspect ratio differed from live `hodivo-direct-ad.module.css` for `compact`/`wide`, and `specLabel` text was vague (`"96px artwork height"`).
- **Additional edge cases noted (DeepSeek `opencode/deepseek-v4.1-flash-free`, parked as follow-ups):**
  - `HodivoDirectAdCard` calls `onImageLoad?.()` inside `onError`, so broken images can still count as billed views.
  - `hasArtwork` is a global boolean rather than per-size coverage metadata.
  - `parseAdDraft()` still accepts sparse `artwork` / unselected size keys to preserve backwards compatibility with existing drafts.

### Design & changes applied

Modeled after Instagram/Meta Ads Manager (upload once → generate crisp per-placement crops, with optional per-size overrides):

1. **Canonical export specs & shared crop math (`lib/advertise/ad-sizes.ts`):**
   - Kept `artworkHeightPx` strictly for CSS display height (`tall: null`, `compact: 96`, `wide: 96`).
   - Added `exportWidthPx` / `exportHeightPx` for stored JPEG variants:
     - `tall`: `600×500` (`6:5`)
     - `compact`: `640×320` (`2:1` full-width native feed banner — upgraded from `96×96` thumbnail after pre-PR review)
     - `wide`: `600×240` (`5:2` wide — `300×120px` 2× retina desktop side hero, full-width on `<520px` mobile)
   - Updated `specLabel` to explicit dimensions and exported pure `computeCoverCrop()` (`object-fit: cover` center-crop coordinates).
2. **Automatic per-size crop & store on save (`lib/advertise/ad-draft-client.ts`):**
   - Added `cropAndCompressAdImage()` using `createImageBitmap` + offscreen canvas + `computeCoverCrop()` + existing `fitImage()` under `AD_IMAGE_LIMIT_KB`.
   - Updated `persistAdDraft()` to iterate strictly over `creative.sizes` (no orphan keys for unselected sizes): exact-size JPEG data URLs pass straight through without re-encoding; missing selected sizes are automatically center-cropped from the advertiser's uploaded image to that banner's exact aspect ratio.
3. **Scoped server-side fallback + structured diagnostics (`src/lib/ad-campaign.ts`):**
   - Added `allowFallback = false` to `readAndDecodeCampaignArtwork()` with structured `console.warn` logs (`ad_campaign_artwork_fallback` and `ad_campaign_artwork_invalid`).
   - Enabled `allowFallback = true` **only** in `getPublicCampaignArtwork()` so existing single-variant live campaigns render immediately instead of 404ing, while `getLocalCampaignArtwork()` and `getAdminCampaignArtwork()` stay exact.
4. **Preview-to-live CSS parity (`app/advertise/new/ad-editor.module.css`, `components/ads/hodivo-direct-ad.module.css`):**
   - Aligned `.previewWidthWide` (`max-width: 640px`), `.compact` (`width: 100%; aspect-ratio: 2 / 1` stacked banner on desktop/tablet/mobile), and `.wide` (`width: 300px; aspect-ratio: 5 / 2` side hero on desktop/tablet, full-width on `<520px` mobile).
5. **Regression tests (`scripts/ad-delivery-media.test.ts`):**
   - Added TDD tests covering live fallback (`tall` → `compact` returns `200 image/jpeg`), corrupt/invalid `artwork.json` (`404`), and pure `computeCoverCrop()` geometry.

### House promo rotation share (Option B — 2026-12-25)

- **Decision (Hemant):** Supersedes the earlier `0%` house-promo skip so new advertisers can still discover self-serve ads even while paid campaigns are active.
- **Implementation (`src/lib/ad-delivery-service.ts`):** Exported `HOUSE_PROMO_SHARE = 0.25` (25% random share). `placeDirectAd()` checks `random() < HOUSE_PROMO_SHARE` **before** querying campaigns or calling `issueAdDelivery()`, returning `null` (`204`) so the frontend renders `<AdvertisePlacementPromo />` ("Advertise from ₹1") with **₹0** deducted from any campaign balance.
- **Verified billing math (`lib/advertise/campaign-budget.ts`, `lib/advertise/ad-delivery-charge.ts`):** ₹0.01 per view (`VIEW_COST_PAISE = 1`), ₹0.50 total per click (`CLICK_COST_PAISE = 50`; ₹0.49 extra if view was already charged, ₹0 on queued view arriving after click, ₹0 on duplicates/paused/rejected/unfunded).
- **Copy AI prompt helper (`lib/advertise/ad-sizes.ts`, `app/advertise/new/creative-upload-field.tsx`):** Added zero-cost `buildAdImagePrompt()` and a **`Copy AI prompt`** button (Hodivo's `button button-secondary` style) shown **only while an upload slot is empty** (`!upload`), hidden once the advertiser selects/uploads an image. Uses the exact target export canvas (`600×500`, `640×320`, `600×240`), aspect ratio, placement-specific composition (`wide` / `compact` / `tall`), verbatim headline/description/brand/domain, 10% safe-zone margins, WCAG AA+ contrast direction, and explicit negative constraints (no fake UI buttons, watermarks, or invented claims) so advertisers without a designer can generate sharp artwork in ChatGPT, Gemini, Ideogram, or Canva at ₹0 API cost.

### Home feed slots repeat every 4 cards (2026-12-29)

- **Decision (owner):** In all three home columns, a Hodivo Direct slot follows every 4 notice cards for as long as cards load, with no per-column cap. Each slot requests its own delivery, so each visible slot is billed as its own view.
- **Why no Google slots:** AdSense is not approved, so those positions showed nothing and the campaign appeared only once per column. This replaces the home-feed part of S4; other pages keep their AdSense slots. To restore later, the home unit was `9452328382`.
- **Unchanged:** the 25% house-promo share still applies per slot, so some slots show "Advertise from ₹1" instead of the campaign.
- **Collisions:** the admit-card community card moved from after card 4 to after card 3; affiliate cards shift one position when they land on an ad slot.
- **Rate limits (checked, not changed):** a first home load makes 6 `/placements` requests (was 3), against 60 per minute per IP. Above that a slot gets `429` and shows the house promo. Visitors sharing one mobile carrier IP reach this sooner; raise the limit if logs show it. `/views` batches up to 10 IDs (120 per minute); `/click` is unaffected.
