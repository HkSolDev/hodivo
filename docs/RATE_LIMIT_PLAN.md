# Rate limit plan (2026-12-29)

Written in the form `AGENTS.md` asks for: goal, limit, proof, stop point.
Traffic today is small, so only step 1 is worth doing now.

## Problem

The profile, mock test and advertise pages ask the API who is signed in without
saying which visitor they are asking for. All visitors therefore share one
allowance of 120 checks a minute. Past it, a signed-in person looks signed out.

## Step 1: count each visitor separately (now)

- **Goal:** every "who is signed in?" check counts against the visitor who made
  the request.
- **Done when:**
  1. The three pages and the paper PDF check use one shared function that sends
     the cookie and `cf-connecting-ip`.
  2. A test that fails today passes.
  3. Tests, typecheck, lint, Prettier and a production build pass.
  4. Another model has reviewed it, and it is merged and deployed by the owner's
     decision.
  5. The owner, signed in, opens the three pages and is still signed in.
- **Limit:** no change to the limit numbers, the sign-in limiter, the database
  or server settings. Pages look the same.
- **Proof:** the new test. The live site is not load tested.
- **Stop point:** draft PR. Merge only when the owner says so.

### Process

1. Write the failing test.
2. Add the shared function.
3. Use it in the four places.
4. Run the checks.
5. Open the draft PR and get the review.

### Why it is built this way

- **Why pass the address:** the check travels from our website server to the
  API, so the API would otherwise see our server, not the visitor. Passing
  `cf-connecting-ip` gives each visitor their own limit. Cloudflare sets that
  header and overwrites what a visitor sends, so it cannot be faked while the
  site is reached only through the tunnel.
- **Why one function:** `lib/auth/server-session.ts` is the only place server
  code asks who is signed in. Four copies meant a fix could miss one. The test
  `tests/server-session.test.ts` fails if one of the four goes back to its own
  call.
- **Why not skip the limit with a secret key:** it adds a secret to manage and
  leaves those pages with no limit at all.
- **Why the limit numbers stay:** 120 a minute is plenty for one person. The
  fault was that everyone shared it.
- **Why any doubt means signed out:** an API error or a reached limit must never
  show private content.

## Step 2: Cloudflare flood rule (owner, any time)

- **Goal:** stop floods on `/api/` before they reach the server.
- **Done when:** the rule is saved, the site, a paper PDF and the sitemap still
  load, and Security > Events shows no real visitors blocked after a week.
- **Rule:** path starts with `/api/`, not `/api/internal/`, not a verified bot;
  500 requests in 10 seconds per IP; block for 10 seconds.

## Parked: sliding window

Change `src/lib/rate-limit.ts` from a fixed minute to the last 60 seconds. Start
it only if logs show visitors using bursts at the minute reset, or before adding
a second server (which also needs a shared store).
