# Hisably

Hisably is an offline-first personal money manager. The first prototype has become a Next.js app with real account sessions, Turso/libSQL storage, an IndexedDB outbox for offline changes, an installable PWA, and an Android phone-shell project.

> **Security note:** a Turso token was pasted into the original chat request. Do not commit or reuse that token. Rotate it in Turso and put the replacement directly in the server environment/Vercel dashboard. It is never needed by browser code.

## What works

- Email/password account creation and sign-in through **Better Auth** (secure password hashing and persistent sessions).
- Google OAuth support through Better Auth when Google web-client credentials are configured.
- Turso/libSQL for both auth tables and application records.
- Per-user IndexedDB databases for offline reads and writes.
- An outbox with coalesced operations, automatic sync on reconnect and every 30 seconds, and manual **Sync now**.
- Soft deletes, idempotent upserts, cursor pagination, and last-write-wins conflict handling.
- Server-side authentication and ownership checks on every sync request.
- Income, expense, lending, borrowing, receipts, repayments, people dues, reports, themes, JSON backup/restore, and legacy localStorage migration.
- Installable PWA manifest, icons, and a service worker for offline app-shell caching.
- Capacitor Android project and a GitHub Actions APK release workflow.

## Stack

- Next.js 16 / React 19 / TypeScript
- Better Auth + Kysely + `@libsql/kysely-libsql`
- Turso/libSQL (`@libsql/client`)
- IndexedDB for the browser-local database
- Capacitor 8 for the Android wrapper

The website uses same-origin API routes. The Turso URL and token are server-only environment variables; no database token is shipped to the browser.

## Local development

1. Copy the environment template:

   ```bash
   cp .env.example .env.local
   ```

2. For a quick local database, set:

   ```dotenv
   TURSO_DATABASE_URL=file:./data/hisably-dev.db
   BETTER_AUTH_SECRET=replace-with-a-long-random-local-value
   BETTER_AUTH_URL=http://localhost:3000
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   ```

   For Turso, use your `libsql://` URL and a server-side token instead. The local `file:` option is only for development.

3. Install, migrate, and start:

   ```bash
   npm install
   npm run db:migrate
   npm run dev
   ```

   Open `http://localhost:3000`. The migration is idempotent and creates the Better Auth tables plus `hisably_people`, `hisably_transactions`, and `hisably_settings`.

### Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run build` runs the idempotent database migration before compiling. Use `npm run build:web` when you only want to compile the web/phone shell without touching the database.

## Google sign-in setup

Better Auth's Google provider is enabled when both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are present. Create a **Web application** OAuth client in Google Cloud Console, then configure:

- Authorized JavaScript origin: your deployed HTTPS origin, for example `https://your-app.vercel.app`.
- Authorized redirect URI: `https://your-app.vercel.app/api/auth/callback/google`.
- The same callback URI for any custom domain you add.

Add the client ID and secret to the Vercel environment, set `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` to the deployed HTTPS origin, and redeploy. Do not paste OAuth secrets into source code or chat. Until then, email/password remains available and the Google button explains that setup is required.

For a public production launch, also configure an SMTP provider if you want email verification and password-reset emails. Better Auth provides the auth primitives; email delivery is a separate production setting.

## Turso schema and sync

Run the migration against the remote database with `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` set:

```bash
npm run db:migrate
```

The API route is `POST /api/sync`. It accepts a bounded batch of full-record operations and an optional `(updatedAt, id)` cursor. Records are namespaced by the authenticated Better Auth user ID. Deletes are tombstones so other devices can converge instead of losing deletion information.

The browser stores records locally first and only then queues the operation. A newer remote record wins a conflict; a pending local operation is not overwritten during the pull phase. Backups contain records without account ownership fields and are assigned to the signed-in user on import.

## Vercel deployment

1. Push the app to the repository and import `dmoshiur/hisably` into Vercel as a Next.js project.
2. Add these **Production** environment variables (and Preview if desired):

   | Variable | Value |
   | --- | --- |
   | `TURSO_DATABASE_URL` | Your Turso `libsql://` database URL |
   | `TURSO_AUTH_TOKEN` | A newly rotated, server-only Turso token |
   | `BETTER_AUTH_SECRET` | A long random value, e.g. from `openssl rand -hex 32` |
   | `BETTER_AUTH_URL` | Your deployed HTTPS origin |
   | `NEXT_PUBLIC_APP_URL` | The same deployed HTTPS origin |
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Your Google web OAuth client, when ready |

3. Run `npm run db:migrate` once against Turso, then deploy. Better Auth uses the Vercel deployment origin as a trusted origin automatically; custom domains should also be added to the auth allowlist.

## Phone app and GitHub release

The Android project is in `android/`. It is a Capacitor shell that loads the deployed HTTPS PWA, preserving the same origin for auth cookies and IndexedDB. It does not contain a database password or a localhost URL.

To build locally with Android Studio/Android SDK installed:

```bash
HISABLY_APP_URL=https://your-app.vercel.app npm run phone:apk
```

For a GitHub release:

1. The workflow falls back to `https://hisably-blond.vercel.app`, the verified public production domain. If you deploy to a different URL later, open **Settings → Secrets and variables → Actions → Variables** and add or update `HISABLY_APP_URL` with that HTTPS URL (this is a public app URL, not a secret). The deployment must be publicly accessible; Vercel SSO protection must be disabled or an approved custom domain must be used.
2. Open **Actions → Build Hisably phone release → Run workflow** on the app branch. The workflow builds the web app, syncs Capacitor, assembles a debug APK, and creates or updates a `phone-<commit-sha>` GitHub release with the APK.
3. Download the APK from that release and install it on an Android device. The first online launch is needed to load and cache the app shell; subsequent offline use depends on the PWA/service-worker cache and the local IndexedDB data.

The release APK is a debug/unsigned prototype, not a Play Store-signed AAB. For store distribution, create a signed release build and upload the AAB instead.

## Project layout

```text
src/app/api/auth/[...all]  Better Auth handler
src/app/api/sync           Authenticated Turso sync API
src/lib/offline-db.ts      Per-user IndexedDB + outbox
src/lib/sync.ts            Browser sync runner
src/lib/auth.ts            Server-only auth configuration
src/components/            Auth and money-manager UI
db/schema.sql              Idempotent SQLite/libSQL migration
capacitor.config.ts        Android phone-shell configuration
.github/workflows/         Android release workflow
```
