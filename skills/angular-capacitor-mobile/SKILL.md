---
name: angular-capacitor-mobile
description: 'Package an Angular 22 web app as Android and iOS apps with Capacitor 9: setup, build/sync, live reload, flavors, core/platform adapters, core plugins, safe areas, back button, deep links, CORS, OIDC on mobile, secure storage, permissions, icons, versioning, release, CI and testing. USE FOR: add Capacitor to an Angular app, build Android/iOS app, live reload on device, deep links, wrap a native plugin in an adapter, release AAB/IPA, upgrade Capacitor. DO NOT USE FOR: OIDC configuration details (use angular-oidc-auth), browser E2E suites (use angular-e2e-playwright), PWA/service workers, Ionic UI, React Native or NativeScript.'
argument-hint: 'App id (reverse-DNS), app name, platforms (android | ios | both), flavors (dev | staging | prod) and deep-link domain'
---

# Angular + Capacitor Mobile

Follow the `typescript-angular` and `angular-architecture` instructions. The same CSR Angular app ships to web, Android and iOS; native APIs are reached only through `core/platform` adapters.

## When to Use

- Turning an existing Angular 22 app into Android and/or iOS apps, or adding a native capability (deep links, secure storage, network, share, haptics).
- Configuring live reload, flavors, signing, release builds or CI for the native shells.
- Upgrading Capacitor to a new major (`npx cap migrate`).

## Prerequisites

| Tool | Version (Capacitor 9) | Notes |
|---|---|---|
| Node.js | 24+ (LTS) | npm 12 blocks install scripts: run `npx cap doctor`, then `npm install-scripts approve <pkg>` + `npm rebuild` |
| Android Studio | 2026.1.4+ | Use its bundled JDK (JBR, JDK 21); SDK API 37, `minSdk` 26 — see [android.md](./references/android.md) |
| Xcode (macOS only) | 27+ | iOS 16+ deployment target, SPM by default — see [ios.md](./references/ios.md) |
| Angular | 22.x, CSR (`--ssr=false`) | Assets are bundled in the app; don't register `@angular/service-worker` in native builds |

## Inputs

| Input | Example | Used for |
|---|---|---|
| App id (reverse-DNS, immutable after first store release) | `com.example.fieldapp` | `appId`, Android `applicationId`, iOS bundle id |
| App name | `Field App` | `appName`, launcher label |
| Platforms | `android`, `ios` | `npx cap add` |
| Flavors | `dev`, `staging`, `prod` | Bundled `config.json` per build |
| Deep-link domain | `app.example.com` | App Links, Universal Links, OIDC redirect |

## Procedure

### 1. Install and initialize

```powershell
npm i @capacitor/core @capacitor/app @capacitor/browser @capacitor/preferences @capacitor/network @capacitor/keyboard @capacitor/splash-screen
npm i -D @capacitor/cli @capacitor/assets
npx cap init "Field App" com.example.fieldapp --web-dir dist/field-app/browser
npm i @capacitor/android @capacitor/ios
npx cap add android
npx cap add ios
```

Commit `capacitor.config.ts`, `android/` and `ios/`: native projects are source code, not build output.

```ts
// capacitor.config.ts
import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';

const config: CapacitorConfig = {
  appId: 'com.example.fieldapp',
  appName: 'Field App',
  webDir: 'dist/field-app/browser',
  loggingBehavior: 'debug',
  server: { androidScheme: 'https' }, // default; origin https://localhost (Android), capacitor://localhost (iOS)
  android: { allowMixedContent: false },
  ios: { contentInset: 'never' },
  plugins: {
    SystemBars: { insetsHandling: 'native' },
    SplashScreen: { launchAutoHide: false },
    Keyboard: { resize: KeyboardResize.Native, resizeOnFullScreen: true },
    CapacitorHttp: { enabled: false },
  },
};

export default config;
```

Never commit a `server.url`; it is for live reload only.

### 2. Build, sync, run

| Step | Command |
|---|---|
| Build web assets for a flavor | `ng build --configuration mobile-staging` |
| Copy assets + update native deps | `npx cap sync` (after every web build or plugin change) |
| Run on device/emulator | `npx cap run android` / `npx cap run ios` |
| Live reload | `ng serve --host 0.0.0.0` then `npx cap run android --url http://<LAN-IP>:4200` |
| Open IDE | `npx cap open android` / `npx cap open ios` |

Capacitor 9 replaced `-l/--live-reload`, `--host`, `--port` and `--https` with a single `--url`. On Android 17 the CLI grants `ACCESS_LOCAL_NETWORK` for `--url` sessions automatically.

### 3. Flavors per environment

Mobile builds can't run `envsubst`, so each flavor bundles its own `config.json`. Asset globs copy but don't rename, so keep one folder per flavor (`config/<flavor>/config.json`) and add an `angular.json` configuration per flavor:

```json
"mobile-staging": {
  "assets": [
    { "glob": "**/*", "input": "public", "ignore": ["config.json", "config.template.json"] },
    { "glob": "config.json", "input": "config/staging", "output": "/" }
  ]
}
```

Keep `AppConfig`, `config.template.json`, `public/config.json` and every `config/<flavor>/config.json` in sync. Use separate app ids per flavor (Android `applicationIdSuffix`, iOS build configurations) only when side-by-side installs are required.

### 4. Platform adapters (mandatory rule)

- Features, pages, stores and `shared/` never import `@capacitor/*` or call `Capacitor.*`. Only `core/platform` does.
- Each capability is a port (abstract class used as DI token) with a web and a native implementation; `providePlatformAdapters()` picks one with `Capacitor.isNativePlatform()` in `app.config.ts`.
- Adapters expose signals and Promises in domain terms (`online()`, `open(url)`), never plugin types.

Full code and tests: [plugins-and-adapters.md](./references/plugins-and-adapters.md).

| Plugin | Adapter / use |
|---|---|
| `@capacitor/app` | `AppLifecycle`, `BackButtonHandler`, `DeepLinkRouter` |
| `@capacitor/browser` | `ExternalBrowser` (OIDC login, external links) |
| `@capacitor/preferences` | Non-sensitive settings (language, theme) |
| `@capacitor/network` | `NetworkStatus.online` signal |
| `@capacitor/keyboard` | Resize mode, accessory bar |
| `@capacitor/splash-screen` | Hide after the first route renders |
| System Bars (in `@capacitor/core`) | Bar style/visibility; `@capacitor/status-bar` is legacy |
| `@capacitor/haptics`, `@capacitor/share` | `Haptics`, `ShareSheet` adapters |

### 5. Native integration rules

- **Edge-to-edge:** add `viewport-fit=cover` to the viewport meta and pad shell regions with `env(safe-area-inset-*)`. The Android System Bars default `insetsHandling: 'native'` no longer injects `--safe-area-inset-*` variables.
- **Back button (Android):** one `BackButtonHandler` closes the top dialog, then `Location.back()`, then `App.exitApp()` at the root.
- **Deep links:** routes are the link contract. Host `/.well-known/assetlinks.json` (Android App Links, `autoVerify`) and `/.well-known/apple-app-site-association` (iOS Associated Domains). `DeepLinkRouter` validates the host and calls `router.navigateByUrl()`; zoneless code needs no `NgZone.run`.
- **HTTP and CORS:** prefer backend CORS allowing `https://localhost` and `capacitor://localhost`. Enabling `CapacitorHttp` patches `fetch`/XHR to native HTTP (no CORS, but interceptors see a different transport, no upload progress events, and cookies follow native rules). Keep it off unless a backend can't add CORS.
- **OIDC:** follow `angular-oidc-auth`: Authorization Code + PKCE in the system browser via `ExternalBrowser`, redirect through an App Link (preferred) or a custom scheme, `appUrlOpen` → `checkAuth(url)` through the `AuthSession` facade, then `Browser.close()`. Never use an embedded WebView for login.
- **Secure storage:** never store tokens or secrets in `Preferences`, `localStorage` or IndexedDB on device. Use the `SecureStorage` port backed by Keychain/Keystore (for example `@aparajita/capacitor-secure-storage`, MIT; verify license and Capacitor 9 support before adding).
- **Permissions:** request just in time through the adapter (`checkPermissions()` → `requestPermissions()`), with a translated rationale; declare Android manifest permissions and iOS `NS*UsageDescription` strings; handle denial gracefully.
- **Icons and splash:** source images in `assets/` (`icon-only.png`, `icon-foreground.png`, `icon-background.png`, `splash.png`, `splash-dark.png`), then `npx capacitor-assets generate`.
- **Versioning:** one marketing version (`package.json`) → Android `versionName` / iOS `MARKETING_VERSION`; a monotonically increasing CI build number → `versionCode` / `CFBundleVersion`.

### 6. Release and CI

- Android: signed AAB (`./gradlew bundleRelease`), R8 on by default in Capacitor 9, Play App Signing. iOS: `xcodebuild archive` + export IPA, TestFlight. Details in [android.md](./references/android.md) and [ios.md](./references/ios.md).
- CI order: `npm ci` → unit tests → `ng build --configuration mobile-<flavor>` → `npx cap sync <platform>` → Gradle / `xcodebuild`. Android on Linux, iOS on macOS runners. Keystores, passwords and certificates come from the CI secret store, never the repo.

### 7. Testing

- Unit tests (Vitest): features get fake adapters through `providers`; adapters are tested against mocked plugins. See [plugins-and-adapters.md](./references/plugins-and-adapters.md#testing).
- Browser E2E (`angular-e2e-playwright`): run mobile projects with `devices['Pixel 7']` / `devices['iPhone 15']` to cover layout and touch; this does not exercise native plugins.
- Real devices: smoke-test each release on the minimum and latest OS (launch, login, deep link cold and warm, back button, offline, rotation, safe areas, release build with R8).

### 8. Upgrade

`npm i -D @capacitor/cli@latest` → `npx cap migrate` → update every `@capacitor/*` plugin to the same major → `npx cap sync` → re-check the official upgrade guide's manual steps and its iOS verification list.

## Verify

- [ ] No `@capacitor/*` import or `Capacitor.*` call outside `core/platform` (lint rule in place).
- [ ] `ng build --configuration mobile-<flavor>` + `npx cap sync` succeeds; the app launches on Android and iOS.
- [ ] No `server.url` or cleartext setting in the committed release config.
- [ ] Safe areas correct in portrait and landscape; back button never leaves a dialog open or exits mid-flow.
- [ ] App Links / Universal Links open the right route cold and warm; association files validate.
- [ ] Login works in the system browser; no tokens in `Preferences`/`localStorage` on device.
- [ ] Release builds are signed from CI secrets; versionCode / CFBundleVersion increased.
- [ ] Unit tests pass with fake adapters; a real-device smoke test passed.
