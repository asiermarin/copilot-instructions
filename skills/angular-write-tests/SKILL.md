---
name: angular-write-tests
description: 'Write or fix Angular 22 unit and integration tests with Vitest through the Angular CLI unit-test builder (zoneless TestBed): API clients with HttpTestingController, stores with rxResource/httpResource, components with signal inputs and component harnesses, routed pages with RouterTestingHarness, Signal Forms schemas and pages, functional guards, resolvers and interceptors, dialogs, timers with vi fake timers, Transloco, coverage thresholds and Sonar/JUnit reports. USE FOR: add unit tests, write a spec, test this component/service/store/guard/dialog, regression test for a bug, raise coverage, fix a failing spec, migrate a Jest/Jasmine spec. DO NOT USE FOR: browser E2E (use angular-e2e-playwright), .NET tests (use dotnet-write-tests).'
argument-hint: 'File/class to test (api | store | component | page | form | guard | interceptor | dialog | pipe | mapper) and the scenario or bug to cover'
---

# Write Angular Tests

Follow [angular-testing.instructions.md](../../instructions/angular-testing.instructions.md). This skill picks the template for the unit under test and drives the procedure.

## 1. Choose the Template

| Unit under test | Reference |
|---|---|
| API client (`HttpClient`), store (`rxResource`/`httpResource`), facade/wrapper service | [service-tests.md](./references/service-tests.md) |
| Presentational component, page, routed page, Signal Forms schema and page | [component-tests.md](./references/component-tests.md) |
| Pure function, mapper, pipe | Plain Vitest, no TestBed ([component-tests.md](./references/component-tests.md#pure-functions-mappers-and-pipes)) |
| Functional guard, resolver, interceptor | [guard-interceptor-tests.md](./references/guard-interceptor-tests.md) |
| Dialog component, flows that open dialogs, debounce/timers, `@defer` | [dialog-async-tests.md](./references/dialog-async-tests.md) |
| Coverage gaps, thresholds, reporters, migrating Jest/Jasmine specs | [coverage.md](./references/coverage.md) |

## 2. Procedure

1. Read the unit under test and the closest existing spec (same folder or a sibling feature). Reuse its builders from `src/testing/`.
2. List the scenarios before writing code:
   - happy path;
   - each validation, guard or role decision (allowed and denied);
   - empty results and missing optional data;
   - HTTP error path (mapped `AppError`, form kept, no duplicate toast);
   - loading state;
   - boundaries (first/last page, max length);
   - side effects: toast, navigation, dialog, emitted output, store intent, `reload()`;
   - for bug fixes, the regression scenario.
3. Create or extend `<file>.spec.ts` next to the source: `describe(Class.name)` → `describe('method')` → `it('should <result> when <scenario>')`.
4. Build the unit in a local `setup()` function that returns the unit, the fixture and typed mocks (`Mocked<Pick<T, ...>>` of `vi.fn()`), substituted through `TestBed` providers. **Never `vi.mock`**; the Angular unit-test builder rejects it.
5. Write each test with `// Arrange`, `// Act`, `// Assert` comments. Assert behavior (rendered DOM, public signals, calls with exact arguments), not implementation details.
6. Run the spec and make it pass:

   ```powershell
   npx ng test --no-watch --include src/app/features/assets/data/assets-store.spec.ts
   ```

   For a bug fix, confirm the regression test fails without the fix.
7. Run the full suite with coverage (`npm run test:ci`) and check the thresholds.

## 3. Async Cheat Sheet (Zoneless)

| Need | Use |
|---|---|
| Run effects and start resource requests | `TestBed.tick()` |
| Wait for rendering, promises and pending tasks | `await fixture.whenStable()` (or `await TestBed.inject(ApplicationRef).whenStable()` without a fixture) |
| Purely synchronous template refresh | `fixture.detectChanges()` |
| Debounce, `setTimeout`, intervals | `vi.useFakeTimers()` → `await vi.advanceTimersByTimeAsync(ms)` → `await fixture.whenStable()` → `vi.useRealTimers()` |
| Observable result | `await firstValueFrom(obs$)` or collect emissions in an array |

`fakeAsync`, `tick`, `flush` and `waitForAsync` need zone.js and are forbidden.

## 4. Done When

- [ ] Every listed scenario has a test; tests are order-independent.
- [ ] Names follow `should … when …`; every test has AAA comments.
- [ ] No `any`, no `it.only`/`describe.only`/`it.skip`, no real timers or `setTimeout`, no real HTTP, no `vi.mock`.
- [ ] `httpTesting.verify()` in `afterEach` wherever `HttpTestingController` is used.
- [ ] Visible text is asserted through the real Transloco testing provider, not a mocked pipe.
- [ ] `npm run test:ci` passes with the configured coverage thresholds.
