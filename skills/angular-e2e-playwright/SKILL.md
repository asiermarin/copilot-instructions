---
name: angular-e2e-playwright
description: 'Add or fix end-to-end browser tests for Angular 22 apps with Playwright: e2e/ layout, role-based locators, Page Objects and fixtures, OIDC sign-in via setup project, API and config mocking, @mocked/@smoke suites, axe WCAG 2.2 AA gate, visual, i18n and mobile viewports, CI sharding. USE FOR: set up Playwright, write an E2E test for a user journey, E2E auth setup, mock the API in E2E, accessibility scan, fix a flaky E2E test, run E2E in Azure DevOps or GitHub Actions. DO NOT USE FOR: component/service/guard unit tests (use angular-write-tests), .NET API feature tests (use dotnet-write-tests), native Capacitor shell tests on devices.'
argument-hint: 'User journey to cover (e.g. users list + create), suite (@mocked | @smoke) and target (local dev server | deployed URL)'
---

# Angular E2E Tests with Playwright

Follow the `typescript-angular` (accessibility, test hooks) and `angular-architecture` (routes, runtime config, auth) instructions. Templates: [config-and-fixtures.md](./references/config-and-fixtures.md) (config, auth setup, fixtures, page objects, mocks, specs) and [ci.md](./references/ci.md) (pipelines, sharding, secrets).

## 1. Scope: E2E or Unit

- E2E sits at the top of the pyramid: **few, critical user journeys** in a real browser (sign-in, main CRUD flow per feature, role access, language switch). One test per journey, not per permutation.
- Logic stays in Vitest unit tests (validation, mappers, stores, guards, interceptors). If a scenario can be proven without a browser, it is not an E2E test.

## 2. Inputs

- Journey and the routes involved (`/users`, `/users/new`, `/users/:id`, `/users/:id/edit`).
- Suite: `@mocked` (PR gate) or `@smoke` (post-deploy), see 4.4.
- Roles needed and their test accounts (environment variable names, never values).
- Data the test creates and how it is cleaned up (smoke only).

## 3. Setup (once per repository)

```powershell
npm init playwright@latest          # TypeScript, tests folder e2e
npm i -D @playwright/test @axe-core/playwright @types/node
npx playwright install --with-deps  # local browsers; CI uses the Playwright container image
```

```
playwright.config.ts                 repo root
e2e/
├── tsconfig.json                    separate from the app; type-checks e2e only
├── auth/                            auth-state.ts (state file paths), auth.setup.ts (setup project)
├── fixtures/                        test.ts (test.extend: page objects, makeAxeBuilder, config override)
├── mocks/                           config.mock.ts, users.mock.ts, hars/*.har
├── pages/<feature>/                 page objects: user-list.po.ts → UserListPo
└── tests/<feature>/                 *.spec.ts (mocked), *.smoke.spec.ts (smoke)
playwright/.auth/                    generated storage state (gitignored, contains tokens)
```

- Keep `e2e/` outside `src/` so the app build and the Vitest unit-test runner never pick it up.
- Add to `.gitignore`: `playwright/.auth/`, `test-results/`, `playwright-report/`, `blob-report/`.
- Scripts: `"e2e": "playwright test"`, `"e2e:mocked": "playwright test --grep @mocked"`, `"e2e:smoke": "playwright test --grep @smoke"`, `"e2e:typecheck": "tsc -p e2e/tsconfig.json"`. Playwright transpiles without type-checking, so CI runs `e2e:typecheck`.

## 4. Rules

### 4.1 Locators and Assertions

- Locate like a user: `getByRole` (with `name`) → `getByLabel` → `getByText`. `getByTestId` only when role/label is ambiguous (same policy as the app's `data-testid`).
- No CSS/XPath chains, no Material internal classes (`.mat-mdc-*`), no `nth()` on unstable lists. Narrow with `filter({ hasText })` or `filter({ has })`.
- Web-first assertions only: `await expect(locator).toBeVisible()`, `toHaveText`, `toHaveCount`, `toHaveURL`. Never `expect(await locator.isVisible()).toBe(true)`.
- No `page.waitForTimeout`, no `waitForLoadState('networkidle')`, no `{ force: true }`. Wait on a visible outcome; use `page.waitForResponse` only when the response itself is the outcome.

### 4.2 Isolation and Naming

- Every test is independent and parallel-safe (`fullyParallel: true`): it seeds its own mocks or creates its own data with a unique name (`e2e-<uuid>`). No ordering, no shared mutable state.
- Names: `test('should <outcome> when <situation>')`, grouped with `test.describe('<Feature>', { tag: '@mocked' }, …)`.
- Mandatory `// Arrange`, `// Act`, `// Assert` comments in every test.

### 4.3 Page Objects and Fixtures

- One page object per routed screen in `e2e/pages/<feature>/`, named `<Screen>Po` in `<screen>.po.ts` (`UserListPo`, `UserEditPo`). The suffix avoids clashing with the app's component classes (`UserListPage`) in search and auto-import.
- Page objects expose locators and intent methods (`goto()`, `fill()`, `save()`); assertions stay in specs, except `goto()` waiting for the page heading.
- Specs import `test`/`expect` from `e2e/fixtures/test.ts`, never from `@playwright/test`. Page objects, `makeAxeBuilder` and the config override are `test.extend` fixtures.

### 4.4 Suites, Mocking and Runtime Config

| Suite | Tag | Backend | Identity | Runs | Projects |
|---|---|---|---|---|---|
| Mocked | `@mocked` | `page.route` / `routeFromHAR` | test IdP via `config.json` override | every PR (gate) | chromium, mobile-chrome |
| Smoke | `@smoke` | real test/staging environment | real IdP, dedicated test users | after each deployment, nightly | all projects |

- Mock the API with `page.route('**/api/v1/users**', …)` + `route.fulfill({ json })` **before** navigation; never route patterns that match SPA routes (`**/users**`). HAR files (`routeFromHAR`) suit large read-only payloads; scrub tokens and personal data.
- Override runtime configuration by routing `**/config.json` (OIDC authority, feature flags via `test.use({ configOverrides })`); never edit `public/config.json` for tests.

### 4.5 Authentication

- A `setup` project (`e2e/auth/auth.setup.ts`) signs in once through the real login page and saves `storageState` to `playwright/.auth/<role>.json`; browser projects declare `dependencies: ['setup']` and use that state.
- `storageState` covers cookies, localStorage and IndexedDB, **not sessionStorage**. `angular-auth-oidc-client` keeps tokens in sessionStorage by default, so the setup also snapshots sessionStorage and the `context` fixture restores it with `addInitScript`.
- Credentials come from environment variables mapped from pipeline secrets; dedicated test users without interactive MFA.
- PR builds point `auth.authority` (via the `config.json` override) to a test IdP: an OSS mock IdP container (e.g. `mock-oauth2-server`) or a dedicated Keycloak test realm. Stubbing the whole OIDC flow with `page.route` is a last resort (signature, issuer, nonce and expiry are validated).
- One state file per role (`test.use({ storageState })`); signed-out tests use `{ cookies: [], origins: [] }`.

### 4.6 Accessibility (hard gate)

- Each journey scans its main screens and opened dialogs with `makeAxeBuilder()` (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`) and asserts `expect(results.violations).toEqual([])`.
- Scan after the state is reached (await a web-first assertion first). Suppress only with `disableRules`/`exclude` plus a tracked issue; never shrink the tag set. Automated scans do not replace manual keyboard and screen reader checks.

### 4.7 Visual Comparisons

- `toHaveScreenshot` only for stable, data-independent components (shell, empty states, theming), tagged `@visual`, chromium only. Mask dynamic content (`mask: [...]`).
- Baselines are generated on Linux inside the pinned Playwright container used in CI ([ci.md](./references/ci.md#visual-baselines)), never on developer machines.

### 4.8 i18n and Mobile

- Assert texts in the default language (`locale: 'en-US'` in config). One test per app switches language and checks a translated heading and `<html lang>`.
- Projects `mobile-chrome` (`Pixel 7`) and `mobile-safari` (`iPhone 15`) cover the responsive web layer that Capacitor packages. Mobile-only behavior is tagged `@mobile` and skipped when `!isMobile`.
- The native shell (plugins, deep links, back button, store builds) needs device tests (Appium, Maestro); out of scope.

### 4.9 Diagnostics and Flakiness

- `trace: 'on-first-retry'`, `screenshot: 'only-on-failure'`, `video: 'retain-on-failure'`; reporters `html` + `junit` (`test-results/junit.xml`), plus `blob` when sharded.
- `retries: 2` in CI only, `0` locally; `forbidOnly` and a `globalTimeout` in CI.
- A test that passes only on retry is flaky: open the trace and fix the cause (missing web-first wait, shared data, animation, time zone). Quarantine with `test.fixme()` plus a tracked issue; never raise retries or timeouts to hide it.
- Prove a new or fixed test with `npx playwright test <file> --repeat-each=10`.

## 5. Procedure

1. Read the routes, templates and i18n files of the journey; note roles and accessible names.
2. List the scenarios and keep only those that need a browser (section 1). Decide the suite of each.
3. Add or extend page objects, mocks and fixtures; reuse existing ones.
4. Write the spec with tags, `should … when …` names and AAA comments.
5. Run locally:

   ```powershell
   npx playwright test e2e/tests/users --project=chromium
   npx playwright test --ui      # debug; run the setup project first when the session expired
   ```

6. Run `--repeat-each=10` on new tests and `npm run e2e:typecheck`, then wire CI with [ci.md](./references/ci.md).

## 6. Verify

- [ ] Only critical journeys; validation and logic are covered by Vitest unit tests.
- [ ] Locators by role/label/text; no CSS/XPath chains, no `waitForTimeout`, no `force`.
- [ ] Every test is tagged `@mocked` or `@smoke`, named `should … when …`, has AAA comments and owns its data.
- [ ] Specs import from `e2e/fixtures/test.ts`; page objects follow `<Screen>Po`.
- [ ] Auth via setup project; no credentials, tokens or `playwright/.auth` in the repository.
- [ ] axe scan with WCAG 2.2 AA tags passes on each screen of the journey.
- [ ] Screenshots only for stable components, Linux baselines from the CI container.
- [ ] `--repeat-each=10` and typecheck pass locally; the PR gate is green in CI.
