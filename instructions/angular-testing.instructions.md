---
description: 'Testing standard for Angular 22: Vitest via the Angular CLI unit-test builder (zoneless TestBed), naming and mandatory AAA comments, mocking with vi.fn / Mocked<T>, HttpTestingController and httpResource, components with signal inputs and component harnesses, Signal Forms, functional guards, resolvers and interceptors, router harness, dialogs, timers with vi fake timers, Transloco, coverage thresholds, JUnit and Sonar reporting, and E2E boundaries (Playwright).'
applyTo: '**/*.spec.ts, **/vitest*.config.*, **/src/test-providers.ts, **/src/test-setup.ts, **/src/testing/**/*.ts, **/tsconfig.spec.json'
---

# Angular Testing Standard

Companion instructions: `typescript-angular`, `angular-architecture`, `angular-solid-design`.
Companion skills: `angular-write-tests` (templates per unit type), `angular-e2e-playwright` (browser E2E), `angular-i18n-transloco` (translation tests), `angular-oidc-auth` (auth mocks).

## Stack

| Concern | Tool |
|---|---|
| Runner | **Vitest** through `@angular/build:unit-test` (`ng test`), default since Angular 21 |
| DOM | jsdom (default). Vitest browser mode (`browsers: ['chromium']` + `@vitest/browser-playwright`) only for tests that need real layout, focus or CSS |
| Angular | `TestBed` (zoneless), `ComponentFixture`, `RouterTestingHarness`, `HttpTestingController` |
| Mocks | `vi.fn()`, `vi.spyOn()`, `Mocked<T>` / `vi.mocked()` from `vitest`, substituted through DI. `vi.mock()` module mocking is **not supported** by the Angular unit-test builder: wrap module-level APIs (Capacitor plugins, browser globals) behind an `InjectionToken` and override the token |
| UI interaction | Angular CDK / Material **component harnesses** (`TestbedHarnessEnvironment`) |
| E2E | Playwright (separate `e2e/` suite, see `angular-e2e-playwright`) |
| Reports | `@vitest/coverage-v8`; `lcov` + `text-summary` coverage (`coverageReporters`), JUnit for CI, `vitest-sonar-reporter` for SonarQube |

Configuration lives in `angular.json` (`test` target) plus `src/test-providers.ts` (`providersFile`, global test providers) and optionally `src/test-setup.ts` (`setupFiles`) and `vitest-base.config.mts` (`runnerConfig`, created with `ng generate config vitest`) for reporters or options the builder doesn't expose. Commands: `ng test` (watch), `ng test --no-watch --coverage` (CI).

## Test Pyramid

| Layer | Scope | Share |
|---|---|---|
| Unit (Vitest) | Pure functions, mappers, schemas, pipes, services, stores, guards, interceptors, components with mocked collaborators | Most tests |
| Integration (Vitest) | Routed page + real store + `HttpTestingController`; router harness flows | Key screens |
| E2E (Playwright) | Critical user journeys in a real browser, a11y scans | Few, slow, high value |

Test behavior through public API and rendered DOM, not private members or implementation details.

## Naming and Structure

- File next to the unit: `user-list-page.ts` → `user-list-page.spec.ts`.
- `describe(ClassName.name, …)` or `describe('functionName', …)`; nested `describe('methodName', …)` when a class has several public methods.
- Test name: `it('should <expected behavior> when <condition>', …)`.
- **Mandatory AAA comments** in every test: `// Arrange`, `// Act`, `// Assert` (`// Act & Assert` when the act is the assertion, e.g. `expect(() => …).toThrow()`).
- One behavior per test. Multiple `expect`s are fine when they verify that behavior.
- Builders/fixtures for test data in `src/testing/` (`aUser({ role: 'admin' })`); no shared mutable fixtures between tests.
- Use `it.each` for tables of inputs, not loops inside a test.

```ts
describe(UsersStore.name, () => {
  describe('search', () => {
    it('should reset to the first page when the search term changes', () => {
      // Arrange
      const store = setup({ page: 3 });

      // Act
      store.search('ana');

      // Assert
      expect(store.query()).toEqual(expect.objectContaining({ search: 'ana', page: 1 }));
    });
  });
});
```

## Setup Rules

- Prefer a local `setup()` function returning the unit and its mocks over large `beforeEach` blocks; it makes each test's inputs explicit.
- `TestBed.configureTestingModule({ imports: [StandaloneComponent], providers: [...] })`. Never `declarations`, never `CommonModule`.
- Override only what you need: `{ provide: UsersApi, useValue: usersApiMock }` with a `Mocked<Pick<UsersApi, 'getUsers' | 'deleteUser'>>`.
- Global providers needed by most specs (e.g. the Transloco testing provider) go in `src/test-providers.ts`, not repeated in every spec. Zoneless is already the TestBed default; don't add zone or animation-module providers.
- Reset state: `vi.restoreAllMocks()`/`vi.useRealTimers()` in `afterEach` when a test changed them; prefer `restoreMocks: true` in the Vitest config.

## Async and Change Detection (Zoneless)

- **No `fakeAsync`, `tick`, `flush`, `waitForAsync`.** They require zone.js.
- After changing state that the template reads: `await fixture.whenStable()` (preferred) or `fixture.detectChanges()` for purely synchronous updates.
- Effects and resource requests are scheduled: call `TestBed.tick()` to run them synchronously before asserting or before `httpTesting.expectOne(...)`.
- Timers: `vi.useFakeTimers()` → `await vi.advanceTimersByTimeAsync(ms)` (or `vi.runAllTimersAsync()`) → `await fixture.whenStable()`; restore with `vi.useRealTimers()`.
- Promises: `await` the method under test or `await fixture.whenStable()`; never `setTimeout` to wait.
- Observables: subscribe and collect, or `firstValueFrom`; marble tests with RxJS `TestScheduler` for complex operator chains.

## Services and Data

- API clients: `provideHttpClient()` + `provideHttpClientTesting()`; assert method, URL, params, body; `flush()` a typed response; `httpTesting.verify()` in `afterEach`.
- Error paths: `req.flush(problem, { status: 404, statusText: 'Not Found' })` or `req.error(new ProgressEvent('error'))`; assert the mapped `AppError`, not the raw `HttpErrorResponse`.
- Stores with `httpResource`/`rxResource`: mock the `*Api` (unit) or use `HttpTestingController` (integration). Pattern: create → `TestBed.tick()` → flush → `await TestBed.inject(ApplicationRef).whenStable()` → assert `value()`, `status()`, `error()`.
- Test `computed`s and intents through the public read-only signals.
- Route-scoped services (`@Service({ autoProvided: false })`) must be added to `providers` explicitly in the test.

## Components

- Signal inputs: `fixture.componentRef.setInput('user', aUser())`; never assign to the input property.
- Outputs: subscribe in the test (`component.saved.subscribe(spy)`) or assert through the parent host.
- `model()` inputs: set with `setInput`, read with the signal, and assert the `…Change` output when the component updates it.
- Query the DOM by role, label or text intent (`getByRole`-like helpers, `[data-testid]` as fallback); use Material/CDK **harnesses** for Material components (`MatButtonHarness`, `MatInputHarness`, `MatTableHarness`, `MatDialogHarness`).
- Test what the user sees: rendered text (translated), disabled/enabled state, emitted outputs, navigation, calls to store intents.
- Presentational components: no `HttpTestingController`, no store; inputs in, outputs out.
- Routed pages: `RouterTestingHarness.create()` + `harness.navigateByUrl('/users/42', UserDetailPage)` exercises route-input binding and guards.
- `@defer` blocks: `fixture.getDeferBlocks()` and `deferBlock.render(DeferBlockState.Complete)`.
- Accessibility smoke: assert accessible names/roles in unit tests; full axe scans run in Playwright.

## Signal Forms

- Test schemas without a component: `TestBed.runInInjectionContext(() => form(signal(aUserForm()), userSchema))`; set values via `userForm.email().value.set('x')`; assert `userForm.email().errors()` contains `{ kind: 'email' }`, `valid()`, `pending()` for async validators.
- Components: set values through the DOM (`input.value = …; input.dispatchEvent(new Event('input'))`) or harnesses, then `await fixture.whenStable()`; assert submit calls the store intent only when valid and that errors render after touch.
- Async validators (`validateHttp`/`validateAsync`): `TestBed.tick()` then flush the request; debounced validators need fake timers.

## Guards, Resolvers and Interceptors

- Functional guards/resolvers: `TestBed.runInInjectionContext(() => authGuard(route, state))`; assert `true`, `UrlTree` (`router.serializeUrl(result)`), or `RedirectCommand`. For `CanMatchFn` pass `(route, segments, currentSnapshot)`.
- Guard factories (`roleGuard('admin')`): test allowed, denied and unauthenticated cases.
- Interceptors: `provideHttpClient(withInterceptors([apiErrorInterceptor]))` + `provideHttpClientTesting()`; perform a request with `HttpClient`, flush success/error, assert headers added, errors mapped, side effects (toast, redirect) via mocked facades.

## Dialogs and Overlays

- Dialog component: provide `MAT_DIALOG_DATA` and a `Mocked<MatDialogRef<…>>`; assert `close(result)`.
- Caller: mock `MatDialog.open` to return `{ afterClosed: () => of(result) }` (unit), or open the real dialog and drive it with `MatDialogHarness` (integration).
- Snackbars/toasts: assert through the `ToastNotifier` facade mock, not Material internals.

## i18n (Transloco)

- Use the shared testing provider (`src/testing/transloco-testing.ts`) that loads the real `public/i18n/en.json` (and scopes), so missing keys fail tests. Assert visible text in the default language.
- Don't mock the `transloco` pipe or `translate()`; that hides missing keys.

## Platform Code (Capacitor)

- Features use ports (`SecureStorage`, `NetworkStatus`); tests provide fakes for the port.
- Adapter specs override the token that supplies the plugin object (`{ provide: NETWORK_PLUGIN, useValue: networkMock }`); adapters never import the plugin in a way that only `vi.mock` could replace.

## Coverage and Reporting

| Metric | Minimum (new code and global) |
|---|---|
| Statements | 80 % |
| Branches | 70 % |
| Functions | 80 % |
| Lines | 80 % |

- Enforce thresholds in the test target (`coverageThresholds`) or `vitest-base.config.mts` so CI fails below them.
- Exclude from coverage: `main.ts`, `*.routes.ts`, `*.models.ts`, `src/testing/**`, `src/environments/**`, generated API types.
- Reporters in CI: `lcov` (SonarQube `sonar.javascript.lcov.reportPaths=coverage/<app>/lcov.info`), JUnit (pipeline test tab), `vitest-sonar-reporter` (`sonar.testExecutionReportPaths`).
- Coverage is a floor, not a goal; meaningful assertions matter more than percentage.

## Forbidden

- `fakeAsync`, `tick`, `flush`, `waitForAsync`, `zone.js` imports in new specs.
- Jest/Jasmine APIs (`jest.fn`, `jasmine.createSpyObj`, `spyOn` global) in Vitest suites.
- `vi.mock`, `vi.doMock`, `vi.hoisted` (rejected by the Angular unit-test builder); use DI substitution.
- Testing private members (`component['#x']`, `as any` access) or `protected` members via casts when the DOM can show the result.
- Assigning to signal inputs directly or calling `ngOnInit` manually to "set up" state.
- `setTimeout`/`sleep` to wait; real HTTP; real timers for debounce tests.
- Snapshot tests of whole component templates.
- Shared mutable state between tests; test order dependencies; `it.only`/`describe.only` committed.
- Tests without `// Arrange`, `// Act`, `// Assert`.

## Legacy Suites

Existing Jest (`jest-preset-angular`) or Karma/Jasmine suites stay until migrated. Migrate with the CLI schematics (`ng g @schematics/angular:refactor-jasmine-vitest`, with the `--fake-async` option for `fakeAsync` specs) and replace zone-based helpers with the async rules above. Don't mix runners in one project.
