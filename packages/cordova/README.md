# Review Writer — Cordova wrapper (Android + iOS)

This folder wraps the hosted Review Writer web app in a native shell using
[Apache Cordova](https://cordova.apache.org/). It is intentionally **outside the
npm workspaces** so the web/server installs never pull in the Cordova toolchain.

How it works:

1. The app boots from a tiny local shell (`www/index.html`, `www/config.js`).
2. The shell redirects the WebView to your hosted Review Writer server (e.g.
   `https://review.example.com/`), which serves the same responsive UI as the browser.
3. All API calls (`/api/scrape`, `/api/reviews/start`, `/api/reviews/stream/:jobId`,
   `/api/history`) are same-origin requests to that server. **No API keys, DB
   credentials, or Gemini/Bright Data secrets are bundled into the app.**

Because the UI is remote, you can update the web app by deploying a new build to
the server — no app-store release needed unless the shell or config changes.

## Prerequisites

- Node.js 22+
- For Android: [Android Studio](https://developer.android.com/studio) / Android SDK
  (platform tools, build-tools, a JDK 17+). `ANDROID_HOME` / `JAVA_HOME` set.
- For iOS (macOS only): Xcode + CocoaPods (`sudo gem install cocoapods`).
- The Review Writer server reachable from the device/emulator over HTTPS
  (or over HTTP for local development — see below).

## 1. Install the Cordova toolchain

```bash
cd packages/cordova
npm install
```

## 2. Point the app at your server

```bash
npm run configure -- https://review.example.com
```

This rewrites two generated files from `config.template.xml`:

| File | Purpose |
| --- | --- |
| `config.xml` | Widget id `com.reviewwritter.app`, `<content src="index.html">`, `<access>` + `<allow-navigation>` for your server origin, and the cleartext flags. |
| `www/config.js` | `window.__REVIEW_WRITTER_SERVER__ = "<server-url>";` read by the local shell. |

The script accepts only the server **root** URL (`http://` or `https://`, no path,
query, or credentials). `http://` URLs enable cleartext traffic for development
builds (`android:usesCleartextTraffic="true"` and iOS `NSAllowsArbitraryLoads`);
`https://` URLs disable both — use HTTPS for real devices and release builds.

Common development values:

| Target | Server URL to configure |
| --- | --- |
| Android emulator → server on your computer | `http://10.0.2.2:8787` |
| iOS simulator → server on your Mac | `http://localhost:8787` |
| Physical phone on the same Wi-Fi | `http://<your-computer-LAN-IP>:8787` (dev) or your HTTPS domain |

The committed `config.xml` / `www/config.js` default to `http://10.0.2.2:8787`
(Android emulator against a local dev server) so a fresh checkout builds and runs
on an emulator without extra setup. Re-run `configure` before shipping.

> Start the server with `npm run dev:server` (or `npm run build && npm start`)
> from the repository root, and make sure it is bound to `0.0.0.0` (the default
> `HOST`) so a device or emulator can reach it.

## 3. Add a platform and run

```bash
# Android
npx cordova platform add android
npx cordova run android          # device or running emulator
npx cordova build android        # debug APK in platforms/android/app/build/outputs/apk/debug/

# iOS (macOS only)
npx cordova platform add ios
npx cordova run ios
```

`platforms/` and `plugins/` are git-ignored; regenerate them with `platform add`.

Release notes:

- **Android:** create a signing key and build with
  `npx cordova build android --release -- --keystore=... --alias=... --storePassword=... --password=...`,
  or open `platforms/android` in Android Studio. Serve the app over HTTPS.
- **iOS:** open `platforms/ios/Review Writer.xcworkspace` in Xcode to set your
  team, bundle id, and icons, then archive. App Transport Security is enforced for
  HTTPS servers; cleartext is only allowed when configured with an `http://` URL.

## What the app needs from the server

- The server must serve the built SPA at `/` (`npm run build -w @review-writter/web`
  then `npm start -w @review-writter/server`), because the Cordova shell navigates
  to the server root. The Vite dev server on port 5173 is also fine for testing if
  you expose it and configure the app with that origin (`http://10.0.2.2:5173`),
  but production uses the Express-served bundle on port 8787.
- SSE streaming (`/api/reviews/stream/:jobId`) works in the Android and iOS
  WebViews; the UI also shows a friendly error if the stream drops.
- If you host the UI on a **different** origin than the API, build the web app
  with `VITE_API_BASE=https://api.example.com` (the API sends permissive CORS
  headers). The default setup — SPA and API on one server — needs no extra config.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Splash shows "No server configured yet" | Run `npm run configure -- <server-url>`, then rebuild (`npx cordova build android`). |
| Android emulator cannot reach the server | Use `http://10.0.2.2:8787`, not `localhost`, and make sure the server is running and bound to `0.0.0.0`. |
| Blank page / stuck on "Opening your review studio…" | The server isn't serving the SPA at `/` yet — run `npm run build -w @review-writter/web` and restart the server. Also check `allow-navigation` includes your origin (re-run `configure`). |
| Cleartext HTTP blocked on device | Use an `https://` server URL, or re-run `configure` with the `http://` URL and rebuild. |
| Icons/splash not customised | Add your assets under `res/` and reference them with `<platform name="android"><icon .../></platform>` in `config.template.xml` (optional; the app uses the default Cordova icon until then). |

## Files

- `config.template.xml` — source of truth for widget metadata, navigation allow-list, and platform tweaks.
- `config.xml` — generated from the template and current server URL.
- `scripts/configure.mjs` — the `npm run configure` implementation.
- `www/index.html` — branded splash/loader shell that hands off to the hosted app.
- `www/config.js` — generated server URL (public information only).
