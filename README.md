# KAIROFORGE AI ULTRA

A full-stack Arabic/English AI assistant with account and guest access, chat, file analysis, image/video generation, real-time voice, configurable daily/monthly quotas, and a protected developer administration API.

## Technology

- Web: Vite, JavaScript, responsive RTL/LTR CSS
- API: Node.js, Express
- Database: SQLite
- Authentication: JWT and bcrypt
- AI: Gemini and OpenAI providers
- Android: Capacitor

## Configuration

Copy `.env.example` to `.env`. Never commit API keys or secrets.

Required for core chat:

- `GEMINI_API_KEY` — Google Gemini API key
- or `OPENAI_API_KEY` — OpenAI fallback/chat key

Feature keys:

- `OPENAI_API_KEY` — image generation and real-time voice
- `OPENAI_VIDEO_API_BASE` — OpenAI retired its Videos API on 2026-09-24, so video generation stays unavailable unless this points to a compatible provider
- `GEMINI_API_KEY` — image/PDF/file multimodal analysis
- `GEMINI_MODEL` — defaults to `gemini-3.5-flash-lite`
- `OPENAI_TEXT_MODEL` — defaults to `gpt-6-luna`
- `OPENAI_IMAGE_MODEL` — defaults to `gpt-image-2.6-flare`
- `OPENAI_VIDEO_MODEL` — defaults to `sora-2` (compatible providers only)
- `OPENAI_REALTIME_MODEL` — defaults to `gpt-realtime-2.1-mini`

Server:

- `PORT` — API port, default `8787`
- `JWT_SECRET` — required in production; use a random secret of at least 32 characters
- `DATABASE_PATH` — SQLite database path
- `APP_ORIGIN` — comma-separated, exact allowed origins for CORS; required in production. Include the deployed web origin and any Capacitor WebView origins used by the app.
- `VITE_API_URL` / `PUBLIC_API_URL` — public API URL used by web and Android clients
- `OWNER_EMAIL` and `OWNER_PASSWORD` — initial private owner account

## Run

```bash
npm install
cp .env.example .env
npm run dev
```

Web: `http://localhost:5173`
API: `http://localhost:8787`

Production:

```bash
npm run build
npm start
```

Serve the API over HTTPS in production. Set `JWT_SECRET` to a random value of at least 32 characters, `APP_ORIGIN` to the exact comma-separated web and Capacitor origins, and `VITE_API_URL` to the public HTTPS API URL before building.

## Railway

`railway.json` sets the start command, the `/api/health` health check and restart-on-failure. The service needs:

- `JWT_SECRET` (32+ random characters) — the server refuses to start without it
- a volume (for example mounted at `/data`) — otherwise accounts and chats are erased on every redeploy
- a public domain
- the provider keys and owner account above

The database path follows the volume and the allowed web origin follows the public domain automatically.

## Android

The repository includes a synced Capacitor Android project. Set `VITE_API_URL` to the production HTTPS API URL, then:

```bash
npm run android:sync
npm run android:build
```

The debug APK is created at `android/app/build/outputs/apk/debug/app-debug.apk`.

### GitHub Actions APK

The **Android APK** workflow runs for pushes and pull requests targeting `main`, and for pushes to `appjet`. It can also be started manually from the repository's **Actions** tab; when dispatching manually, choose the `appjet` branch and optionally provide the deployed API URL in the `api_url` input. After a successful run, open the run's **Artifacts** section and download `kairoforge-ai-ultra-debug-apk`; extract the downloaded ZIP to get `app-debug.apk`.

For the installed app to reach your backend, add a repository Actions variable named `PUBLIC_API_URL` with the HTTPS base URL of your deployed API (for example, `https://api.example.com`). This is a URL, not a secret. The workflow passes it to the production web build as `VITE_API_URL`. API provider keys stay on the server and are not needed by this workflow. The workflow refuses to build if neither the `PUBLIC_API_URL` variable nor the manual `api_url` input is an HTTPS URL, so the APK cannot silently use an old default server.

Android requires the `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and `INTERNET` permissions. WebRTC requires HTTPS or a trusted local HTTP development environment and microphone permission approval.

## V3 INFINITY EDITION

The current UI and feature set carries the KAIROFORGE AI ULTRA — TITAN EXCLUSIVE V3 INFINITY EDITION identity: ultra-dark neon-purple glass styling (`src/infinity.css`), 3D cards, cinematic aurora motion, a phone bottom navigation bar and a welcome splash crediting «مصطفى المطور».

New and upgraded modules:

- **TITAN AI chat**: replies in the user's language (Arabic and Iraqi dialect supported; no automatic translation), keeps conversation context, analyzes files, writes content, summarizes and manages chat history.
- **Live Voice** (`#/voice`, `/api/voice/session`, `/api/voice/history`): Iraqi female voice by default, optional male/deep male voices, dialect/speed/pitch controls, barge-in, microphone mute, reconnect, call states (IDLE, CONNECTING, LISTENING, THINKING, SPEAKING, PAUSED, RECONNECTING, ERROR), RMS-driven wave and spoken commands such as «صوت رجل عميق» or «تكلمي أسرع».
- **AI Studio** (`#/studio`, `/api/image`, `/api/images`, `/api/images/:id/download`): real image generation, gallery, download and history.
- **TITAN Code Lab** (`#/codelab`, `/api/code-lab/suggest`, `/api/code-lab/check`): reads project files, suggests edits, shows a real line diff, applies only after approval and runs safe syntax checks without executing code.
- **Projects and Files**: upload, download, search, delete and per-user ownership checks.
- **Tools, account, settings, history**: all tools use real provider-backed services; no mock buttons.

Checks and tests:

```bash
npm test        # Node 22.13+ / 24 / 26 required for node:sqlite
npm run build
```

The suite (`test/titan.test.js`, `test/server.test.js`, `test/infinity.test.js`) covers auth, role authorization, provider routes, quotas, projects/files, image gallery isolation, voice options/commands/history, code lab prompt/diff/syntax checks, database migration, persistence and deployment safety.

Deployment notes for the AppJet web build: `Dockerfile` serves the Express API and built web client on port 3000 (`node:26-alpine`). Set `JWT_SECRET`, `GEMINI_API_KEY` and `OPENAI_API_KEY` in Settings → Environment variables before publishing; without provider keys the app still serves, but AI features return an explicit configuration error (never a fake response).

Android APK is not compiled by AppJet; the Capacitor project remains source-only here. Build it locally or in Android Studio with `npm run android:sync && npm run android:build` after setting `VITE_API_URL` to the deployed HTTPS API URL.

## API behavior

- Registered users and guests receive server-enforced configurable daily and monthly limits.
- Default limits are 5 daily / 150 monthly for accounts and 5 daily / 50 monthly for guests; the owner can change them in the developer dashboard.
- The developer/owner account has unlimited in-app usage within provider limits.
- There are no points, gift codes, subscriptions, purchases, or top-up features.
- API keys remain in server environment variables and are never returned to clients.
- Unconfigured providers return an explicit `503` configuration message.
- Accounts, guest sessions, conversations, messages, usage, settings, audit logs, and sanitized error metadata persist in SQLite.
- Fresh databases do not create legacy payment/points tables or account columns; existing legacy rows and columns are preserved without being exposed as active features.
- Administration endpoints begin at `/api/admin`.

## Roles

- `owner`: everything, including settings, roles, backups, provider tests and announcements.
- `admin`: views and manages ordinary users only.
- `user` / guest: their own chats, projects, files and account.

Project storage limits: guest 5 MB, user 50 MB, admin 200 MB, owner 500 MB; 2 MB per file.

## Backups and restore

The owner creates and downloads backups from the Admin page. They are stored in `backups/` beside the database (on the Railway volume), and the 7 newest manual backups are kept. A `premigration` copy is taken automatically before the one schema change to an existing database.

To restore:

1. Download a backup from the Admin page and keep a copy of the current database.
2. Stop the server.
3. Replace the file at `DATABASE_PATH` with the backup and delete the `-wal` and `-shm` files beside it.
4. Start the server and check `/api/health`.

A backup on the same volume does not protect against losing the volume, so keep downloaded copies elsewhere.

## Owner configuration

Set `OWNER_EMAIL` and `OWNER_PASSWORD` before the first server start. The account is created only if it does not exist. An existing account is never given a new password; it is promoted to owner only if its password already equals `OWNER_PASSWORD`.

The owner support Telegram handle from the product brief is `@V6v5V`.

## Latest verification and delivery status

Recorded on 2026-12-30 for the `appjet` branch:

- **Local checks:** the Node API test suite and the production Vite build passed with Node 24. The suite covers authentication and sessions, user isolation, projects, file upload/download/quota checks, TITAN AI chat and provider routing, Live Voice options/session/history, AI Studio image gallery/download/delete isolation, and TITAN Code Lab suggest/apply/syntax-check behavior.
- **Browser checks (local, test providers only):** registration, login, project and file creation, TITAN AI chat, AI Studio image generation/save, and the full TITAN Code Lab walkthrough passed with no page or network errors. The Code Lab walkthrough selects `main.js`, submits an AI edit request, applies the diff, and runs the syntax check (`Checked: 1`, `Passed: 1`). Its browser locator was corrected to target the visible select (`#lab-file:has(option[value="1"])`) instead of waiting for a hidden `<option>` element; the corrected replay passed all 15 steps and 5 assertions.
- **Dependency scan:** 256 npm packages were checked with 0 known high/critical findings. The scan is marked incomplete because the Android Gradle files have no resolved dependency lockfile; Android Gradle dependency versions are not covered by this npm scan.
- **Live AppJet deployment:** not published yet. The branch has 0 saved Settings environment variables and requires `JWT_SECRET`, `GEMINI_API_KEY`, and `OPENAI_API_KEY`. Real Gemini/OpenAI connectivity and the live deployed workflows have not been verified and must not be reported as tested until those values are saved in Settings → Environment variables and a deployment is checked.
- **Android APK:** source-only in this workspace and not compiled here. The Capacitor project, Gradle wrapper, and workflow are prepared. Local build requires JDK 21, Android SDK platform 35 and build-tools 35.0.0, then `VITE_API_URL=https://<deployed-api-host>` with `npm run android:sync && npm run android:build`. The workflow uploads `android/app/build/outputs/apk/debug/app-debug.apk` as artifact `kairoforge-ai-ultra-debug-apk`; it runs from manual dispatch, pushes to `appjet`/`main`, or PRs to `main`, and requires `PUBLIC_API_URL` or the manual `api_url` input. No Android build result or device test has been executed by AppJet.
