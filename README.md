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

- `OPENAI_API_KEY` — image generation, video generation, and real-time voice
- `GEMINI_API_KEY` — image/PDF/file multimodal analysis
- `GEMINI_MODEL` — defaults to `gemini-2.5-flash`
- `OPENAI_IMAGE_MODEL` — defaults to `gpt-image-1`
- `OPENAI_VIDEO_MODEL` — defaults to `sora-2`
- `OPENAI_REALTIME_MODEL` — defaults to `gpt-4o-mini-realtime-preview`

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

## Android

The repository includes a synced Capacitor Android project. Set `VITE_API_URL` to the production HTTPS API URL, then:

```bash
npm run android:sync
npm run android:build
```

The debug APK is created at `android/app/build/outputs/apk/debug/app-debug.apk`.

### Android Release APK

The separate **Android Release APK** workflow is manual-only and has no Railway deployment steps. It uses JDK 21, Android SDK 35, and Build Tools 35.0.0, then uploads a verified signed APK as a workflow artifact.

Before running the workflow, store these repository Actions secrets: `ANDROID_RELEASE_KEYSTORE_BASE64`, `ANDROID_RELEASE_STORE_PASSWORD`, `ANDROID_RELEASE_KEY_ALIAS`, and `ANDROID_RELEASE_KEY_PASSWORD`. The keystore is materialized only in the temporary runner directory and is not committed or printed. Do not configure these secrets until the permanent release keystore is safely available. The local `scripts/build-android-release.sh` uses the same signing environment variables and expects the keystore outside the repository.

Both Android workflows and the local Release script run `scripts/check-build-security.py` before building. It fails without displaying paths or matching secret values if protected credentials/data files or common exposed-key patterns are found.

GitHub permits manual dispatch only after the workflow definition is present on the repository's default branch, and the requested source commit must be available remotely. This workflow remains on the development branch; do not copy it to the default branch until its effect on Railway auto-deployment is confirmed.

### GitHub Actions APK

The **Android APK** workflow runs for pushes and pull requests targeting `main`, and can also be started manually from the repository's **Actions** tab. After a successful run, open the run's **Artifacts** section and download `kairoforge-ai-ultra-debug-apk`; extract the downloaded ZIP to get `app-debug.apk`.

For the installed app to reach your backend, add a repository Actions variable named `PUBLIC_API_URL` with the HTTPS base URL of your deployed API (for example, `https://api.example.com`). This is a URL, not a secret. The workflow passes it to the production web build as `VITE_API_URL`. API provider keys stay on the server and are not needed by this workflow.

Android requires the `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, and `INTERNET` permissions. WebRTC requires HTTPS or a trusted local HTTP development environment and microphone permission approval.

## API behavior

- Registered users and guests receive server-enforced configurable daily and monthly limits.
- Default limits are 5 daily / 150 monthly for accounts and 5 daily / 50 monthly for guests; the owner can change them in the developer dashboard.
- The developer/owner account has unlimited in-app usage within provider limits.
- There are no points, gift codes, subscriptions, purchases, or top-up features.
- API keys remain in server environment variables and are never returned to clients.
- Unconfigured providers return an explicit `503` configuration message.
- Accounts, guest sessions, conversations, messages, usage, settings, audit logs, and sanitized error metadata persist in SQLite.
- Fresh databases do not create legacy payment/points tables or account columns; existing legacy rows and columns are preserved without being exposed as active features.
- Owner-only endpoints begin at `/api/admin`.

## Owner configuration

Set `OWNER_EMAIL` and `OWNER_PASSWORD` before the first server start. The configured account is synchronized to the owner role and configured password on startup.

The owner support Telegram handle from the product brief is `@V6v5V`.
