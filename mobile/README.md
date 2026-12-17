# BuildWithVishant — Mobile App (React Native + Expo SDK 57)

Android app for the same backend the website uses (no second API, no mock data, no second auth system).

> **Build status: NOT yet built or run on a device.** All code was written and checked without network access or
> Android tooling (no `npm install`, emulator or `eas build` was possible). What *has* been verified is listed under
> [Tests](#tests). Treat the first APK as a test build and run through the checklist at the bottom.

## Setup (development)

```bash
cd mobile
npm install
npx expo install --check      # lets Expo correct any package version it does not like
cp .env.example .env          # EXPO_PUBLIC_API_URL: your machine's LAN IP for a physical device
npx expo start
```

Google/GitHub sign-in and the PDF reader need a **dev-client or standalone build** (see Limitations); email/password works anywhere.

## Build the APK (preview profile)

Requires a free Expo account. Run from `mobile/`:

```bash
npm install
npm test                                  # optional but recommended
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
# or:  npm run build:apk
```

When the build finishes, EAS prints a download link / QR code for the `.apk`. The `preview` profile (in `eas.json`)
builds an installable APK with `distribution: internal` and sets `EXPO_PUBLIC_API_URL=https://portfolio-3h2m.onrender.com/api`.
`npm run build:aab` (profile `production`) builds the Play Store bundle. The Android package is `com.vishant.buildwithvishant`,
the deep-link scheme is `buildwithvishant`. `android.versionCode` starts at 1 (`appVersionSource: local`): raise it in
`app.json` before every Play Store upload.

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `.env` / `eas.json` | Backend base URL (ends in `/api`). Never put secrets in `EXPO_PUBLIC_*` variables — they ship inside the app. |
| `EXPO_PUBLIC_WEB_URL` | optional | Website origin, default `https://buildwithvishant.in`. Used for share links and as the PDF reader's base URL (the API only sends CORS headers to its allow-listed website origins). |
| `MOBILE_APP_SCHEME` | **server** `.env` | Deep-link scheme for the OAuth redirect; defaults to `buildwithvishant` (matches `app.json`). |

## Feature status

Legend: ✅ implemented in code · 🟡 partly · ⛔ not built / not available on the backend. Nothing here is device-tested yet.

| Area | Status | Notes |
|---|---|---|
| Email + password login / signup (with required profile photo) | ✅ | JWT kept in `expo-secure-store`; any 401 clears the session |
| Email verification | ✅ | The server emails a link that opens the **website** (`/verify-email/:token`). **Resend** (`POST /api/auth/resend-verification`) is on the signup confirmation screen and on Profile, with loading / success / error / "already verified" states and a 60 s button cooldown. The server enforces the real rate limit. |
| Google / GitHub sign-in | 🟡 | Code complete; needs a dev-client/standalone build **and** OAuth credentials set on the backend |
| Forgot / reset password | ⛔ | The backend has no such endpoint, so there is no UI |
| Edit profile / change avatar | ⛔ | No backend endpoint (the website is read-only too) |
| Home, Projects, Resume, Contact, Settings (Light/Dark/System theme) | ✅ | |
| Guides (block-based notes) | ✅ | List, search, category filter, detail with highlighted code, PDF export of a guide |
| Community PDF notes | 🟡 | Browse, search, subject filter, sort, paging, Saved list, in-app PDF reader, bookmark, download/share, related notes, report, study assistant. **Not built yet:** upload, "My contributions", "Try in Playground" |
| Admin | 🟡 | Guides (create/edit/delete), users (role/edit/delete), contact messages. **Not built yet:** community-note moderation (the API client exists in `services/documents.js`) |
| AI chat | ✅ | Chat, save, history, delete |
| Playground | 🟡 | Single-file editor, language list, run through `/api/playground/execute`, HTML/CSS/JS preview, save / open projects. **Not built yet:** multi-file workspace, folders, sharing, collaborators, local sync |
| Global search, offline cache, push notifications | ⛔ | |

## Security notes

- Tokens live only in `expo-secure-store`. The OAuth redirect URL carries the token; **it is never logged** (there is no
  `console` output in any auth code path, enforced by `tests/security.test.js`).
- Admin screens are hidden from ordinary users, and the server re-checks the role on every admin call.
- `GET /api/contact/messages` is now **admin-only** on the server (`protect` + `authorize('admin')`); previously any
  signed-in user could read every contact message. Covered by `server/tests/contactRoutes.test.js`.

## Limitations and known issues

- **Never built on a device yet.** Package versions (Expo 57 / React Native 0.86) were taken from `package.json` and could not be checked against the registry; run `npx expo install --check` after `npm install`.
- **Expo Go is not enough** for OAuth (it cannot own the `buildwithvishant://` scheme) or for `react-native-webview`-based features. Use a dev-client or the APK.
- The PDF reader loads PDF.js from the jsDelivr CDN, so reading PDFs needs an internet connection. There is no offline note cache.
- After verifying your email on the website, the app only shows "verified" once the profile is reloaded (restart the app or log in again); there is no automatic refresh yet.
- The verification email is sent in the background by the server, so a signup can succeed even if the email fails to send (for example when the host blocks SMTP). That is why the resend button is on the confirmation screen.
- `POST /api/resume/upload` only requires being signed in (not admin) on the **server**. The mobile app does not use it, but the endpoint should get `authorize('admin')` too. Not changed here.
- `android.permission.READ_EXTERNAL_STORAGE` is still declared in `app.json`; it is probably unnecessary (the image picker handles its own permissions). Test and remove before a Play Store release. `RECORD_AUDIO` was removed (nothing records audio).
- The legacy `mobile/lib/shared/*` files are generated copies of web code (`npm run sync:shared`); do not edit them by hand.

## Tests

```bash
cd mobile && npm test         # 21 tests (services, OAuth parsing, security, resend, API contract)
cd server && npm test         # includes contactRoutes.test.js (needs `npm install` in server/)
```

- `tests/security.test.js` — no `console` output in auth code, OAuth callback parsing, resend outcomes, 401 handling.
- `tests/endpoints.test.js` — every request the app can make is matched against the routes the server really registers (method + path).
- Tests do not render screens or start an emulator; they cover logic only.

## First-run checklist (on a real device)

1. Install the APK, open the app (splash → Home). The free Render backend can take ~30 s to wake up on the first request.
2. Sign up with a photo → confirmation screen → tap **Resend verification email** → open the link on the website.
3. Log in/out; kill and reopen the app (session persists).
4. Notes → Guides → open a guide; Community PDFs → open a note, zoom, bookmark, ask the assistant.
5. Google / GitHub sign-in returns to the app.
6. Playground: run code; AI: send a message; Contact: send a message.
7. As an admin: Admin screen loads users, notes and messages; as an ordinary user it does not.
