# OIDC in Capacitor Apps (Android/iOS)

Native flow for the same Angular app packaged with Capacitor 9. Builds on [setup.md](./setup.md) and the `angular-capacitor-mobile` skill (ports `ExternalBrowser`, `SecureStorage` in `core/platform`). Follow RFC 8252 (OAuth 2.0 for Native Apps): the app is a **public client**, login runs in the **system browser**, and Authorization Code + PKCE is mandatory.

## Rules

- Never load the IdP login page inside the app WebView or an embedded frame: the app could read credentials, and many IdPs block it. Use `@capacitor/browser` (SFSafariViewController on iOS, Custom Tabs on Android).
- Refresh tokens only: no iframe silent renew and no `checkAuthIncludingServer` (both need IdP cookies in the WebView).
- Tokens live in Keychain (iOS) / Keystore-encrypted storage (Android), never in `localStorage`, `Preferences` or IndexedDB on device.
- Only `core/platform` imports `@capacitor/*`; only `core/auth` imports `angular-auth-oidc-client`.
- Plugins reach services through injection tokens or ports so tests can replace them with `TestBed` providers (the Angular CLI unit-test builder rejects `vi.mock`).

## 1. Redirect URIs and IdP registration

| Option | Redirect example | Notes |
|---|---|---|
| App Link / Universal Link (preferred) | `https://app.example.com/auth/callback` | Domain-verified (`assetlinks.json`, `apple-app-site-association`), so no other app can claim it. Setup in `angular-capacitor-mobile`. |
| Private-use URI scheme | `com.example.app:/auth/callback` | Reverse-DNS of a domain you own (RFC 8252 §7.1). Any app can register the same scheme, so PKCE is what protects the code. |

- Register the native redirect and post-logout URIs **exactly** on the same public client or on a dedicated native client (cleaner audit and lifetimes).
- Allowed origins (CORS) for token, userinfo and revocation endpoints: `https://localhost` (Android, default `androidScheme: 'https'`) and `capacitor://localhost` (iOS).
- Verify on real devices that the IdP's final redirect opens the app. A server-side redirect to a Universal Link may not leave the in-app browser on some iOS versions; if so, fall back to the custom scheme.
- Each mobile flavor's `config/<flavor>/config.json` sets the overrides:

```json
"auth": {
  "authority": "https://id.example.com/realms/app",
  "clientId": "mobile-client",
  "scope": "openid profile email api.read offline_access",
  "roleClaim": "roles",
  "redirectUrl": "com.example.app:/auth/callback",
  "postLogoutRedirectUri": "com.example.app:/auth/logout"
}
```

Declare the custom scheme in `AndroidManifest.xml` (intent filter with `android:scheme="com.example.app"`) and in the iOS `Info.plist` (`CFBundleURLTypes`).

## 2. Plugin token

```ts
// core/platform/capacitor-plugins.ts
import { InjectionToken } from '@angular/core';
import { App, type AppPlugin } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export const APP_PLUGIN = new InjectionToken<AppPlugin>('APP_PLUGIN', { factory: () => App });

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}
```

## 3. Secure, synchronous token storage

`AbstractSecurityStorage` is synchronous (`read`, `write`, `remove`, `clear`) but Keychain/Keystore plugins are asynchronous. Keep an in-memory cache, **hydrate it before `checkAuth()`**, and write through asynchronously in order.

The library stores one JSON entry per `configId` (see `BrowserStorageService` in the library source), so hydration only needs `AUTH_CONFIG_ID`.

```ts
// core/auth/hydrated-security-storage.ts
import { Service, inject } from '@angular/core';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';

import { AppLogger } from '../logging/app-logger';
import { SecureStorage } from '../platform/secure-storage';

const KEY_PREFIX = 'oidc.';

@Service({ autoProvided: false })
export class HydratedSecurityStorage extends AbstractSecurityStorage {
  readonly #secure = inject(SecureStorage);
  readonly #logger = inject(AppLogger);
  readonly #cache = new Map<string, string>();
  #hydration: Promise<void> | undefined;
  #writes: Promise<void> = Promise.resolve();

  /** Loads the given keys once; later calls return the same promise. */
  hydrate(keys: readonly string[]): Promise<void> {
    this.#hydration ??= Promise.all(keys.map((key) => this.#load(key))).then(() => undefined);
    return this.#hydration;
  }

  /** Resolves when every queued write has reached secure storage. */
  flush(): Promise<void> {
    return this.#writes;
  }

  read(key: string): string | null {
    return this.#cache.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.#cache.set(key, value);
    this.#persist(() => this.#secure.set(KEY_PREFIX + key, value));
  }

  remove(key: string): void {
    this.#cache.delete(key);
    this.#persist(() => this.#secure.remove(KEY_PREFIX + key));
  }

  clear(): void {
    const keys = [...this.#cache.keys()];
    this.#cache.clear();
    keys.forEach((key) => this.#persist(() => this.#secure.remove(KEY_PREFIX + key)));
  }

  async #load(key: string): Promise<void> {
    const value = await this.#secure.get(KEY_PREFIX + key);
    if (value !== null) {
      this.#cache.set(key, value);
    }
  }

  #persist(operation: () => Promise<void>): void {
    this.#writes = this.#writes.then(operation).catch((error: unknown) => this.#logger.error('Secure storage write failed', error));
  }
}
```

- `NativeSecureStorage` (from `angular-capacitor-mobile`) wraps `@aparajita/capacitor-secure-storage` (MIT, v9 for Capacitor 9; iOS 16+, Android API 26+, Swift Package Manager). Its web fallback is unencrypted `localStorage`, so the web build keeps the library default (`sessionStorage`).
- A failed hydration (for example Keychain unavailable) leaves the cache empty: the user signs in again. Writes are queued, so a crash can lose at most the last refresh-token rotation.
- `flush()` before leaving the app for the browser guarantees the PKCE verifier and `state` are persisted if Android kills the app in the background.

## 4. Platform wiring for `AuthSession`

```ts
// core/auth/native-auth.providers.ts
import { inject, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import { AbstractSecurityStorage } from 'angular-auth-oidc-client';

import { AuthRedirectListener } from '../platform/auth-redirect-listener';
import { ExternalBrowser } from '../platform/external-browser';
import { AUTH_PLATFORM, type AuthPlatform } from './auth-platform';
import { AUTH_CONFIG_ID } from './auth.providers';
import { HydratedSecurityStorage } from './hydrated-security-storage';

export function provideNativeAuth(): EnvironmentProviders {
  return makeEnvironmentProviders([
    HydratedSecurityStorage,
    { provide: AbstractSecurityStorage, useExisting: HydratedSecurityStorage },
    {
      provide: AUTH_PLATFORM,
      useFactory: (): AuthPlatform => {
        const storage = inject(HydratedSecurityStorage);
        const browser = inject(ExternalBrowser);
        return {
          openUrl: (url) => void storage.flush().then(() => browser.open(url)),
          restoreSession: () => storage.hydrate([AUTH_CONFIG_ID]),
        };
      },
    },
    provideAppInitializer(() => inject(AuthRedirectListener).start()),
  ]);
}
```

```ts
// app.config.ts (excerpt): order matters, the later AbstractSecurityStorage provider wins
provideAppAuth(config.auth, config.apiBaseUrl),
isNativePlatform() ? provideNativeAuth() : [],
```

`provideAuth()` registers `DefaultSessionStorageService` for `AbstractSecurityStorage`; `provideNativeAuth()` must come after it.

`AuthSession` needs no changes: `login()` and `logout()` pass `AUTH_PLATFORM.openUrl` as `urlHandler`, so `authorize()` and `logoffAndRevokeTokens()` build the IdP URLs (with PKCE and `state`) and hand them to the system browser instead of navigating the WebView.

## 5. Handling the redirect

```ts
// core/platform/auth-redirect-listener.ts
import { DestroyRef, Service, inject } from '@angular/core';
import { Router } from '@angular/router';

import { AuthSession } from '../auth/auth-session';
import { APP_CONFIG } from '../config/app-config';
import { APP_PLUGIN } from './capacitor-plugins';
import { ExternalBrowser } from './external-browser';

@Service()
export class AuthRedirectListener {
  readonly #app = inject(APP_PLUGIN);
  readonly #browser = inject(ExternalBrowser);
  readonly #session = inject(AuthSession);
  readonly #router = inject(Router);
  readonly #destroyRef = inject(DestroyRef);
  readonly #auth = inject(APP_CONFIG).auth;
  readonly #handled = new Set<string>();

  async start(): Promise<void> {
    const handle = await this.#app.addListener('appUrlOpen', ({ url }) => void this.handle(url));
    this.#destroyRef.onDestroy(() => void handle.remove());
    // Cold start: Android may have killed the app while the browser was open.
    const launch = await this.#app.getLaunchUrl();
    if (launch?.url) {
      void this.handle(launch.url);
    }
  }

  async handle(url: string): Promise<void> {
    if (this.#handled.has(url)) {
      return; // Some platforms deliver the same URL via getLaunchUrl() and appUrlOpen.
    }
    if (matches(url, this.#auth.redirectUrl)) {
      this.#handled.add(url);
      await this.#browser.close();
      const signedIn = await this.#session.initialize(url);
      await this.#router.navigateByUrl(signedIn ? this.#session.consumeReturnUrl() : '/auth/callback');
      return;
    }
    if (matches(url, this.#auth.postLogoutRedirectUri)) {
      this.#handled.add(url);
      await this.#browser.close();
      await this.#router.navigateByUrl('/');
    }
  }
}

function matches(url: string, expected: string | undefined): boolean {
  return expected !== undefined && expected.length > 0 && url.startsWith(expected);
}
```

- `initialize(url)` calls `checkAuth(url)`, which reads `code` and `state` from the passed URL instead of `window.location` (the parameter exists for Cordova/Ionic/Electron-style flows). `AuthSession` serializes it after the startup check.
- A failed callback lands on `/auth/callback`, whose guard lets the error page render with the retry button.
- `DeepLinkRouter` (from `angular-capacitor-mobile`) ignores `/auth/callback` and non-`https` URLs, so the two listeners don't compete.
- `Browser.close()` dismisses SFSafariViewController on iOS. On Android, Custom Tabs can't always be closed programmatically and may remain in the back stack; verify the behavior on target devices.

## 6. Logout options

- **Full logout (default):** `logoffAndRevokeTokens` revokes the tokens, then opens the end-session URL in the system browser via `urlHandler`; the IdP redirects to `postLogoutRedirectUri` and the listener closes the browser. Local state is reset when the handler is called.
- **Local logout:** revoke tokens and call `logoffLocal()` without opening the browser (no browser flash). The IdP session cookie in the system browser survives, so the next login may be silent; pass `customParams: { prompt: 'login' }` to `authorize()` if the user must re-enter credentials.

## 7. Token renewal on mobile

- `useRefreshToken: true` with refresh-token rotation; the library's timer runs only while the WebView is active. After a resume, the next timer tick (every `tokenRefreshInSeconds`, default 4 s) refreshes an expired token; call `forceRefreshSession()` from an `AppLifecycle` resume handler only if the first request after resume must never carry a stale token.
- Expired refresh token (long background period) → the next API 401 starts login through `apiErrorInterceptor`.

## 8. Testing

- Unit tests (Vitest, see [testing.md](./testing.md)):
  - `HydratedSecurityStorage` with a fake `SecureStorage` (in-memory `Map`): hydrate then `read`; `write` persists in order; `flush` waits; a failed write is logged.
  - `AuthRedirectListener` with `{ provide: APP_PLUGIN, useValue: appPlugin }` where `appPlugin` is a `Mocked<Pick<AppPlugin, 'addListener' | 'getLaunchUrl'>>`, plus fake `ExternalBrowser` and `AuthSession`: callback URL → `close`, `initialize(url)`, navigate to the return URL; failure → `/auth/callback`; duplicate URL handled once; unrelated URLs ignored.
- Device checklist (each platform, each flavor):
  - [ ] Login opens the system browser, returns to the app and lands on the original route.
  - [ ] Killing the app while the browser is open and completing login still signs in (cold start).
  - [ ] Session survives an app restart; tokens are absent from WebView storage (inspect with Chrome DevTools / Safari Web Inspector).
  - [ ] Token refresh works after 30+ minutes in background.
  - [ ] Logout returns to the app and the next login asks for credentials (full logout).
  - [ ] Cancelling the browser leaves the app usable and login can be started again.
