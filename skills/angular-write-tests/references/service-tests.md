# Service Tests

Templates for API clients, stores and facades. Builders such as `anAssetSummary()` live in `src/testing/` and return fresh objects on every call.

## Test Data Builders

```ts
// src/testing/builders/asset.builders.ts
export function anAssetSummary(overrides: Partial<AssetSummary> = {}): AssetSummary {
  return { id: 'a-1', name: 'Pump', code: 'PMP-01', status: 'active', ...overrides };
}

export function aPagedResult<T>(items: readonly T[], totalCount = items.length): PagedResult<T> {
  return { items, totalCount };
}
```

## API Client (`HttpTestingController`)

Assert method, URL, query parameters and body; flush a typed response.

```ts
describe(AssetsApi.name, () => {
  let api: AssetsApi;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: { apiBaseUrl: 'https://api.test' } satisfies Partial<AppConfig> },
      ],
    });
    api = TestBed.inject(AssetsApi);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpTesting.verify());

  describe('getAssets', () => {
    it('should send paging and search parameters when a search term is set', async () => {
      // Arrange
      const expected = aPagedResult([anAssetSummary()]);
      const result = firstValueFrom(api.getAssets({ page: 2, pageSize: 20, search: 'pump' }));

      // Act
      const req = httpTesting.expectOne((r) => r.url === 'https://api.test/api/v1/assets');
      req.flush(expected);

      // Assert
      expect(req.request.method).toBe('GET');
      expect(req.request.params.get('page')).toBe('2');
      expect(req.request.params.get('search')).toBe('pump');
      await expect(result).resolves.toEqual(expected);
    });

    it('should omit the search parameter when the term is empty', () => {
      // Arrange & Act
      api.getAssets({ page: 1, pageSize: 20, search: '' }).subscribe();
      const req = httpTesting.expectOne((r) => r.url.endsWith('/api/v1/assets'));

      // Assert
      expect(req.request.params.has('search')).toBe(false);
      req.flush(aPagedResult([]));
    });
  });

  describe('deleteAsset', () => {
    it('should encode the id when it contains reserved characters', () => {
      // Arrange & Act
      api.deleteAsset('a/1').subscribe();

      // Assert
      const req = httpTesting.expectOne('https://api.test/api/v1/assets/a%2F1');
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
    });
  });
});
```

`firstValueFrom` subscribes immediately, so the request exists before `expectOne`. Don't test error mapping here; the API client has no `catchError`. Error mapping is tested once in `api-error-interceptor.spec.ts`.

## Store with `rxResource` (unit: mocked API)

```ts
function setup() {
  const api: Mocked<Pick<AssetsApi, 'getAssets' | 'createAsset' | 'deleteAsset'>> = {
    getAssets: vi.fn().mockReturnValue(of(aPagedResult([anAssetSummary()], 1))),
    createAsset: vi.fn(),
    deleteAsset: vi.fn().mockReturnValue(of(undefined)),
  };
  TestBed.configureTestingModule({
    providers: [AssetsStore, { provide: AssetsApi, useValue: api }],
  });
  return { store: TestBed.inject(AssetsStore), api };
}

describe(AssetsStore.name, () => {
  it('should expose the loaded items when the request succeeds', async () => {
    // Arrange
    const { store } = setup();

    // Act
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();

    // Assert
    expect(store.items()).toEqual([anAssetSummary()]);
    expect(store.totalCount()).toBe(1);
  });

  it('should reset to the first page when the search term changes', () => {
    // Arrange
    const { store } = setup();
    store.changePage(3, 20);

    // Act
    store.search('  pump ');

    // Assert
    expect(store.query()).toEqual(expect.objectContaining({ search: 'pump', page: 1 }));
  });

  it('should reload the list when an asset is removed', async () => {
    // Arrange
    const { store, api } = setup();
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
    api.getAssets.mockClear();

    // Act
    await store.remove('a-1');
    TestBed.tick();

    // Assert
    expect(api.deleteAsset).toHaveBeenCalledWith('a-1');
    expect(api.getAssets).toHaveBeenCalledTimes(1);
  });

  it('should propagate the error when the API call fails', async () => {
    // Arrange
    const { store, api } = setup();
    api.deleteAsset.mockReturnValue(throwError(() => new AppError({ kind: 'server', messageKey: 'common.errors.server', status: 500 })));

    // Act & Assert
    await expect(store.remove('a-1')).rejects.toBeInstanceOf(AppError);
  });
});
```

Route-scoped stores (`@Service({ autoProvided: false })`) must be listed in `providers`; otherwise `TestBed.inject` fails.

## Resource Error and Loading States (integration: real HTTP layer)

Use `HttpTestingController` when the test covers the full read path, including the interceptor that maps errors.

```ts
it('should expose an error when the list request fails', async () => {
  // Arrange
  TestBed.configureTestingModule({
    providers: [
      AssetsStore,
      provideHttpClient(withInterceptors([apiErrorInterceptor])),
      provideHttpClientTesting(),
      { provide: APP_CONFIG, useValue: { apiBaseUrl: '' } },
      { provide: ToastNotifier, useValue: { error: vi.fn(), success: vi.fn() } },
    ],
  });
  const store = TestBed.inject(AssetsStore);
  const httpTesting = TestBed.inject(HttpTestingController);
  TestBed.tick();

  // Act
  httpTesting.expectOne((r) => r.url === '/api/v1/assets').flush(null, { status: 500, statusText: 'Server Error' });
  await TestBed.inject(ApplicationRef).whenStable();

  // Assert
  expect(store.assets.status()).toBe('error');
  expect(store.assets.error()).toBeInstanceOf(AppError);
  expect(store.items()).toEqual([]);
});
```

For `httpResource`, the pattern is the same: create the resource → `TestBed.tick()` → `expectOne` → `flush` → `whenStable` → assert `value()`, `status()`, `error()`, `isLoading()`.

## Facades and Wrapper Services

Mock the wrapped library through DI and assert the translation from the facade's API to the library call.

```ts
describe(ToastNotifier.name, () => {
  function setup() {
    const snackBar: Mocked<Pick<MatSnackBar, 'open'>> = { open: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: MatSnackBar, useValue: snackBar }] });
    return { notifier: TestBed.inject(ToastNotifier), snackBar };
  }

  it('should show the translated message with assertive politeness when the toast is an error', () => {
    // Arrange
    const { notifier, snackBar } = setup();

    // Act
    notifier.error('common.errors.server');

    // Assert
    expect(snackBar.open).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ politeness: 'assertive', panelClass: 'toast-error' }),
    );
  });
});
```

The Transloco testing provider is global (`src/test-providers.ts`), so the facade translates with the real `en.json`; assert the English text when it matters.

## Ports and Platform Adapters

- Feature and store specs provide a fake for the port (`{ provide: SecureStorage, useClass: InMemorySecureStorage }`).
- Adapter specs override the token that supplies the plugin object (`{ provide: NETWORK_PLUGIN, useValue: { getStatus: vi.fn(), addListener: vi.fn() } }`); see `angular-capacitor-mobile`.
- `DevicePlatform` is replaced with a plain object (`{ isNative: true, platform: signal('android') }`) to cover each presentation branch.
