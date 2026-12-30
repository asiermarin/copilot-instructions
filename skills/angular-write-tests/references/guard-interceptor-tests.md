# Guard, Resolver and Interceptor Tests

Functional guards, resolvers and interceptors run inside an injection context. Run them with `TestBed.runInInjectionContext` and replace their collaborators through DI.

## Functional Guard (`CanActivateFn`)

```ts
describe('authGuard', () => {
  function setup(isAuthenticated: boolean) {
    const session: Mocked<Pick<AuthSession, 'isAuthenticated' | 'login'>> = {
      isAuthenticated: signal(isAuthenticated),
      login: vi.fn(),
    } as Mocked<Pick<AuthSession, 'isAuthenticated' | 'login'>>;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthSession, useValue: session }],
    });
    return { session };
  }

  const route = {} as ActivatedRouteSnapshot;
  const state = { url: '/assets' } as RouterStateSnapshot;

  it('should allow navigation when the user is authenticated', async () => {
    // Arrange
    const { session } = setup(true);

    // Act
    const result = await TestBed.runInInjectionContext(() => authGuard(route, state));

    // Assert
    expect(result).toBe(true);
    expect(session.login).not.toHaveBeenCalled();
  });

  it('should start the login with the requested url when the user is anonymous', async () => {
    // Arrange
    const { session } = setup(false);

    // Act
    const result = await TestBed.runInInjectionContext(() => authGuard(route, state));

    // Assert
    expect(result).toBe(false);
    expect(session.login).toHaveBeenCalledWith('/assets');
  });
});
```

Adapt the expected result to the guard's contract: `true`, `false`, a `UrlTree` (assert `TestBed.inject(Router).serializeUrl(result)`) or a `RedirectCommand`. Guards may return a value, a `Promise` or an `Observable`. Normalize with `await` for promises, or `await firstValueFrom(result)` when it's observable. Use the guard's real return type, not a cast.

## Guard Factory (`CanMatchFn`)

`CanMatchFn` receives `(route, segments, currentSnapshot)`; pass only what the guard reads.

```ts
describe('roleGuard', () => {
  function run(userRoles: readonly string[], ...required: string[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthSession, useValue: { isAuthenticated: signal(true), hasAnyRole: (roles: readonly string[]) => roles.some((role) => userRoles.includes(role)) } },
      ],
    });
    return TestBed.runInInjectionContext(() => roleGuard(...required)({} as Route, [] as UrlSegment[]));
  }

  it('should allow matching when the user has one of the roles', () => {
    // Arrange & Act
    const result = run(['asset-admin'], 'asset-reader', 'asset-admin');

    // Assert
    expect(result).toBe(true);
  });

  it('should redirect to the forbidden page when the user lacks every role', () => {
    // Arrange & Act
    const result = run(['asset-reader'], 'asset-admin');

    // Assert
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/forbidden');
  });
});
```

## Resolver (`ResolveFn`)

```ts
it('should resolve the asset by the route id', async () => {
  // Arrange
  const api = { getAsset: vi.fn().mockReturnValue(of(anAssetDetail({ id: 'a-3' }))) };
  TestBed.configureTestingModule({ providers: [{ provide: AssetsApi, useValue: api }] });
  const route = { paramMap: convertToParamMap({ assetId: 'a-3' }) } as ActivatedRouteSnapshot;

  // Act
  const result = await firstValueFrom(
    TestBed.runInInjectionContext(() => assetResolver(route, {} as RouterStateSnapshot)) as Observable<AssetDetail>,
  );

  // Assert
  expect(api.getAsset).toHaveBeenCalledWith('a-3');
  expect(result.id).toBe('a-3');
});
```

Prefer `input()` binding plus a resource in the page over resolvers. Use resolvers only when navigation must wait for the data.

## Interceptor (`HttpInterceptorFn`)

Register the real interceptor, issue a request with `HttpClient`, flush a response or an error, and assert the headers, mapping and side effects.

```ts
describe('apiErrorInterceptor', () => {
  function setup() {
    const notifier: Mocked<Pick<ToastNotifier, 'error'>> = { error: vi.fn() };
    const logger: Mocked<Pick<AppLogger, 'error'>> = { error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: ToastNotifier, useValue: notifier },
        { provide: AppLogger, useValue: logger },
      ],
    });
    return { http: TestBed.inject(HttpClient), httpTesting: TestBed.inject(HttpTestingController), notifier };
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it.each([
    [0, 'network'],
    [403, 'forbidden'],
    [404, 'notFound'],
    [409, 'conflict'],
    [500, 'server'],
  ] as const)('should map status %i to the %s kind and notify when the request fails', async (status, kind) => {
    // Arrange
    const { http, httpTesting, notifier } = setup();
    const result = firstValueFrom(http.get('/api/v1/assets'));

    // Act
    httpTesting.expectOne('/api/v1/assets').flush(null, { status, statusText: 'Error' });

    // Assert
    await expect(result).rejects.toMatchObject({ kind, messageKey: `common.errors.${kind}`, status });
    expect(notifier.error).toHaveBeenCalledWith(`common.errors.${kind}`);
  });

  it('should keep field errors when the response is a validation problem', async () => {
    // Arrange
    const { http, httpTesting } = setup();
    const result = firstValueFrom(http.post('/api/v1/assets', {}));

    // Act
    httpTesting.expectOne('/api/v1/assets').flush({ title: 'Invalid', errors: { code: ['Duplicated'] } }, { status: 400, statusText: 'Bad Request' });

    // Assert
    await expect(result).rejects.toMatchObject({ kind: 'validation', fieldErrors: { code: ['Duplicated'] } });
  });

  it('should not show a toast when the response is unauthorized', async () => {
    // Arrange
    const { http, httpTesting, notifier } = setup();
    const result = firstValueFrom(http.get('/api/v1/assets'));

    // Act
    httpTesting.expectOne('/api/v1/assets').flush(null, { status: 401, statusText: 'Unauthorized' });

    // Assert
    await expect(result).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(notifier.error).not.toHaveBeenCalled();
  });
});
```

Use `status: 0` with a null body to simulate a network failure. `req.error(new ProgressEvent('error'))` does the same and also sets `error.error`.

## Header Interceptor

```ts
it('should add a correlation id when the request has none', () => {
  // Arrange
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withInterceptors([correlationIdInterceptor])), provideHttpClientTesting()],
  });
  const http = TestBed.inject(HttpClient);
  const httpTesting = TestBed.inject(HttpTestingController);

  // Act
  http.get('/api/v1/assets').subscribe();

  // Assert
  const req = httpTesting.expectOne('/api/v1/assets');
  expect(req.request.headers.get(CORRELATION_ID_HEADER)).toMatch(/^[0-9a-f-]{36}$/);
  req.flush([]);
});
```

To make the id deterministic, inject the id generator through a token, or stub it with `vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000')`.

## Library Interceptors and Auth

Never test `angular-auth-oidc-client` itself. Test only the app's configuration and facade:
- `AuthSession` with a mocked `OidcSecurityService`. See the `angular-oidc-auth` skill for the shape of the mock.
- `provideAppAuth` with a test that asserts `secureRoutes` contains `apiBaseUrl`, if that logic is non-trivial.
