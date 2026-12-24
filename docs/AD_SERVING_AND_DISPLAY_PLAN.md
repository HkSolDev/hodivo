# Hodivo Direct Ad Serving, Owner Controls, and Dedicated Slot Plan

This plan sits **between Plan A and Plan B** in [AD_CHECKOUT_AND_WALLET_PLAN.md](AD_CHECKOUT_AND_WALLET_PLAN.md). It connects funded campaigns to:

1. **Private owner preview in My ads** (advertiser sees their exact creative, sizes, live status, and stats).
2. **Instant-active live serving on dedicated Hodivo ad slots** (no pre-launch review queue; starts showing as soon as payment is captured).
3. **Owner controls (`active` ↔ `paused`, plus `delete`)** and **admin-only moderation (`rejected` takedown)**.

> **Product decision (Hemant):** No pre-launch review queue. As soon as payment capture succeeds (`fundedPaise > spentPaise`), a campaign goes straight to `active` and begins serving on **Hodivo’s own dedicated ad slots**. **AdSense** keeps its own dedicated slots (`googleAdIndices` / AdSense placements) and is never overwritten by Hodivo direct ads. Owners can pause, resume, or delete their own campaigns; only an operator/admin can mark a campaign `rejected` (takedown).

## Conventions for all steps

- Write short, plain-English comments on new or updated functions explaining what they do and why.
- Follow the read-split invariant: read from `prismaRead` for lists/previews; lock and mutate on primary `prisma` with `recordSyncOutbox(tx, 'ADVERTISER', authUserId)` and `publishAdvertiserChanges(authUserId)`.
- Before committing any step, run `pnpm typecheck`, `pnpm lint`, targeted tests, and `pnpm exec prettier --check .`.
- Reuse existing building blocks (`requireSession`, `requireOperator`, `AdPreviewCard`, `PlacementPreviews`, `ad-delivery-ledger.ts`, `ad-view-queue.ts`, `ad-replica.ts`).

---

## Current state vs. target state

| Area                   | Today (after Plan A)                                                   | Target (this plan)                                                                       |
| ---------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **My ads display**     | Text-only `headline` + budget + hardcoded `"delivery paused"` note     | Private owner detail/preview using `AdPreviewCard` & `PlacementPreviews` + live controls |
| **Launch gating**      | Locked to 1 `HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID` env var + local dev | Multi-campaign selector gated by server flag; goes `active` automatically on capture     |
| **Campaign states**    | Derived `'awaiting-payment' \| 'funded'` only                          | Explicit `deliveryState` (`active \| paused \| rejected`) + soft-delete `deletedAt`      |
| **Owner actions**      | None (cannot pause, resume, or delete)                                 | Pause / resume (`active ↔ paused`) and delete own campaign (`rejected` stays locked)     |
| **Admin actions**      | None                                                                   | Operator-only `rejected` takedown (+ optional reason) using existing `requireOperator()` |
| **AdSense vs. Direct** | Pilot wraps `GoogleAdSlotPreview` fallback inside `googleSlot`         | Separate dedicated fields: AdSense stays on `googleAdIndices`; direct ads use own slots  |
| **Artwork serving**    | Base64 JSON embedded inside `POST /api/ad-delivery/placements`         | Owner-only private preview route + cached public `image/jpeg` route for live active ads  |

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
- `rejectedReason` (`String?`)
- `deletedAt` (`DateTime?`) — **soft delete**, never hard-delete rows that have `AdCampaignPaymentOrder` or `AdDelivery` history.
- `unspentOnDeletePaise` (`BigInt?`) — snapshot of `fundedPaise - spentPaise` when soft-deleted with remaining balance, so operators always have an explicit audit trail of unused funds.

_(Eligibility to serve publicly is strictly: `fundedPaise > spentPaise && fundedPaise - spentPaise >= VIEW_COST_PAISE && deliveryState === 'active' && deletedAt === null`.)_

**State transitions (enforced server-side inside `prisma.$transaction` with `FOR UPDATE` row lock / conditional `WHERE`):**

| Trigger / Actor                   | Allowed transition                                                         | Notes                                                                    |
| --------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Payment capture (server)          | New funded campaign → `deliveryState='active'`                             | Starts serving immediately with zero pre-review step                     |
| Owner: Pause                      | `active` → `paused` (`WHERE deliveryState='active' AND deletedAt IS NULL`) | Sets `pausedAt`; stops new delivery issuance & charges immediately       |
| Owner: Resume                     | `paused` → `active` (`WHERE deliveryState='paused' AND deletedAt IS NULL`) | Clears `pausedAt`; **blocked (`409`) if `rejected` or deleted**          |
| Owner: Delete                     | `active \| paused \| awaiting-payment` → soft-delete (`deletedAt = now()`) | Sets `paused` too and snapshots `unspentOnDeletePaise`; preserves ledger |
| Admin (`requireOperator`): Reject | `active \| paused` → `rejected`                                            | Sets `rejectedAt` + plain-text `rejectedReason` (max 300 chars)          |

_(Using row-locked conditional transitions prevents an owner `resume` from racing with and overwriting a concurrent admin `reject`.)_

**Replica sync:**

- Update `src/lib/ad-replica.ts` (`syncAdvertiser()`) to copy the new columns on `adCampaign` upserts.
- Every state change writes `recordSyncOutbox(tx, 'ADVERTISER', authUserId)` and calls `publishAdvertiserChanges(authUserId)`.

**Important financial note on owner delete:**

- Deleting a **funded** campaign must NOT wipe `AdCampaignPaymentOrder`, `AdCampaignPaymentAttempt`, or `AdDelivery` rows (needed for tax/accounting, disputes, and Razorpay reconciliation).
- **Owner delete with unused balance:** Soft-delete sets `unspentOnDeletePaise = fundedPaise - spentPaise` so unused balance never vanishes silently from the audit trail. Until **Plan B (wallet)** ships, the UI requires `{ confirmStopFunded: true }` and clearly warns: _"Deleting stops this ad immediately and hides it from My ads. Unused balance is not automatically refunded (recorded for operator review)."_ _(Alternative if preferred before S2: block deleting funded campaigns until balance reaches 0.)_
- **`rejectedReason` constraints:** Plain text only (no HTML), trimmed, max **300 characters**, visible only to the owning advertiser and operators (rendered safely escaped in React).
- Consider deleting R2 artwork only if no dispute/audit retention requirement applies — or keep it until a retention window elapses.

**Verify:** Primary + replica DB tests covering capture→`active`, pause/resume, rejected lock (owner resume returns `409`), soft-delete hiding from public serving & My ads while preserving payment records, and replica sync of all new columns.

---

### S3. Owner control APIs + admin-only reject API

**Goal:** Wire safe, CSRF/origin-checked mutation endpoints reusing existing auth guards.

- **Owner endpoints** (`src/routes/ad-campaigns.ts`, `requireSession(auth)` + owner check + origin check):
  - `POST /api/ad-campaigns/:id/pause` — `active` → `paused`
  - `POST /api/ad-campaigns/:id/resume` — `paused` → `active` (refuses `rejected` or `deletedAt != null`)
  - `DELETE /api/ad-campaigns/:id` — sets `deletedAt = now()`; if `deliveryState === 'active'`, sets `paused` too so nothing can serve even under a race condition.
  - Note: For **already-funded** campaigns being deleted, require an explicit `{ confirmStopFunded: true }` body flag so accidental clicks never destroy paid delivery.
- **Admin endpoint** (**new** `src/routes/admin-ad-campaigns.ts` or inside `src/routes/ad-campaigns.ts` using existing `requireOperator(auth, env)` from `src/auth/require-operator.ts` + `originCheck` matching `src/routes/review-drafts.ts`):
  - _Verified:_ `requireOperator()` already runs `auth.api.getSession({ query: { disableCookieCache: true, disableRefresh: true } })`, checks `emailVerified`, enforces the `APTUS_REVIEW_OPERATOR_EMAILS` allowlist on every request, sets `no-store, private`, and returns `401` / `403` / `503` cleanly. _(Note: its generic error copy mentions "job review"; consider generalizing wording if helpful.)_
  - `GET /api/admin/ad-campaigns` — Lists live/paused/rejected funded campaigns for quick monitoring and takedown.
  - `POST /api/admin/ad-campaigns/:id/reject` — Marks `deliveryState = 'rejected'`, saves `rejectedAt` and trimmed plain-text `rejectedReason` (≤300 chars), writes `SyncOutbox`, and publishes replica sync.
  - Optional: `POST /api/admin/ad-campaigns/:id/restore` — Admin-only un-reject if a takedown was a mistake.
- **UI wiring:**
  - Owner **Pause / Resume / Delete** buttons inside `/advertise/my-ads/[id]` (and quick Pause/Resume badge in `CampaignList`), showing clear **Active**, **Paused**, **Rejected (by Hodivo)**, or **Out of budget** states.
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

1. **Public image endpoint (`GET /api/ad-delivery/media/:campaignId/:size`):**
   - Queries primary (or short-TTL cache) to verify `deliveryState === 'active' && deletedAt === null && fundedPaise > spentPaise`.
   - Reads artwork JSON from private `AD_ARTWORK_R2_BUCKET`, decodes data URL to raw `image/jpeg` bytes, returns `Content-Type: image/jpeg`, `Cache-Control: public, max-age=60` (short 1-minute TTL so pause/reject takedowns propagate fast), and `X-Content-Type-Options: nosniff`.
   - _(Avoids shipping 120–200 KB base64 JSON in every placement API call. Once a campaign is paused/rejected/deleted, uncached requests immediately stop returning `200`.)_
2. **Multi-campaign selector (`src/lib/ad-delivery-service.ts`):**
   - Controlled strictly by a **server-only env flag** (`HODIVO_DIRECT_ADS_ENABLED=1`) alongside the existing server-only `BACKEND_INTERNAL_URL` proxy in `next.config.ts` — **no `NEXT_PUBLIC_*` feature flag or backend URL is exposed to the browser**. Client components always call relative `/api/ad-delivery/...`, and toggling `HODIVO_DIRECT_ADS_ENABLED=0` stops serving immediately with no frontend rebuild.
   - Picks eligible campaigns where:
     - `deliveryState = 'active'`
     - `deletedAt IS NULL`
     - `fundedPaise - spentPaise >= VIEW_COST_PAISE`
     - `creative->'sizes'` contains the requested slot size (`compact | tall | wide`)
   - Fair rotation: simple weighted random or round-robin across eligible campaigns (no starvation, no single campaign hogging 100% of views).
   - **Security & in-flight billing rule:** Both `issueAdDelivery()` and `recordAdDeliveryEvent()` lock `AdCampaign FOR UPDATE` on **primary `prisma`** AND re-verify `deliveryState === 'active' && deletedAt === null` inside the transaction. If an owner pauses/deletes or an admin rejects a campaign _after_ a visitor loaded the page, `recordAdDeliveryEvent()` **refuses to debit** new views/clicks (no surprise post-pause or post-reject charges).
3. **Click safety for `rejected` campaigns:**
   - **Critical:** On `POST /api/ad-delivery/click`, if `deliveryState === 'rejected'`, do **not** 303-redirect the user to the advertiser's destination URL — log a structured rejection event (`deliveryId`, `campaignId`, `'campaign_rejected_at_click_time'`) and return `410 Gone`. (For `paused` or out-of-budget campaigns, redirecting without charging is harmless.)
4. **Update client component:**
   - Rename/generalize `components/ads/hodivo-pilot-ad.tsx` → `hodivo-direct-ad.tsx` (keeping `ad-view-queue.ts` unchanged — it already deduplicates and batches delivery IDs cleanly across campaigns).
   - Switch `<img src>` from inline base64 data URL to `/api/ad-delivery/media/:campaignId/:size`.
   - When the server-side `HODIVO_DIRECT_ADS_ENABLED` flag is off, `POST /api/ad-delivery/placements` returns `204` so the client falls back cleanly to `<FeedPlacementPromo />` (zero `NEXT_PUBLIC_*` env var required).
   - Wire into **only** the dedicated Hodivo Direct Ad slots (never touching AdSense `googleSlot`s).

---

## Kill switch & rollback

- Set `HODIVO_DIRECT_ADS_ENABLED=0` on the API server (no frontend rebuild needed because no `NEXT_PUBLIC_*` flag is used).
- New `POST /api/ad-delivery/placements` calls immediately return `204` (showing `<FeedPlacementPromo />`), and `recordAdDeliveryEvent()` can be gated to stop billing immediately while investigating.
- For a single bad campaign, use `/admin/ads` → **Reject** (blocks new placements, stops billing, returns `410` on clicks, and stops serving media once the 60s cache expires).

---

## Independent review log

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
