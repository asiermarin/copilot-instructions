# Coverage, Reports and Migration

## Where Coverage Is Configured

Coverage options live in `angular.json`, under the `test` target of the `@angular/build:unit-test` builder. Vitest options that the builder doesn't expose go in `vitest-base.config.mts`, referenced by `runnerConfig`.

```json
"test": {
  "builder": "@angular/build:unit-test",
  "options": {
    "providersFile": "src/test-providers.ts",
    "runnerConfig": "vitest-base.config.mts",
    "coverageReporters": ["lcov", "text-summary"],
    "coverageExclude": ["src/main.ts", "src/**/*.routes.ts", "src/**/*.models.ts", "src/testing/**", "src/environments/**"],
    "coverageThresholds": { "statements": 80, "branches": 70, "functions": 80, "lines": 80 }
  }
}
```

```ts
// vitest-base.config.mts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    restoreMocks: true,
    reporters: ['default', 'junit', ['vitest-sonar-reporter', { outputFile: 'reports/sonar-report.xml' }]],
    outputFile: { junit: 'reports/junit.xml' },
  },
});
```

Required dev dependencies: `vitest`, `jsdom`, `@vitest/coverage-v8`, `vitest-sonar-reporter`. Commands:

```powershell
npm test                 # ng test, watch mode
npm run test:ci          # ng test --no-watch --no-progress --coverage
npx ng test --no-watch --coverage --include src/app/features/assets/**   # one feature
```

Coverage output: `coverage/<app>/lcov.info` and the text summary on the console. The build fails when a threshold isn't met.

## Thresholds

| Metric | Minimum |
|---|---|
| Statements | 80 % |
| Branches | 70 % |
| Functions | 80 % |
| Lines | 80 % |

The same values apply to new code in the SonarQube quality gate. Don't lower a threshold to make a build pass. Add the missing tests, or exclude a file only when it has no logic (routes, models, generated types).

## Closing Coverage Gaps

1. Run `npm run test:ci` and open `coverage/<app>/index.html` (if `html` is added to `coverageReporters` locally) or read the text summary.
2. For each file below threshold, list the uncovered branches: `@if`/`@else` in templates, error paths, empty states, role checks, `??` fallbacks.
3. Add scenario tests for **behavior** behind those branches. Don't write tests that call code without asserting a result.
4. Typical gaps and their fixes:

   | Gap | Test to add |
   |---|---|
   | Resource error branch | Store/page with a failing API (`throwError`) → assert `status() === 'error'` and the error UI |
   | Empty state | Store with `items: []` → assert `app-empty-state` |
   | Role-hidden actions | `hasRole` → `false` → assert buttons absent |
   | Form invalid path | Submit empty → store intent not called, first field focused |
   | Interceptor statuses | `it.each` over status codes |
   | Defer placeholder/error | `deferBlock.render(DeferBlockState.Error)` |

## CI and SonarQube

```yaml
- script: npm ci
  displayName: Install
- script: npm run lint
  displayName: Lint
- script: npm run test:ci
  displayName: Unit tests
- task: PublishTestResults@2
  condition: succeededOrFailed()
  inputs:
    testResultsFormat: JUnit
    testResultsFiles: reports/junit.xml
- task: PublishCodeCoverageResults@2
  condition: succeededOrFailed()
  inputs:
    summaryFileLocation: coverage/**/lcov.info
```

`sonar-project.properties`:

```properties
sonar.sources=src
sonar.tests=src
sonar.test.inclusions=src/**/*.spec.ts
sonar.exclusions=src/**/*.spec.ts,src/testing/**,src/environments/**
sonar.javascript.lcov.reportPaths=coverage/<app>/lcov.info
sonar.testExecutionReportPaths=reports/sonar-report.xml
```

Replace `<app>` with the project name from `angular.json`. In other CI systems, use the equivalent publish steps with the same files.

## Migrating Jest or Jasmine Specs

1. Switch the `test` target to `@angular/build:unit-test`, then remove `jest.config.*`, `setup-jest.ts`, `jest-preset-angular`, `karma.conf.js` and the `@types/jasmine`/`@types/jest` dependencies.
2. Convert Jasmine syntax with the schematic: `ng g @schematics/angular:refactor-jasmine-vitest`. Add `--fake-async` when the specs use `fakeAsync`. Review the output; it doesn't fix every case.
3. Replace API by API:

   | Old | New |
   |---|---|
   | `jest.fn()`, `jasmine.createSpy()` | `vi.fn()` |
   | `jest.spyOn`, `spyOn` | `vi.spyOn` |
   | `jest.Mocked<T>`, `jasmine.SpyObj<T>` | `Mocked<T>` from `vitest` |
   | `and.returnValue(x)` | `mockReturnValue(x)` |
   | `jest.mock('module')` | DI substitution or an injection token (`vi.mock` is not supported) |
   | `fakeAsync` + `tick(ms)` | `vi.useFakeTimers()` + `await vi.advanceTimersByTimeAsync(ms)` |
   | `flush()` / `flushMicrotasks()` | `await fixture.whenStable()` / `await vi.runAllTimersAsync()` |
   | `waitForAsync` | `async` test + `await` |
   | `TestBed.flushEffects()` | `TestBed.tick()` |
   | `fixture.componentInstance.input = x` | `fixture.componentRef.setInput('input', x)` |
   | `NoopAnimationsModule` | remove |
   | Mocked `TranslateService`/pipe | Real Transloco testing provider |

4. Run the suite, fix failures, then delete the old runner configuration in the same pull request. Don't keep two runners.
