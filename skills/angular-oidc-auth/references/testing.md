# Testing Authentication

Vitest through the Angular CLI unit-test builder (`ng test`), following `angular-testing.instructions.md`: `it('should … when …')`, mandatory `// Arrange` `// Act` `// Assert` comments, a local `setup()` per spec, collaborators replaced through `TestBed` providers. `vi.mock()` is not supported by the builder: never mock `angular-auth-oidc-client` or `@capacitor/*` modules; provide fakes for `OidcSecurityService`, `AuthSession`, `APP_PLUGIN` and ports instead.

| Unit | Collaborator replaced | Spec |
|---|---|---|
| `auth-claims.ts` | none (pure) | `auth-claims.spec.ts` |
| `AuthSession` | `OidcSecurityService`, `AppLogger`, `APP_CONFIG`, `AUTH_PLATFORM` | `auth-session.spec.ts` |
| `authGuard`, `roleGuard`, `authCallbackGuard` | `AuthSession` (fake) | `*-guard.spec.ts` |
| `apiErrorInterceptor` (401/403) | `AuthSession`, `ToastNotifier`, `AppLogger` | `api-error-interceptor.spec.ts` |
| `HydratedSecurityStorage`, `AuthRedirectListener` | `SecureStorage`, `APP_PLUGIN`, `ExternalBrowser` | see [capacitor-native.md](./capacitor-native.md) |

## Shared fake `AuthSession`

```ts
// testing/fake-auth-session.ts (test-only helpers folder)
import { signal, type Provider } from '@angular/core';
import { vi } from 'vitest';

import { AuthSession } from '../app/core/auth/auth-session';
import { type AuthUser } from '../app/core/auth/auth-claims';

export class FakeAuthSession {
  readonly isAuthenticated = signal(false);
  readonly roles = signal<readonly string[]>([]);
  readonly user = signal<AuthUser | null>(null);
  readonly login = vi.fn<(returnUrl?: string) => void>();
  readonly logout = vi.fn<() => void>();
  readonly consumeReturnUrl = vi.fn<() => string>().mockReturnValue('/');

  signIn(roles: readonly string[] = []): void {
    this.isAuthenticated.set(true);
    this.roles.set(roles);
    this.user.set({ id: 'user-1', name: 'Test User' });
  }

  hasRole(role: string): boolean {
    return this.roles().includes(role);
  }

  hasAnyRole(roles: readonly string[]): boolean {
    return roles.length === 0 || roles.some((role) => this.hasRole(role));
  }
}

export function provideFakeAuthSession(session: FakeAuthSession = new FakeAuthSession()): Provider[] {
  return [{ provide: AuthSession, useValue: session }];
}
```

Component specs (shell, pages with role-gated actions) use the same fake: `session.signIn([ROLES.userAdmin])`, then `fixture.detectChanges()` / `await fixture.whenStable()`.

## Claim helpers

```ts
describe('readRoles', () => {
  it.each([
    { claims: { roles: ['user-admin', 'report-viewer'] }, path: 'roles', expected: ['user-admin', 'report-viewer'] },
    { claims: { roles: 'user-admin' }, path: 'roles', expected: ['user-admin'] },
    { claims: { realm_access: { roles: ['user-admin'] } }, path: 'realm_access.roles', expected: ['user-admin'] },
    { claims: { 'https://example.com/roles': ['user-admin'] }, path: 'https://example.com/roles', expected: ['user-admin'] },
    { claims: { roles: [1, 'user-admin'] }, path: 'roles', expected: ['user-admin'] },
    { claims: null, path: 'roles', expected: [] },
  ])('should return $expected when the claim at $path is read', ({ claims, path, expected }) => {
    // Arrange: inputs come from the table row

    // Act
    const roles = readRoles(claims, path);

    // Assert
    expect(roles).toEqual(expected);
  });
});
```

## `AuthSession`

```ts
import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OidcSecurityService, type AuthenticatedResult, type UserDataResult } from 'angular-auth-oidc-client';
import { of, throwError } from 'rxjs';
import { type Mocked } from 'vitest';

type OidcFake = Mocked<Pick<OidcSecurityService, 'checkAuth' | 'authorize' | 'logoffAndRevokeTokens' | 'logoff' | 'logoffLocal'>> & {
  readonly authenticated: WritableSignal<AuthenticatedResult>;
  readonly userData: WritableSignal<UserDataResult>;
};

function setup(options: { claims?: Record<string, unknown>; platform?: AuthPlatform } = {}) {
  const oidc: OidcFake = {
    authenticated: signal({ isAuthenticated: options.claims !== undefined, allConfigsAuthenticated: [] }),
    userData: signal({ userData: options.claims ?? null, allUserData: [] }),
    checkAuth: vi.fn(),
    authorize: vi.fn(),
    logoffAndRevokeTokens: vi.fn(),
    logoff: vi.fn(),
    logoffLocal: vi.fn(),
  };
  const logger: Mocked<Pick<AppLogger, 'error' | 'warn'>> = { error: vi.fn(), warn: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: OidcSecurityService, useValue: oidc },
      { provide: AppLogger, useValue: logger },
      { provide: APP_CONFIG, useValue: { auth: { roleClaim: 'realm_access.roles' } } },
      { provide: AUTH_PLATFORM, useValue: options.platform ?? {} },
    ],
  });
  return { session: TestBed.inject(AuthSession), oidc, logger };
}

describe('AuthSession', () => {
  afterEach(() => sessionStorage.clear());

  it('should expose user and roles when the library emits user data', () => {
    // Arrange
    const { session, oidc } = setup({ claims: { sub: 'user-1' } });

    // Act
    oidc.userData.set({ userData: { sub: 'user-1', name: 'Ada', realm_access: { roles: ['user-admin'] } }, allUserData: [] });

    // Assert
    expect(session.user()).toEqual({ id: 'user-1', name: 'Ada', email: undefined });
    expect(session.hasRole('user-admin')).toBe(true);
  });

  it('should redirect once and remember the first return URL when login is called repeatedly', () => {
    // Arrange
    const { session, oidc } = setup();

    // Act
    session.login('/users/42');
    session.login('/reports');

    // Assert
    expect(oidc.authorize).toHaveBeenCalledTimes(1);
    expect(oidc.authorize).toHaveBeenCalledWith(undefined, undefined);
    expect(session.consumeReturnUrl()).toBe('/users/42');
  });

  it('should hand the authorize URL to the platform when a url handler is configured', () => {
    // Arrange
    const openUrl = vi.fn<(url: string) => void>();
    const { session, oidc } = setup({ platform: { openUrl } });

    // Act
    session.login();

    // Assert
    expect(oidc.authorize).toHaveBeenCalledWith(undefined, { urlHandler: openUrl });
  });

  it.each(['https://evil.test/', '//evil.test', '/\\evil.test'])('should return the root when the stored return URL is %s', (returnUrl) => {
    // Arrange
    const { session } = setup();
    session.login(returnUrl);

    // Act
    const result = session.consumeReturnUrl();

    // Assert
    expect(result).toBe('/');
  });

  it('should end the session without revocation when token revocation fails', () => {
    // Arrange
    const { session, oidc, logger } = setup({ claims: { sub: 'user-1' } });
    oidc.logoffAndRevokeTokens.mockReturnValue(throwError(() => new Error('revocation failed')));
    oidc.logoff.mockReturnValue(of(null));

    // Act
    session.logout();

    // Assert
    expect(oidc.logoff).toHaveBeenCalled();
    expect(oidc.logoffLocal).toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('should resolve false and record the error when the session check fails', async () => {
    // Arrange
    const { session, oidc, logger } = setup();
    oidc.checkAuth.mockReturnValue(throwError(() => new Error('discovery failed')));

    // Act
    const signedIn = await session.initialize();

    // Assert
    expect(signedIn).toBe(false);
    expect(session.callbackError()).toBe('session-check-failed');
    expect(logger.error).toHaveBeenCalled();
  });

  it('should process the given callback URL after restoring storage when running natively', async () => {
    // Arrange
    const restoreSession = vi.fn<() => Promise<void>>().mockResolvedValue();
    const { session, oidc } = setup({ platform: { restoreSession } });
    const callbackUrl = 'com.example.app:/auth/callback?code=abc&state=xyz';
    oidc.checkAuth.mockReturnValue(of({ isAuthenticated: true, userData: null, accessToken: 'a', idToken: 'i' }));

    // Act
    const signedIn = await session.initialize(callbackUrl);

    // Assert
    expect(signedIn).toBe(true);
    expect(restoreSession).toHaveBeenCalledBefore(oidc.checkAuth);
    expect(oidc.checkAuth).toHaveBeenCalledWith(callbackUrl);
  });
});
```

`toHaveBeenCalledBefore` is available in Vitest 3+; drop that assertion on older versions.

## Guards

```ts
@Component({ template: '' })
class Dummy {}

function setup() {
  const session = new FakeAuthSession();
  TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideFakeAuthSession(session)] });
  return { session, router: TestBed.inject(Router) };
}

const matchArgs = [{}, [], {}] as unknown as Parameters<CanMatchFn>;

describe('authGuard', () => {
  it('should start login with the target URL when the user is signed out', () => {
    // Arrange
    const { session } = setup();

    // Act
    const result = TestBed.runInInjectionContext(() => authGuard({} as ActivatedRouteSnapshot, { url: '/users/42' } as RouterStateSnapshot));

    // Assert
    expect(result).toBe(false);
    expect(session.login).toHaveBeenCalledWith('/users/42');
  });
});

describe('roleGuard', () => {
  it('should allow navigation when the user has one of the roles', () => {
    // Arrange
    const { session } = setup();
    session.signIn([ROLES.reportViewer]);

    // Act
    const result = TestBed.runInInjectionContext(() => roleGuard(ROLES.userAdmin, ROLES.reportViewer)(...matchArgs));

    // Assert
    expect(result).toBe(true);
  });

  it('should redirect to the forbidden page when the user lacks the role', () => {
    // Arrange
    const { session, router } = setup();
    session.signIn([ROLES.reportViewer]);

    // Act
    const result = TestBed.runInInjectionContext(() => roleGuard(ROLES.userAdmin)(...matchArgs));

    // Assert
    expect(result).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(result as UrlTree)).toBe('/forbidden');
  });

  it('should start login with the requested URL when the user is signed out', async () => {
    // Arrange
    const session = new FakeAuthSession();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'users/:id', canMatch: [roleGuard(ROLES.userAdmin)], component: Dummy }]),
        ...provideFakeAuthSession(session),
      ],
    });
    const harness = await RouterTestingHarness.create();

    // Act
    await harness.navigateByUrl('/users/42');

    // Assert
    expect(session.login).toHaveBeenCalledWith('/users/42');
  });
});
```

The signed-out case runs through a real navigation because `roleGuard` reads the URL from `router.currentNavigation()`, which is `null` outside a navigation.

`authCallbackGuard`: signed in → `UrlTree` for `consumeReturnUrl()` (assert with `router.serializeUrl`); signed out → `true`.

## `apiErrorInterceptor` (auth paths)

```ts
const API = 'https://api.example.com/';

function setup() {
  const session = new FakeAuthSession();
  const notifier: Mocked<Pick<ToastNotifier, 'error'>> = { error: vi.fn() };
  const logger: Mocked<Pick<AppLogger, 'error'>> = { error: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([apiErrorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      ...provideFakeAuthSession(session),
      { provide: ToastNotifier, useValue: notifier },
      { provide: AppLogger, useValue: logger },
      { provide: APP_CONFIG, useValue: { apiBaseUrl: API } },
    ],
  });
  const router = TestBed.inject(Router);
  vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  return { http: TestBed.inject(HttpClient), httpTesting: TestBed.inject(HttpTestingController), session, notifier, router };
}

describe('apiErrorInterceptor', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should start login without a toast when the API returns 401', () => {
    // Arrange
    const { http, httpTesting, session, notifier } = setup();
    let failure: unknown;
    http.get(`${API}users`).subscribe({ error: (error: unknown) => (failure = error) });

    // Act
    httpTesting.expectOne(`${API}users`).flush(null, { status: 401, statusText: 'Unauthorized' });

    // Assert
    expect(session.login).toHaveBeenCalledWith('/');
    expect(notifier.error).not.toHaveBeenCalled();
    expect(failure).toBeInstanceOf(AppError);
  });

  it('should show the forbidden page when a GET to the API returns 403', () => {
    // Arrange
    const { http, httpTesting, router } = setup();
    http.get(`${API}users`).subscribe({ error: () => undefined });

    // Act
    httpTesting.expectOne(`${API}users`).flush(null, { status: 403, statusText: 'Forbidden' });

    // Assert
    expect(router.navigateByUrl).toHaveBeenCalledWith('/forbidden', { skipLocationChange: true });
  });

  it('should show a toast and stay on the page when a command returns 403', () => {
    // Arrange
    const { http, httpTesting, notifier, router } = setup();
    http.delete(`${API}users/42`).subscribe({ error: () => undefined });

    // Act
    httpTesting.expectOne(`${API}users/42`).flush(null, { status: 403, statusText: 'Forbidden' });

    // Assert
    expect(notifier.error).toHaveBeenCalledWith('common.errors.forbidden');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('should not start login when a non-API request returns 401', () => {
    // Arrange
    const { http, httpTesting, session } = setup();
    const tokenEndpoint = 'https://id.example.com/realms/app/protocol/openid-connect/token';
    http.post(tokenEndpoint, {}).subscribe({ error: () => undefined });

    // Act
    httpTesting.expectOne(tokenEndpoint).flush(null, { status: 401, statusText: 'Unauthorized' });

    // Assert
    expect(session.login).not.toHaveBeenCalled();
  });
});
```

To assert that the access token reaches only `secureRoutes`, prefer an E2E check or a manual DevTools check; unit-testing the library's `authInterceptor()` tests third-party code.

## E2E (Playwright)

Follow the `angular-e2e-playwright` skill. Auth-specific rules:

- Use a dedicated test realm/tenant and test users per role; credentials come from CI secrets, never the repo.
- Playwright `storageState` saves cookies and `localStorage`, **not** `sessionStorage` (the library default). Either log in through the IdP UI once per worker in a fixture, or build an E2E configuration that provides `DefaultLocalStorageService` for `AbstractSecurityStorage` and reuse `storageState` from a global setup.
- Cover: deep link while signed out returns to the same route; role-hidden navigation and `/forbidden`; logout clears the session; an expired session (revoke the user's sessions in the IdP admin API) triggers login on the next API call.
