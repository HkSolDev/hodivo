# Hodivo local development

## First-time setup

Use Node 24, the repository’s pnpm version and Docker with Compose. Run `pnpm install --frozen-lockfile` on a fresh checkout.

## Start a development session

Open Docker Desktop if it is stopped, then run this from the repository root.

```sh
pnpm dev:local start
```

The command starts PostgreSQL and Redis, applies pending migrations, and runs
Fastify, the sync worker and Next.js together. Leave that terminal running.
Press **Ctrl+C** to stop the app processes. Docker services stay up and stored
data persists. Stop any individually launched app processes before using this
command so ports 8080 and 8081 are available.

With those running, optionally import the repository’s curated mock-test papers and open [the local catalogue](http://localhost:8080/mock-tests).

```sh
pnpm dev:local seed
```

| Service              | Local address           |
| -------------------- | ----------------------- |
| Next.js              | `http://localhost:8080` |
| Fastify              | `http://127.0.0.1:8081` |
| PostgreSQL primary   | `127.0.0.1:55432`       |
| PostgreSQL read copy | `127.0.0.1:55433`       |
| Redis                | `127.0.0.1:56379`       |

Next.js sends API requests to the local Fastify instance. Fastify writes to the primary and serves public reads from the read copy. The sync worker consumes the local Redis stream. Setup applies the same Prisma migrations to both databases. Seed first loads the seven shared SSC preview questions into the local databases, then uses the local admin HTTP API and generated token for the curated papers. The remaining datasets start empty.

The local runner clears inherited service settings, pins local addresses and keeps IndexNow disabled. Fastify, Prisma and the worker start with dotenv directed to `/dev/null`. Next.js can read its usual env files, with its backend URL, site URL, revalidation token and IndexNow flag fixed by the runner. Use the local commands for day-to-day work. Stop infrastructure with `pnpm dev:local down`. The local volumes persist across restarts.

## Verify advertiser replica routing

The same split applies locally. Campaign and draft writes use the primary on
55432 and record a sync event in the same transaction. The worker reads the
local Redis stream and copies the advertiser's draft and campaign list data to
55433. **My ads** reads that copy. A save returns the committed primary result
immediately. A fresh list can lag until the worker has applied the event.

After updating an existing local checkout, restart the worker to pick up the
advertiser event and copy previously saved accounts once:

```sh
pnpm dev:local backfill-advertiser
```

The command uses the pinned local databases. Checkout eligibility still uses
the primary and Razorpay because the replica can lag a reservation or funding
change. Session verification still uses the shared auth guard and local auth
Redis.

## Advertiser artwork storage

The default isolated stack stores draft and campaign images in separate
temporary directories. When starting the API with a dedicated private artwork
bucket, set `AD_ARTWORK_R2_BUCKET`, `AD_ARTWORK_R2_ACCESS_KEY_ID`, and
`AD_ARTWORK_R2_SECRET_ACCESS_KEY` together. The account endpoint comes from
`R2_ENDPOINT` or `R2_ACCOUNT_ID`, with an optional `R2_REGION`.
Use a bucket with public access disabled and credentials scoped to listing,
reading, writing, and deleting objects in that bucket. Keep the public papers
bucket separate. Use a loopback R2 fixture for local tests and synthetic images
for preview verification.

## Homepage advertiser delivery pilot

Apply the local migrations with `pnpm dev:local setup`. Select the UUID of a
funded synthetic campaign whose creative has a compact banner for feed slots
or a wide banner for the footer. Make sure its campaign record has synced to
the local replica. Start the isolated stack with both pilot flags:

```sh
HODIVO_AD_DELIVERY_PILOT_CAMPAIGN_ID=YOUR_CAMPAIGN_UUID \\
NEXT_PUBLIC_HODIVO_AD_DELIVERY_PILOT=1 pnpm dev:local start
```

Use the existing local homepage ad slots. Each slot issues its own delivery
ID and can qualify once. Return to My Ads after the worker syncs to inspect
the updated view count, click count, and balance. The pilot flags are local
only. Live Google placements continue to use their existing fallback.

## Sign in as the dummy student

Open [Local sign-in](http://localhost:8080/api/auth/local-sign-in) and select
**Continue as Local Student**. The first sign-in creates
`student@hodivo.test` in the local database. Later sign-ins reuse the account
and its mock-test history. The launcher generates a local session secret during
setup. The dummy sign-in route is limited to the isolated local stack.

Shared sign-in prompts offer **Open local sign-in** when the local launcher
uses the dummy account. On Resize, this opens a separate tab so the
prepared file stays available in the tool.

Leave the existing `BACKEND_INTERNAL_URL` in `.env` as it is. The local
launcher sets it to `http://127.0.0.1:8081` on startup. Check
[frontend health](http://localhost:8080/api/health) to confirm the connection.

## Optional Google OAuth and passkeys

For Google-specific testing, create a separate Google OAuth **Web application** client for development. Use `http://localhost:8080` as the browser origin and authorize `http://localhost:8080/api/auth/callback/google` as the redirect URI. If the Google app is in testing mode, add the account you will use as a test user.

Create the gitignored `.env.hodivo-dev-auth` file with these settings and restart the local API to switch from dummy sign-in to Google. Rename the file and restart to switch back. Generate a fresh auth secret locally with `openssl rand -hex 32`.

```dotenv
AUTH_ENABLED=true
BETTER_AUTH_SECRET=<local random secret>
GOOGLE_CLIENT_ID=<development client ID>
GOOGLE_CLIENT_SECRET=<development client secret>
```

Use `localhost` consistently in the browser for Google callbacks and passkeys. After sign-in, verify the local profile, start a timed mock, save an answer, refresh, submit and check history. Use a second test account to check attempt ownership.
