---
name: angular-oidc-auth
description: 'Add OpenID Connect login to an Angular 22 app with angular-auth-oidc-client (MIT, OpenID-certified): Authorization Code Flow + PKCE for a public SPA client, IdP client registration, provideAuth from runtime config, authInterceptor and secureRoutes, checkAuth at startup and callback route, AuthSession facade with signals and role claims, authGuard/roleGuard, logout with token revocation, 401/403 handling, storage choices, BFF recommendation and the Capacitor native flow. USE FOR: add login/logout, protect routes, attach access tokens to API calls, map IdP roles to UI, refresh tokens, multiple IdPs, OIDC on Android/iOS, test auth guards and interceptors. DO NOT USE FOR: backend token validation or API authorization policies, confidential/server-side clients and BFF implementation, IdP administration beyond client registration, SAML or custom username/password forms.'
argument-hint: 'IdP authority URL, client id, API base URL(s) and role claim, e.g. "https://id.example.com/realms/app spa-client https://api.example.com/ roles"'
---

# Angular OIDC Authentication (Authorization Code + PKCE)

Implements authentication for a browser SPA (and its Capacitor build) as a **public OIDC client** using [`angular-auth-oidc-client`](https://github.com/damienbod/angular-auth-oidc-client) (MIT, v22.x, peer `@angular/* >=20`). Follow `angular-architecture.instructions.md` (Authentication and Authorization, Bootstrap, Routing) and `typescript-angular.instructions.md` (naming, security). Companion skills: `angular-scaffold-app`, `angular-capacitor-mobile`, `angular-write-tests`, `angular-e2e-playwright`.

References:

- [setup.md](./references/setup.md): complete `core/auth` code, config, routes, 401/403 handling, nav filtering.
- [capacitor-native.md](./references/capacitor-native.md): system-browser login, deep-link callback, secure storage on device.
- [testing.md](./references/testing.md): Vitest tests for `AuthSession`, guards, callback page and the error interceptor.

## Inputs

| Input | Example | Used for |
|---|---|---|
| Authority (issuer) | `https://id.example.com/realms/app` | `authority`; must match the `iss` claim exactly |
| Client id | `spa-client` | `clientId` (public value, no secret) |
| Scopes | `openid profile email api.read offline_access` | ID token, API audience, refresh token |
| Redirect URI | `https://app.example.com/auth/callback` | `redirectUrl`; registered exactly in the IdP |
| Post-logout URI | `https://app.example.com/` | `postLogoutRedirectUri` |
| Secured API base URLs | `https://api.example.com/` | `secureRoutes`; the only hosts that receive the token |
| Role claim | `roles` or `realm_access.roles` | `AuthSession.roles` |
| Platforms | web, Android, iOS | Native redirect URIs and storage |

Missing inputs: ask for authority, client id and API URL. Default the role claim to `roles`.

## Procedure

### 1. Register the client in the IdP

- Client type **public** (SPA), **no client secret**. Grant: Authorization Code only; implicit and password grants disabled.
- PKCE required with `S256`.
- Redirect and post-logout URIs listed **exactly** per environment (no wildcards). Add native URIs for mobile builds.
- Refresh tokens enabled with **rotation** (one-time use, reuse detection) and short idle/absolute lifetimes. Request `offline_access` only if the IdP needs it to issue refresh tokens (otherwise set `disableRefreshTokenOfflineAccessScopeWarning`).
- Allowed web origins (CORS) for the token, userinfo and revocation endpoints: the app origins, plus `https://localhost` and `capacitor://localhost` for Capacitor.
- Emit roles in the access token (for the API) and in the ID token or userinfo (for the UI) under a stable claim name. Keep access tokens short-lived (5–15 min).

### 2. Install and configure

1. `npm install angular-auth-oidc-client`. Skip the `ng add` schematic: it hardcodes config in `app.config.ts`.
2. Add the `auth` section to `AppConfig`, `config.template.json`, `public/config.json` and mobile flavors in the same change. Values are public; never put a secret in config.
3. Create `core/auth/auth.providers.ts` with `provideAppAuth(config.auth, config.apiBaseUrl)` calling `provideAuth({ loader })`.
   - **Static loader built by a factory.** `main.ts` loads `config.json` before bootstrap, so settings are known synchronously. Provide `StsConfigLoader` with `useFactory: () => new StsConfigStaticLoader(createOidcConfig(...))` so the factory can read `DOCUMENT.baseURI` for default redirect URIs (works under a non-root base href). Use `StsConfigHttpLoader` only when auth settings come from a separate endpoint outside `AppConfig`; here it would duplicate the fetch.
   - Required: `authority`, `clientId`, `redirectUrl`, `postLogoutRedirectUri`, `scope`, `responseType: 'code'`.
   - Renewal: `useRefreshToken: true`, `silentRenew: true`, `useRefreshTokenLock: true` (Web Locks across tabs), `renewTimeBeforeTokenExpiresInSeconds: 30`. No iframe renew (`silentRenewUrl`): third-party cookie blocking breaks it.
   - `secureRoutes: [apiBaseUrl, ...auth.secureRoutes]`, each normalized to end with `/`. Matching is a **string prefix** on the URL exactly as passed to `HttpClient`; end each entry with `/` so `https://api.example.com` does not also match `https://api.example.com.evil.test`.
   - Navigation: `triggerAuthorizationResultEvent: true` (the app navigates after the callback, not the library), `postLoginRoute: '/'`, `unauthorizedRoute: '/'`. `forbiddenRoute` exists but the library never navigates to it; `roleGuard` handles 403.
   - `logLevel: isDevMode() ? LogLevel.Debug : LogLevel.Warn`.
   - `ignoreNonceAfterRefresh: true` only if the IdP omits `nonce` in refreshed ID tokens and validation fails.
   - Never set `disablePkce`, `issValidationOff`, `allowUnsafeReuseRefreshToken` or `strictIssuerValidationOnWellKnownRetrievalOff`.
4. Register `authInterceptor()` in `withInterceptors([correlationIdInterceptor, authInterceptor(), apiErrorInterceptor])`. Unauthenticated requests go out unchanged and the API answers 401.

### 3. Check the session at startup

- `checkAuth()` must complete before guards run. It exchanges the `?code=&state=` callback, restores the stored session and schedules refresh.
- Run it from `provideAppInitializer(() => inject(AuthSession).initialize())` inside `provideAppAuth`. `initialize()` catches and logs errors so an IdP outage renders the retry UI instead of a blank page. `withAppInitializerAuthCheck()` is the library's built-in alternative (legacy `APP_INITIALIZER` + `checkAuthMultiple()`; an error rejects bootstrap); prefer the facade for error handling and logging.
- `/auth/callback` is a public route with `canActivate: [authCallbackGuard]`: authenticated → redirect to the stored return URL; failed → render `AuthCallbackPage` with a translated error and a retry button.

### 4. Expose a facade

- `AuthSession` (`@Service()`) is the only class that injects `OidcSecurityService`. Features, guards, shell and interceptors depend on it.
- Signals: `isAuthenticated`, `user` (`sub`, `name`, `email`), `roles` read from the configured claim (string or array; dotted paths such as `realm_access.roles`). Build them with `computed` over the library's `authenticated` and `userData` signals (`toSignal(isAuthenticated$)` is equivalent).
- Methods: `initialize(callbackUrl?)` (never rejects), `login(returnUrl)`, `logout()`, `hasRole(role)`, `hasAnyRole(roles)`, `consumeReturnUrl()`.
- Store the return URL before `authorize()` and accept only app-relative paths on return (prevents open redirects).
- Role constants live in `core/auth/roles.ts`; features never compare raw strings.

### 5. Guard routes

- Shell: `canActivate: [authGuard]`. Unauthenticated → `login(state.url)` and return `false`.
- Features: `canMatch: [roleGuard(ROLES.userAdmin)]`. Child `canMatch` runs during route recognition, **before** the parent's `canActivate`, so `roleGuard` also starts login when unauthenticated; missing role → `UrlTree` to `/forbidden`.
- `autoLoginPartialRoutesGuard` (canActivate/canActivateChild/canMatch) is acceptable for apps without roles: it stores the URL and redirects to the IdP. Don't mix it with `authGuard`. `AutoLoginAllRoutesGuard` is deprecated.
- Hide navigation items with `hasAnyRole` using the same constants as the routes. Hiding is UX only; **the API enforces authorization**.

### 6. Logout

- `logoffAndRevokeTokens()` revokes the refresh and access tokens, then redirects to the IdP `end_session_endpoint`. If revocation fails it errors **without** logging off: fall back to `logoff()`.
- `logoff()` leaves local state intact when the IdP has no end-session endpoint; finish with `logoffLocal()`.

### 7. Handle 401 and 403

- `apiErrorInterceptor`: 401 → `AuthSession.login(router.url)` (session expired or revoked); 403 → `/forbidden` for reads, toast for commands. Never retry a 401 in a loop.
- `SilentRenewFailed` / `TokenExpired` events (`PublicEventsService.registerForEvents()`) may log or show a "session expired" toast; don't add a second refresh mechanism.

### 8. Storage and threat model

- Default token storage is `sessionStorage` (per tab, cleared on close). Use `DefaultLocalStorageService` only for an explicit "stay signed in across tabs" requirement. Any JS-readable storage is exposed to **XSS**: keep `autoCsp` and a strict CSP, never bind `[innerHTML]` with user data or call `bypassSecurityTrust*`, and audit dependencies.
- Custom storage implements the **synchronous** `AbstractSecurityStorage` (`read`, `write`, `remove`, `clear`), provided with `{ provide: AbstractSecurityStorage, useClass: … }`.
- **High-security web apps** (sensitive data, admin consoles, regulated domains): prefer the **Backend-for-Frontend (BFF)** pattern recommended by the IETF draft *OAuth 2.0 for Browser-Based Applications*. A confidential server-side client holds the tokens and the browser only gets an `HttpOnly; Secure; SameSite` session cookie. This library is then not used; the SPA calls the BFF with cookies and CSRF protection.
- Follow RFC 9700 (OAuth 2.0 Security BCP): Authorization Code + PKCE, no implicit flow, exact redirect URI matching, refresh tokens rotated or sender-constrained (DPoP where supported), `state` and `iss` validated (library defaults), tokens sent only to their audience.

### 9. Multiple IdPs or clients

- Pass an array of configs, each with an explicit `configId`. Pass that `configId` to `authorize`, `logoff` and `getAccessToken`, and call `checkAuthMultiple()` at startup. With overlapping `secureRoutes` the first matching config wins, so keep prefixes disjoint.

### 10. Capacitor (Android/iOS)

- Login in the **system browser** (`@capacitor/browser`), never an embedded WebView. Redirect via App Link / Universal Link (preferred) or a reverse-DNS custom scheme.
- `AuthSession.login()` delegates to the `AUTH_PLATFORM.openUrl` hook, which `provideNativeAuth()` (registered after `provideAppAuth`) points at `authorize(undefined, { urlHandler })` + the system browser. `AuthRedirectListener` handles `appUrlOpen` / launch URL, closes the browser and calls `initialize(url)` (`checkAuth(url)`).
- Refresh tokens only (no iframe). Tokens in Keychain/Keystore through a hydrated in-memory `AbstractSecurityStorage` (`HydratedSecurityStorage`). Details: [capacitor-native.md](./references/capacitor-native.md).

### 11. Tests

- Unit-test `AuthSession` claim mapping, `authGuard`, `roleGuard`, `AuthCallbackPage` and the 401/403 interceptor path with a mocked `OidcSecurityService` or a fake `AuthSession`: [testing.md](./references/testing.md).
- E2E: Playwright `storageState` captures cookies and `localStorage`, not `sessionStorage`. Log in through the IdP once per worker with a dedicated test user, or use an E2E build configured with `DefaultLocalStorageService` and reuse `storageState` (see `angular-e2e-playwright`).

## Verify

- [ ] IdP client is public, PKCE S256, exact redirect/post-logout URIs, refresh-token rotation, CORS origins set; no secret in the repo or `config.json`.
- [ ] `responseType: 'code'`; no implicit flow, no iframe renew, no disabled validations.
- [ ] Opening a deep link while signed out goes to the IdP and returns to the same URL after login.
- [ ] Access token refreshes before expiry without a reload; two tabs don't race (refresh lock).
- [ ] Logout revokes tokens, ends the IdP session and clears local state; Back does not show protected data.
- [ ] Expired or revoked session: the next API 401 starts login once (no loop).
- [ ] Users without a role don't see the nav item and get `/forbidden` on direct navigation; the API also returns 403.
- [ ] DevTools Network: `Authorization` only on `secureRoutes` hosts, never on third-party or asset requests.
- [ ] Callback errors (denied consent, invalid state) show a translated message with retry.
- [ ] Only `core/auth` imports `angular-auth-oidc-client`.
- [ ] Mobile: login opens the system browser, the callback returns to the app, the session survives a restart.
- [ ] Unit tests for facade, guards, callback page and interceptor pass (`ng test`).
