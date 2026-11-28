# MineBeacon

A Minecraft server discovery site with live player counts, server details, 24-hour player history, favorites, and a shared directory of servers added by signed-in users. The static site and API both run on Cloudflare Pages; data lives in Cloudflare D1. Sign-in uses Google Identity Services, so any verified Google/Gmail account can add and manage servers.

## Pages

- `index.html` introduces MineBeacon and shows a small live network summary.
- `servers.html` contains the searchable directory, favorites, address checker, live counts, expandable details, and 24-hour graphs. Signing in from here opens the creator dashboard.
- `dashboard.html` is the creator dashboard. Google sign-in unlocks a form to add your own server and a list to manage or remove your submissions.
- `leaderboard.html` is the Player Stats browser built from public directory providers.
- `server.html?address=mc.example.net` shows an individual server profile with status, MOTD, metadata, live count, and history.
- `about.html`, `404.html`, `sitemap.xml`, and `robots.txt` cover documentation and crawlers.

## How the shared server directory works

Visitors can browse without an account. To add a server, they sign in with Google:

1. Google Identity Services returns an ID token in the browser. Nothing is trusted until the API verifies it.
2. The Pages Function at `functions/api/auth/google.js` verifies the token signature against Google's public JWKS, checks the audience, issuer, expiry, and email verification, then upserts the user in D1.
3. The API sets a signed, HttpOnly session cookie. All submissions are tied to that user.
4. `POST /api/servers` writes the server to the `community_servers` table. By default it becomes public immediately (`active`). Set `REQUIRE_MODERATION = "true"` in `wrangler.toml` to make new submissions `pending` until approved.
5. Signed-in users can see their submissions at `/api/servers?mine=1`, remove their own servers with `DELETE /api/servers/:id`, and are limited to three submissions per day.

No email allowlist is applied by default: every verified Google account, including all Gmail accounts, can sign in. Set `ALLOWED_EMAIL_DOMAINS = "gmail.com"` if you want to restrict sign-in to Gmail addresses only. To allow every Gmail user in production, publish the Google OAuth consent screen instead of leaving it in Testing mode with a fixed list of test users.

The browser still saves entries in local storage as a fallback, but shared entries now require Google sign-in.

## Data sources

Minetrack's public WebSocket supplies live counts and 24-hour graphs. MinecraftServer.ID is synced into D1 by the daily collector and is the source for the browsable server directory; MCSRVStat supplies on-demand server details. The site reads `GET /api/catalog` from D1 first and only falls back to the external provider if the database is empty or unavailable. These sources are independent and can disagree; directory counts are synced snapshots, not second-by-second pings. Favorites and a small fallback history stay in browser local storage.

Cloudflare Functions live in `functions/`. D1 tables are created by `migrations/0001_initial.sql` and `migrations/0002_directory.sql`:

- `users` — one row per verified Google account.
- `directory_servers` — the synced public server catalog with names, editions, versions, tags, and snapshot counts.
- `community_servers` — user-added servers with status and submitter.
- `submission_limits` — daily per-user submission counters.
- `player_snapshots` — daily player-count snapshots used by the yearly graph.

## Set up Cloudflare Pages with Wrangler

1. Install dependencies: `npm install`.
2. Create the D1 database and copy the returned ID into `wrangler.toml`:
   ```sh
   npx wrangler d1 create minebeacon
   ```
3. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), select your project (or create one), then:
   - Open **OAuth consent screen** and choose **External**. Add the app name, support email, and developer email. Leave the default `openid`, `email`, and `profile` scopes. You can leave test users while developing, but **Publish app** to let every Gmail account sign in.
   - Go to **Credentials → Create Credentials → OAuth client ID → Web application**.
   - Add these **Authorized JavaScript origins**:
     - `http://localhost:8788` for local Wrangler development
     - `https://minebeacon.pages.dev` and any custom domain you use
     - the static site's origin too, if you host the HTML somewhere other than Pages
   - You do **not** need an authorized redirect URI for this flow.
   - Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into `GOOGLE_CLIENT_ID` in `wrangler.toml`, then redeploy. A client secret is not needed: the ID token is verified server-side.

   The `AIza...` value from a Firebase config is **not** an OAuth client ID. Do not paste it into `GOOGLE_CLIENT_ID`.

   If you see `Error 401: invalid_client` / `The OAuth client was not found`, the deployed site is still using the placeholder or the client ID does not belong to the Google Cloud project that authorized your Pages origin. Update `GOOGLE_CLIENT_ID`, redeploy, and hard-refresh the page.
4. Set server-only secrets:
   ```sh
   npx wrangler pages secret put SESSION_SECRET
   npx wrangler pages secret put CRON_SECRET
   ```
   Use long random values. For local development, copy `.dev.vars.example` to `.dev.vars` and put local values there.
5. Apply migrations:
   ```sh
   npm run db:migrate:local   # local D1
   npm run db:migrate         # remote D1
   ```
6. Run locally with `npm run dev`, or deploy with `npm run deploy`. The Cloudflare project name is `minebeacon` in `wrangler.toml`.

If the static site is hosted somewhere other than Cloudflare Pages, set `MINEBEACON_API_BASE` in `api-config.js` to the Pages origin and set `SITE_ORIGIN` in `wrangler.toml` to the static site's origin. Cookies and CORS are configured from that value.

## GitHub Actions deployment

The `Deploy MineBeacon to Cloudflare Pages` workflow deploys on pushes to `master`. Add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs Pages deployment and D1 edit permissions. Deploy manually with `workflow_dispatch` if needed.

## Daily snapshots (yearly history)

`functions/api/cron/snapshot.js` collects up to ten pages of MinecraftServer.ID listings, upserts them into the `directory_servers` D1 table, records daily snapshots, and checks up to twelve active user-added servers. It is protected by `CRON_SECRET` and accepts `POST` only. Cloudflare Pages Functions do not have their own cron scheduler here, so the `Daily MineBeacon snapshot` GitHub Actions workflow calls it once a day. The browser reads the resulting catalog from `GET /api/catalog`.

Configure:

- Repository variable `MINEBEACON_SNAPSHOT_URL` = `https://<your-project>.pages.dev/api/cron/snapshot`
- Repository secret `CRON_SECRET` = the same value stored in Wrangler

History starts when the collector first runs; older data cannot be backfilled. Stale submission-limit rows are cleaned up during each snapshot run.

## Moderation (optional)

With `REQUIRE_MODERATION = "true"`, new servers are stored as `pending` and are not public. Approve one with Wrangler:

```sh
npx wrangler d1 execute minebeacon --remote --command "UPDATE community_servers SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = 'SERVER_ID';"
```

Set `status` to `rejected` to hide a submission; the user can then submit that address again.

## Privacy and security

The Google client ID is public and safe to commit. Session and cron secrets stay in Wrangler or `.dev.vars`, never in browser code. ID tokens are verified against Google certificates on every sign-in, sessions are signed with `SESSION_SECRET`, state-changing requests require a matching browser origin, and cookies are HttpOnly with SameSite protection. Only the server owner can delete a submission.

## Run the static preview

Without the Wrangler backend, the directory still works with public providers:

```sh
python3 -m http.server 8000
```

Then visit `http://localhost:8000/`. Google sign-in and shared submissions require the Wrangler/Pages setup above.
