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
| `EXPO_PUBLIC_PLAYGROUND_URL` | optional | Playground website origin, default `https://code.buildwithvishant.in`. Only used to build public share links (`<origin>/p/<code>`). |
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
| Home, Resume, Contact, Settings (Light/Dark/System theme) | ✅ | The website's Projects section is intentionally not part of the app |
| Guides (block-based notes) | ✅ | List, search, category filter, detail with highlighted code, PDF export of a guide |
| Community PDF notes | 🟡 | Browse, search, subject filter, sort, paging, Saved list, in-app PDF reader, bookmark, download/share, related notes, report, study assistant. **Upload notes** (PDF picker, title / subject / category / description / semester, progress, server-side moderation) and a **My uploads** filter (shows pending notes too). **Not built yet:** full "My contributions" dashboard (edit / replace / resubmit), "Try in Playground" |
| Admin | 🟡 | Guides (create/edit/delete), users (role/edit/delete), contact messages. **Not built yet:** community-note moderation (the API client exists in `services/documents.js`) |
| AI chat | ✅ | Chat, save, history, delete |
| Playground (multi-file IDE) | ✅ | See [Playground](#playground-multi-file-ide) below. Verified against the website's real backend code in automated tests; **not yet run on a device** |
| Global search, offline cache, push notifications | ⛔ | |

## Playground (multi-file IDE)

The Playground tab is a VS Code-style mobile IDE on the **same backend and the same projects as the website** (`/api/playground/*`,
nothing new on the server). A project saved on the phone shows up on the website and the other way round.

**What it does**
- **Explorer drawer** (☰): folders (expand/collapse), new file / new folder (`a/b/name.ext` creates folders), rename, duplicate, move, delete, set the entry file. Long-press or ⋮ on any row.
- **Tabs** for open files with an unsaved-changes dot; **code editor** with syntax highlighting (27 languages), line numbers, auto-indent, bracket matching/closing, per-file undo/redo, font size and word-wrap, plus a symbol bar (`{ } ( ) ; ...`, Tab) above the keyboard.
- **Language selection**: switching language sets the current project aside and brings it back when you return to that language (same behaviour as the website).
- **Run**: HTML/CSS/JS projects render in an in-app preview (console output is captured); every other language runs on the website's sandbox, **with all project files** for the languages the backend allows several files for (JavaScript, TypeScript, Python, Java, C, C++, C#, Ruby, PHP, Dart, Lua, Perl, R, Bash). Standard input is supported. Other languages report the server's message instead of running.
- **Save online** (`POST` / `PUT /playground`), auto-save of already-saved projects, **conflict protection** (a newer save from the website or another device is never overwritten silently: choose *Overwrite* or *Load theirs*), **Sync now**, and a silent check when you return to the app.
- **Sharing** (owner / full access): private ↔ public link (`<playground origin>/p/<code>`, read-only, secret-looking files like `.env` are hidden by the server and flagged before you publish), "new link", and **collaborators** by email or username with Viewer / Editor / Full access. Viewers get a read-only editor.
- **Projects**: *My projects*, *Shared with me*, and *Open link* (a public project opens as your own copy that you can save).
- **Import / export**: pick files or a ZIP (hostile paths, binaries, `.git`, `node_modules` are skipped and reported) and export the project as a ZIP you can share.
- **Per-account local drafts**: unsaved work survives closing the app, stored under the signed-in account only. Logging out or switching account shows that account's own draft (or an empty guest workspace); one account's draft is never shown to another.
- Existing single-file features are kept: language demos/starters, standard input, console, preview, copy file, clear file, focus mode, projects list with delete, save.

**Needs the server (nothing is faked):** projects, sharing and running code all call the existing API. Without internet you can still edit; drafts are kept on the phone.

**Playground limitations**
- The website's *local folder sync* (browser File System Access) has no phone equivalent; use ZIP import/export instead.
- No live co-editing: collaborators save separately and conflicts are resolved with the Overwrite / Load theirs choice.
- Only text files (the server does not store images or binaries). Limits match the website: 2 MB per file, 10 MB per project.
- The editor loads from a bundled offline page inside a WebView (about 1 MB); on very old Android WebViews it may fall back to a slower rendering. It needs the Android System WebView to be reasonably current.
- The run endpoint is rate-limited by the server (10 runs a minute per address).
- Not verified on a device: touch selection, keyboard behaviour inside the editor WebView, and drawer layout on very small screens.

**Rebuilding the editor page** (only needed if you change `editor-src/index.js`): `cd editor-src && npm install && npm run build` regenerates `lib/editorHtml.generated.js`, which is committed so the app build needs none of it.

## Security notes

- Tokens live only in `expo-secure-store`. The OAuth redirect URL carries the token; **it is never logged** (there is no
  `console` output in any auth code path, enforced by `tests/security.test.js`).
- Admin screens are hidden from ordinary users, and the server re-checks the role on every admin call.
- `POST /api/resume/upload` is now **admin-only** too (it let any signed-in user replace your resume).
- `GET /api/contact/messages` is now **admin-only** on the server (`protect` + `authorize('admin')`); previously any
  signed-in user could read every contact message. Both are covered by `server/tests/adminOnlyRoutes.test.js`.

## Limitations and known issues

- **Never built on a device yet.** Package versions (Expo 57 / React Native 0.86) were taken from `package.json` and could not be checked against the registry; run `npx expo install --check` after `npm install`.
- **Expo Go is not enough** for OAuth (it cannot own the `buildwithvishant://` scheme) or for `react-native-webview`-based features. Use a dev-client or the APK.
- The PDF reader loads PDF.js from the jsDelivr CDN, so reading PDFs needs an internet connection. There is no offline note cache.
- After verifying your email on the website, the app only shows "verified" once the profile is reloaded (restart the app or log in again); there is no automatic refresh yet.
- The verification email is sent in the background by the server, so a signup can succeed even if the email fails to send (for example when the host blocks SMTP). That is why the resend button is on the confirmation screen.
- `android.permission.READ_EXTERNAL_STORAGE` is still declared in `app.json`; it is probably unnecessary (the image picker handles its own permissions). Test and remove before a Play Store release. `RECORD_AUDIO` was removed (nothing records audio).
- The legacy `mobile/lib/shared/*` files are generated copies of web code (`npm run sync:shared`); do not edit them by hand.

## Tests

```bash
cd mobile && npm test         # 33 tests: services, OAuth parsing, security, resend, API contract, Playground logic, ZIP
cd mobile && npm run test:editor   # 8 tests: the real editor page in jsdom (needs `npm install` in mobile/editor-src)
cd server && npm test         # 111 tests incl. adminOnlyRoutes and playgroundMobileFlow (needs `npm install` in server/)
```

- `server/tests/playgroundMobileFlow.test.js` — the phone's Playground code against the website's real routes, controllers and auth over HTTP: multi-file create / rename / delete / save, two-device conflicts, **real multi-file runs** (Python, JavaScript, C++, Java via a local executor that runs the installed interpreters), private / public / collaborator access, user isolation, logout, import / export, errors. Only MongoDB and the production sandbox are replaced by test stand-ins. It needs `python3`, `node`, `g++` and a JDK on the machine; a missing runtime skips its test.
- `server/tests/adminOnlyRoutes.test.js` — contact messages and resume upload are admin-only (real Express + JWT).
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


## Latest UI changes (not device-tested)

- **Upload notes**: `app/upload-notes.jsx` -> `POST /api/documents` (same endpoint as the website). The server requires a description (10+ chars), a category from its list, a verified email (unless admin) and the "I have the right to share" confirmation; non-admin uploads are *pending* until approved, so they appear under **My uploads** first and in the public list after approval.
- **Keyboard**: `hooks/useKeyboardOverlap.js` pads a screen by exactly the part the keyboard covers (works with Android edge-to-edge); used by the AI chat and the upload form.
- **Profile tab** shows the signed-in user's photo (`components/TabAvatar.jsx`), initial when there is no photo, person icon when signed out.
- **Projects** was removed from the app (tab, routes, service). Backend and website are untouched.
- **Splash / icon**: `assets/logo-splash.png` is now a transparent, white + brand-cyan logo cropped to its content (`imageWidth` 180 keeps it inside Android 12's circular splash mask); `assets/logo-icon.png` is a transparent adaptive-icon foreground.
