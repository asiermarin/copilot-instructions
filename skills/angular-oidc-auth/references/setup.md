# `core/auth` Setup

Complete code for a web SPA. Names and paths follow `angular-architecture.instructions.md` and the `angular-scaffold-app` skeleton (`AppConfig`, `APP_CONFIG`, `AppLogger`, `ToastNotifier`, `AppError`). Native additions are in [capacitor-native.md](./capacitor-native.md); tests in [testing.md](./testing.md).

```text
src/app/core/auth/
├── roles.ts                     role constants
├── auth-claims.ts               pure claim helpers (user, roles)
├── auth-platform.ts             AUTH_PLATFORM token (web default, native override)
├── auth.providers.ts            provideAppAuth()
├── auth-session.ts              AuthSession facade
├── auth-guard.ts                authGuard
├── role-guard.ts                roleGuard(...roles)
├── auth-callback-guard.ts       authCallbackGuard
└── auth-callback-page/
    └── auth-callback-page.ts    callback error page
```

Only files in `core/auth` import `angular-auth-oidc-client`, except `app.config.ts`, which registers `authInterceptor()`.

## Configuration

```ts
// core/config/app-config.ts (excerpt)
export interface AuthSettings {
  readonly authority: string;
  readonly clientId: string;
  /** Space-separated: openid profile email <api scope> [offline_access]. */
  readonly scope: string;
  /** Claim holding roles: a top-level name ("roles") or a dotted path ("realm_access.roles"). */
  readonly roleClaim: string;
  /** Extra API base URLs that receive the access token. `apiBaseUrl` is always included. */
  readonly secureRoutes?: readonly string[];
  /** Native overrides (App Link or custom scheme). The web derives both from the document base URI. */
  readonly redirectUrl?: string;
  readonly postLogoutRedirectUri?: string;
}
```

```json
// public/config.json (local) — config.template.json uses ${OIDC_AUTHORITY}, ${OIDC_CLIENT_ID}, ...
{
  "apiBaseUrl": "https://api.example.com/",
  "auth": {
    "authority": "https://id.example.com/realms/app",
    "clientId": "spa-client",
    "scope": "openid profile email api.read offline_access",
    "roleClaim": "roles"
  }
}
```

Every value is public. Keep the type, template, local file, deployment variables and mobile flavors in sync.

## `roles.ts`

```ts
export const ROLES = {
  userAdmin: 'user-admin',
  reportViewer: 'report-viewer',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
```

Values are the exact strings the IdP emits. Routes, navigation items and templates use `ROLES.*`, never literals.

## `auth-claims.ts`

```ts
export interface AuthUser {
  readonly id: string;
  readonly name: string;
  readonly email?: string;
}

export function toAuthUser(claims: unknown): AuthUser | null {
  if (!isRecord(claims) || typeof claims['sub'] !== 'string') {
    return null;
  }
  const name = asString(claims['name']) ?? asString(claims['preferred_username']) ?? claims['sub'];
  return { id: claims['sub'], name, email: asString(claims['email']) };
}

/** Reads roles from a top-level claim (also URI-style names) or a dotted path. */
export function readRoles(claims: unknown, claimPath: string): readonly string[] {
  const value = readClaim(claims, claimPath);
  if (typeof value === 'string') {
    return [value];
  }
  return Array.isArray(value) ? value.filter((role): role is string => typeof role === 'string') : [];
}

function readClaim(claims: unknown, claimPath: string): unknown {
  if (isRecord(claims) && claimPath in claims) {
    return claims[claimPath];
  }
  return claimPath.split('.').reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), claims);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
```

`userData` is the userinfo response when `autoUserInfo` is `true` (default), otherwise the ID token payload. Make sure the role claim is present in whichever source is used.

## `auth-platform.ts`

```ts
import { InjectionToken } from '@angular/core';

export interface AuthPlatform {
  /** Opens IdP URLs outside the app (native system browser). Undefined: same-window redirect. */
  readonly openUrl?: (url: string) => void;
  /** Runs before checkAuth (native: hydrate token storage). */
  readonly restoreSession?: () => Promise<void>;
}

export const AUTH_PLATFORM = new InjectionToken<AuthPlatform>('AUTH_PLATFORM', { factory: () => ({}) });
```

The web uses the default. Capacitor builds override the token from `core/platform`, so `core/auth` never imports `@capacitor/*`.

## `auth.providers.ts`

```ts
import { DOCUMENT, inject, isDevMode, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import { LogLevel, StsConfigLoader, StsConfigStaticLoader, provideAuth, type OpenIdConfiguration } from 'angular-auth-oidc-client';

import { type AuthSettings } from '../config/app-config';
import { AuthSession } from './auth-session';

export const AUTH_CONFIG_ID = 'app';
export const AUTH_CALLBACK_PATH = 'auth/callback';

export function provideAppAuth(auth: AuthSettings, apiBaseUrl: string): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideAuth({
      loader: {
        provide: StsConfigLoader,
        useFactory: (): StsConfigLoader => new StsConfigStaticLoader(createOidcConfig(auth, apiBaseUrl, inject(DOCUMENT).baseURI)),
      },
    }),
    provideAppInitializer(() => inject(AuthSession).initialize()),
  ]);
}

export function createOidcConfig(auth: AuthSettings, apiBaseUrl: string, baseUri: string): OpenIdConfiguration {
  return {
    configId: AUTH_CONFIG_ID,
    authority: auth.authority,
    clientId: auth.clientId,
    scope: auth.scope,
    responseType: 'code',
    redirectUrl: auth.redirectUrl ?? new URL(AUTH_CALLBACK_PATH, baseUri).href,
    postLogoutRedirectUri: auth.postLogoutRedirectUri ?? baseUri,
    silentRenew: true,
    useRefreshToken: true,
    useRefreshTokenLock: true,
    renewTimeBeforeTokenExpiresInSeconds: 30,
    secureRoutes: [apiBaseUrl, ...(auth.secureRoutes ?? [])].map(withTrailingSlash),
    triggerAuthorizationResultEvent: true,
    postLoginRoute: '/',
    unauthorizedRoute: '/',
    logLevel: isDevMode() ? LogLevel.Debug : LogLevel.Warn,
  };
}

function withTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}
```

- `StsConfigStaticLoader` with a factory: values are already in memory (loaded by `main.ts`), and the factory runs in an injection context so it can read `DOCUMENT.baseURI` (correct under a non-root `<base href>`). `provideAuth({ config })` is equivalent when no injected value is needed. `StsConfigHttpLoader` would fetch config a second time.
- A fixed `configId` keeps the storage key stable (the library stores one JSON entry per `configId`), which the native storage hydration relies on.
- Add `ignoreNonceAfterRefresh: true` only if the IdP's refreshed ID tokens fail nonce validation. Add `disableRefreshTokenOfflineAccessScopeWarning: true` if the IdP issues refresh tokens without `offline_access`.

## `auth-session.ts`

```ts
import { DOCUMENT, Service, computed, inject, signal, type Signal } from '@angular/core';
import { OidcSecurityService, type AuthOptions, type LogoutAuthOptions } from 'angular-auth-oidc-client';
import { catchError, finalize, firstValueFrom } from 'rxjs';

import { APP_CONFIG } from '../config/app-config';
import { AppLogger } from '../logging/app-logger';
import { AUTH_PLATFORM } from './auth-platform';
import { readRoles, toAuthUser, type AuthUser } from './auth-claims';

const RETURN_URL_KEY = 'auth.returnUrl';

@Service()
export class AuthSession {
  readonly #oidc = inject(OidcSecurityService);
  readonly #platform = inject(AUTH_PLATFORM);
  readonly #logger = inject(AppLogger);
  readonly #roleClaim = inject(APP_CONFIG).auth.roleClaim;
  readonly #storage = inject(DOCUMENT).defaultView?.sessionStorage;

  readonly isAuthenticated: Signal<boolean> = computed(() => this.#oidc.authenticated().isAuthenticated);
  readonly user: Signal<AuthUser | null> = computed(() => toAuthUser(this.#oidc.userData().userData));
  readonly roles: Signal<readonly string[]> = computed(() => readRoles(this.#oidc.userData().userData, this.#roleClaim));

  readonly #callbackError = signal<string | null>(null);
  readonly callbackError: Signal<string | null> = this.#callbackError.asReadonly();
  #redirecting = false;
  #checks: Promise<boolean> = Promise.resolve(false);

  /** Restores the session and processes an authorization response. Calls run one at a time and never reject. */
  initialize(callbackUrl?: string): Promise<boolean> {
    this.#checks = this.#checks.then(() => this.#check(callbackUrl));
    return this.#checks;
  }

  login(returnUrl = '/'): void {
    if (this.#redirecting) {
      return;
    }
    this.#storage?.setItem(RETURN_URL_KEY, returnUrl);
    // Web leaves the page; native stays, so it must be able to start login again.
    this.#redirecting = this.#platform.openUrl === undefined;
    this.#oidc.authorize(undefined, this.#authOptions());
  }

  logout(): void {
    const options = this.#logoutOptions();
    this.#oidc
      .logoffAndRevokeTokens(undefined, options)
      .pipe(
        catchError((error: unknown) => {
          this.#logger.warn('Token revocation failed; ending session without revocation', error);
          return this.#oidc.logoff(undefined, options);
        }),
        finalize(() => this.#oidc.logoffLocal()),
      )
      .subscribe(); // finite: completes after the end-session redirect or fallback
  }

  hasRole(role: string): boolean {
    return this.roles().includes(role);
  }

  /** True when `roles` is empty (no restriction) or the user has at least one of them. */
  hasAnyRole(roles: readonly string[]): boolean {
    return roles.length === 0 || roles.some((role) => this.hasRole(role));
  }

  async #check(callbackUrl: string | undefined): Promise<boolean> {
    try {
      await this.#platform.restoreSession?.();
      const result = await firstValueFrom(this.#oidc.checkAuth(callbackUrl));
      this.#callbackError.set(result.errorMessage ?? null);
      return result.isAuthenticated;
    } catch (error: unknown) {
      this.#logger.error('OIDC session check failed', error);
      this.#callbackError.set('session-check-failed');
      return false;
    }
  }

  /** Returns the stored app-relative return URL once; anything else falls back to '/'. */
  consumeReturnUrl(): string {
    const value = this.#storage?.getItem(RETURN_URL_KEY) ?? '/';
    this.#storage?.removeItem(RETURN_URL_KEY);
    return isAppRelative(value) ? value : '/';
  }

  #authOptions(): AuthOptions | undefined {
    const openUrl = this.#platform.openUrl;
    return openUrl ? { urlHandler: openUrl } : undefined;
  }

  #logoutOptions(): LogoutAuthOptions | undefined {
    const openUrl = this.#platform.openUrl;
    return openUrl ? { urlHandler: openUrl } : undefined;
  }
}

function isAppRelative(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\');
}
```

- The library's `authenticated` and `userData` signals keep the facade synchronous and zoneless-friendly. On versions without them, use `toSignal(this.#oidc.isAuthenticated$, …)` and `toSignal(this.#oidc.userData$, …)`.
- `logoffAndRevokeTokens` errors without logging off when revocation fails, hence the `logoff` fallback. `logoffLocal()` clears local state when the IdP has no end-session endpoint.
- `initialize()` chains checks so the startup check and a native callback (`initialize(url)`) never run `checkAuth` concurrently.
- `#redirecting` prevents several concurrent 401s from starting several authorization requests.

## `auth-guard.ts`

```ts
import { inject } from '@angular/core';
import { type CanActivateFn } from '@angular/router';

import { AuthSession } from './auth-session';

export const authGuard: CanActivateFn = (_route, state) => {
  const session = inject(AuthSession);
  if (session.isAuthenticated()) {
    return true;
  }
  session.login(state.url);
  return false;
};
```

## `role-guard.ts`

```ts
import { inject } from '@angular/core';
import { Router, type CanMatchFn } from '@angular/router';

import { AuthSession } from './auth-session';
import { type Role } from './roles';

/** canMatch runs before the parent's canActivate, so this guard also handles signed-out users. */
export function roleGuard(...roles: readonly Role[]): CanMatchFn {
  return () => {
    const session = inject(AuthSession);
    const router = inject(Router);
    if (!session.isAuthenticated()) {
      const navigation = router.currentNavigation();
      session.login(navigation ? router.serializeUrl(navigation.extractedUrl) : '/');
      return false;
    }
    return session.hasAnyRole(roles) ? true : router.createUrlTree(['/forbidden']);
  };
}
```

The guard ignores the `(route, segments, currentSnapshot)` arguments; read `currentSnapshot.params` only if a rule depends on them.

## `auth-callback-guard.ts` and `auth-callback-page/`

`checkAuth()` already processed `?code=&state=` in the app initializer, before the first navigation. The guard sends a signed-in user to the stored return URL; otherwise the page renders the failure.

```ts
import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';

import { AuthSession } from './auth-session';

export const authCallbackGuard: CanActivateFn = () => {
  const session = inject(AuthSession);
  return session.isAuthenticated() ? inject(Router).parseUrl(session.consumeReturnUrl()) : true;
};
```

```ts
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoDirective } from '@jsverse/transloco';

import { AuthSession } from '../auth-session';

@Component({
  selector: 'app-auth-callback-page',
  imports: [MatButtonModule, TranslocoDirective],
  template: `
    <ng-container *transloco="let t">
      <main id="main-content" class="auth-callback">
        <h1>{{ t('auth.callback.title') }}</h1>
        <p role="alert">{{ t('auth.callback.failed') }}</p>
        <button mat-flat-button type="button" (click)="retry()">{{ t('auth.callback.retry') }}</button>
      </main>
    </ng-container>
  `,
})
export class AuthCallbackPage {
  readonly #session = inject(AuthSession);

  protected retry(): void {
    this.#session.login(this.#session.consumeReturnUrl());
  }
}
```

Never display the raw `error_description` from the IdP; log it through `AppLogger` and show a translated message.

## Routes and `app.config.ts`

```ts
// app.routes.ts (excerpt)
{
  path: 'auth/callback',
  canActivate: [authCallbackGuard],
  loadComponent: () => import('./core/auth/auth-callback-page/auth-callback-page').then((m) => m.AuthCallbackPage),
},
{ path: 'forbidden', title: 'common.forbidden.title', loadComponent: () => import('./core/layout/forbidden-page/forbidden-page').then((m) => m.ForbiddenPage) },
{
  path: '',
  component: Shell,
  canActivate: [authGuard],
  children: [
    { path: 'users', canMatch: [roleGuard(ROLES.userAdmin)], loadChildren: () => import('./features/users/users.routes').then((m) => m.USERS_ROUTES) },
  ],
},
```

```ts
// app.config.ts (excerpt)
import { authInterceptor } from 'angular-auth-oidc-client';

provideHttpClient(withInterceptors([correlationIdInterceptor, authInterceptor(), apiErrorInterceptor])),
provideAppAuth(config.auth, config.apiBaseUrl),
```

## 401 and 403 in `apiErrorInterceptor`

Extend the central interceptor; don't add a second one. Handle auth statuses only for the app's API, so failures of the library's own IdP calls (discovery, token, revocation) never trigger a login loop.

```ts
export const apiErrorInterceptor: HttpInterceptorFn = (request, next) => {
  const notifier = inject(ToastNotifier);
  const logger = inject(AppLogger);
  const session = inject(AuthSession);
  const router = inject(Router);
  const { apiBaseUrl } = inject(APP_CONFIG);

  return next(request).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }
      const appError = toAppError(error, request.headers.get(CORRELATION_ID_HEADER) ?? undefined);
      const isApiCall = request.url.startsWith(apiBaseUrl);
      if (isApiCall && appError.kind === 'unauthorized') {
        session.login(router.url); // expired or revoked session: no toast, no retry
      } else if (isApiCall && appError.kind === 'forbidden' && request.method === 'GET') {
        void router.navigateByUrl('/forbidden', { skipLocationChange: true });
      } else {
        notifier.error(appError.messageKey);
      }
      logger.error('HTTP request failed', appError);
      return throwError(() => appError);
    }),
  );
};
```

- `skipLocationChange` keeps the original URL in the address bar so reload retries it after access is granted.
- A 403 on a command (POST/PUT/DELETE) stays on the page and shows `common.errors.forbidden`.

## Navigation by role

Navigation items declare the same constants as their route guards; the shell filters them with `AuthSession.hasAnyRole` (see the `angular-scaffold-app` shell).

```ts
// app.config.ts (excerpt)
{
  provide: NAV_ITEMS,
  useValue: [
    { path: '/users', labelKey: 'nav.users', icon: 'group', roles: [ROLES.userAdmin] },
    { path: '/reports', labelKey: 'nav.reports', icon: 'insights', roles: [ROLES.reportViewer, ROLES.userAdmin] },
  ] satisfies readonly NavItem[],
},
```

In templates, gate actions with `@if (session.hasRole(roles.userAdmin))` through a component property; never hide data the API would still return to an unauthorized user.
