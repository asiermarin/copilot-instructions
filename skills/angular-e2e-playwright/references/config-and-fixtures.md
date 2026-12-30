# Config and Fixtures

Reference implementation for the `users` feature (`/users`, `/users/new`). Adapt labels to the app's default-language translations. All environment variables are read with bracket notation (`process.env['X']`) to satisfy Angular's `noPropertyAccessFromIndexSignature`.

| Variable | Used by | Purpose |
|---|---|---|
| `E2E_BASE_URL` | config | Deployed URL; when unset, the local dev server is started |
| `E2E_SERVER_COMMAND` | config | Optional override of the local server command |
| `E2E_OIDC_AUTHORITY` | config override | Test IdP authority for the mocked suite |
| `E2E_ADMIN_USER`, `E2E_ADMIN_PASSWORD` | auth setup | Test user credentials (pipeline secrets) |
| `E2E_BLOB_REPORT` | config | Adds the `blob` reporter for sharded runs |

## playwright.config.ts

```ts
import { defineConfig, devices, type ReporterDescription } from '@playwright/test';
import { ADMIN_STATE } from './e2e/auth/auth-state';

const isCi = !!process.env['CI'];
const deployedUrl = process.env['E2E_BASE_URL'];
const localUrl = 'http://localhost:4200';

const reporter: ReporterDescription[] = [
  ['html', { open: 'never' }],
  ['junit', { outputFile: 'test-results/junit.xml' }],
];
if (process.env['E2E_BLOB_REPORT']) {
  reporter.push(['blob']);
}

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 2 : 0,
  workers: isCi ? 1 : undefined,
  globalTimeout: isCi ? 30 * 60 * 1000 : undefined,
  reporter,
  use: {
    baseURL: deployedUrl ?? localUrl,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    locale: 'en-US',
    timezoneId: 'UTC',
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'], storageState: ADMIN_STATE }, dependencies: ['setup'] },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], storageState: ADMIN_STATE }, dependencies: ['setup'] },
    { name: 'webkit', use: { ...devices['Desktop Safari'], storageState: ADMIN_STATE }, dependencies: ['setup'] },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'], storageState: ADMIN_STATE }, dependencies: ['setup'] },
    { name: 'mobile-safari', use: { ...devices['iPhone 15'], storageState: ADMIN_STATE }, dependencies: ['setup'] },
  ],
  webServer: deployedUrl
    ? undefined
    : {
        command: process.env['E2E_SERVER_COMMAND'] ?? 'npm run start -- --port 4200',
        url: localUrl,
        reuseExistingServer: !isCi,
        timeout: 120_000,
      },
});
```

- `workers: 1` in CI follows the Playwright recommendation; scale with sharding ([ci.md](./ci.md)) or raise workers on large self-hosted agents.
- `--grep` and `--shard` select the primary tests; the `setup` dependency always runs.
- In CI the PR gate may serve the production build instead of `ng serve` through `E2E_SERVER_COMMAND` (any static server with SPA fallback to `index.html`).

## e2e/tsconfig.json

```json
{
  "extends": "../tsconfig.json",
  "compilerOptions": {
    "noEmit": true,
    "esModuleInterop": true,
    "types": ["node"]
  },
  "include": ["**/*.ts", "../playwright.config.ts"]
}
```

It inherits the app's strict options; `include` overrides the inherited file list so only E2E code and the config are type-checked.

## e2e/auth/auth-state.ts

```ts
export const AUTH_DIR = 'playwright/.auth';
export const ADMIN_STATE = `${AUTH_DIR}/admin.json`;

export function sessionFileFor(stateFile: string): string {
  return stateFile.replace(/\.json$/, '.session.json');
}

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Environment variable '${name}' is required for E2E tests.`);
  }
  return value;
}
```

## e2e/auth/auth.setup.ts

```ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect, test as setup } from '../fixtures/test';
import { ADMIN_STATE, requiredEnv, sessionFileFor } from './auth-state';

setup('should store the admin session when the admin signs in', async ({ page }) => {
  // Arrange
  const username = requiredEnv('E2E_ADMIN_USER');
  const password = requiredEnv('E2E_ADMIN_PASSWORD');

  // Act
  await page.goto('/');
  // Labels belong to the IdP login page; adapt them to the IdP in use.
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // Assert
  await expect(page).toHaveURL(/\/users$/);
  mkdirSync(dirname(ADMIN_STATE), { recursive: true });
  await page.context().storageState({ path: ADMIN_STATE });
  const sessionStorageSnapshot = await page.evaluate(() => JSON.stringify(sessionStorage));
  writeFileSync(sessionFileFor(ADMIN_STATE), sessionStorageSnapshot, 'utf-8');
});
```

- The setup imports the shared fixtures so the `config.json` override (test IdP authority) also applies to sign-in.
- It asserts on the URL, not on API data, because the mocked suite has no backend.

## e2e/mocks/config.mock.ts

```ts
import type { Page } from '@playwright/test';

export interface RuntimeConfigOverrides {
  readonly apiBaseUrl?: string;
  readonly auth?: { readonly authority?: string; readonly clientId?: string };
  readonly features?: Readonly<Record<string, boolean>>;
}

type JsonObject = Record<string, unknown>;

export function runtimeConfigOverridesFromEnv(): RuntimeConfigOverrides {
  const authority = process.env['E2E_OIDC_AUTHORITY'];
  return authority ? { auth: { authority } } : {};
}

export async function routeRuntimeConfig(page: Page, overrides: RuntimeConfigOverrides): Promise<void> {
  if (Object.keys(overrides).length === 0) {
    return;
  }

  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as JsonObject;
    await route.fulfill({ response, json: deepMerge(config, overrides) });
  });
}

function deepMerge(target: JsonObject, source: object): JsonObject {
  const result: JsonObject = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const current = result[key];
    result[key] = isJsonObject(current) && isJsonObject(value) ? deepMerge(current, value) : value;
  }
  return result;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
```

## e2e/mocks/users.mock.ts

```ts
import type { Page, Route } from '@playwright/test';

export interface UserDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: string;
}

export interface UsersApiMock {
  readonly users: UserDto[];
  failNextWrite(status: number): void;
}

export function aUser(overrides: Partial<UserDto> = {}): UserDto {
  return { id: crypto.randomUUID(), name: 'Ada Lovelace', email: 'ada@example.test', role: 'admin', ...overrides };
}

export async function mockUsersApi(page: Page, seed: readonly UserDto[] = []): Promise<UsersApiMock> {
  const users = [...seed];
  let nextWriteStatus: number | undefined;

  await page.route('**/api/v1/users**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const id = url.pathname.split('/users/')[1];

    if (request.method() === 'GET' && !id) {
      const pageNumber = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
      const items = users.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);
      return route.fulfill({ json: { items, totalCount: users.length } });
    }

    if (request.method() === 'GET') {
      const user = users.find((candidate) => candidate.id === id);
      return user ? route.fulfill({ json: user }) : fulfillProblem(route, 404);
    }

    if (request.method() === 'POST') {
      if (nextWriteStatus) {
        const status = nextWriteStatus;
        nextWriteStatus = undefined;
        return fulfillProblem(route, status);
      }
      const created: UserDto = { ...(request.postDataJSON() as Omit<UserDto, 'id'>), id: crypto.randomUUID() };
      users.push(created);
      return route.fulfill({ status: 201, json: created });
    }

    return route.fallback();
  });

  return {
    users,
    failNextWrite: (status) => {
      nextWriteStatus = status;
    },
  };
}

function fulfillProblem(route: Route, status: number): Promise<void> {
  return route.fulfill({
    status,
    contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title: 'Request failed', status }),
  });
}
```

HAR alternative for large read-only payloads (record with `update: true` against a test environment, scrub tokens and personal data, then commit):

```ts
await page.routeFromHAR('e2e/mocks/hars/users-list.har', { url: '**/api/v1/**', update: false });
```

## Page Objects

Convention: `<Screen>Po` in `e2e/pages/<feature>/<screen>.po.ts`. The app names its routed component `UserListPage` (`user-list-page.ts`); the E2E class is `UserListPo` (`user-list.po.ts`), so search results and auto-imports never mix test code with app code.

### e2e/pages/users/user-list.po.ts

```ts
import { expect, type Locator, type Page } from '@playwright/test';

export class UserListPo {
  readonly page: Page;
  readonly heading: Locator;
  readonly newUserLink: Locator;
  readonly searchBox: Locator;
  readonly rows: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.getByRole('heading', { name: 'Users', level: 1 });
    this.newUserLink = page.getByRole('link', { name: 'New user' });
    this.searchBox = page.getByRole('searchbox', { name: 'Search users' });
    this.rows = page.getByRole('row').filter({ has: page.getByRole('cell') });
  }

  async goto(): Promise<void> {
    await this.page.goto('/users');
    await expect(this.heading).toBeVisible();
  }

  async search(text: string): Promise<void> {
    await this.searchBox.fill(text);
  }

  rowFor(name: string): Locator {
    return this.rows.filter({ hasText: name });
  }
}
```

### e2e/pages/users/user-edit.po.ts

```ts
import { expect, type Locator, type Page } from '@playwright/test';

export interface UserFormInput {
  readonly name: string;
  readonly email: string;
  readonly roleLabel: string;
}

export class UserEditPo {
  readonly page: Page;
  readonly nameInput: Locator;
  readonly emailInput: Locator;
  readonly roleSelect: Locator;
  readonly saveButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.nameInput = page.getByRole('textbox', { name: 'Name' });
    this.emailInput = page.getByRole('textbox', { name: 'Email' });
    this.roleSelect = page.getByRole('combobox', { name: 'Role' });
    this.saveButton = page.getByRole('button', { name: 'Save' });
  }

  async gotoNew(): Promise<void> {
    await this.page.goto('/users/new');
    await expect(this.page.getByRole('heading', { name: 'New user', level: 1 })).toBeVisible();
  }

  async fill(input: UserFormInput): Promise<void> {
    await this.nameInput.fill(input.name);
    await this.emailInput.fill(input.email);
    await this.roleSelect.click();
    await this.page.getByRole('option', { name: input.roleLabel }).click();
  }

  async save(): Promise<void> {
    await this.saveButton.click();
  }
}
```

## e2e/fixtures/test.ts

```ts
import { existsSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test as base } from '@playwright/test';
import { sessionFileFor } from '../auth/auth-state';
import { routeRuntimeConfig, runtimeConfigOverridesFromEnv, type RuntimeConfigOverrides } from '../mocks/config.mock';
import { UserEditPo } from '../pages/users/user-edit.po';
import { UserListPo } from '../pages/users/user-list.po';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface E2eOptions {
  configOverrides: RuntimeConfigOverrides;
}

interface E2eFixtures {
  runtimeConfig: void;
  makeAxeBuilder: () => AxeBuilder;
  userListPo: UserListPo;
  userEditPo: UserEditPo;
}

export const test = base.extend<E2eOptions & E2eFixtures>({
  configOverrides: [runtimeConfigOverridesFromEnv(), { option: true }],

  // storageState does not include sessionStorage, where the OIDC client keeps its tokens by default.
  context: async ({ context, storageState, baseURL }, use) => {
    const sessionFile = typeof storageState === 'string' ? sessionFileFor(storageState) : undefined;
    if (sessionFile && baseURL && existsSync(sessionFile)) {
      const entries = JSON.parse(readFileSync(sessionFile, 'utf-8')) as Record<string, string>;
      await context.addInitScript(
        ({ origin, snapshot }) => {
          if (window.location.origin !== origin) {
            return;
          }
          for (const [key, value] of Object.entries(snapshot)) {
            if (window.sessionStorage.getItem(key) === null) {
              window.sessionStorage.setItem(key, value);
            }
          }
        },
        { origin: new URL(baseURL).origin, snapshot: entries },
      );
    }
    await use(context);
  },

  runtimeConfig: [
    async ({ page, configOverrides }, use) => {
      await routeRuntimeConfig(page, configOverrides);
      await use();
    },
    { auto: true },
  ],

  makeAxeBuilder: async ({ page }, use) => {
    await use(() => new AxeBuilder({ page }).withTags(WCAG_TAGS));
  },

  userListPo: async ({ page }, use) => {
    await use(new UserListPo(page));
  },

  userEditPo: async ({ page }, use) => {
    await use(new UserEditPo(page));
  },
});

export { expect } from '@playwright/test';
```

- Several roles: add `OPERATOR_STATE` in `auth-state.ts`, a second setup test, and `test.use({ storageState: OPERATOR_STATE })` in the describe; the `context` fixture restores the matching session file.
- Feature flag per describe: `test.use({ configOverrides: { ...runtimeConfigOverridesFromEnv(), features: { bulkImport: true } } })`.

## e2e/tests/users/users.spec.ts (mocked suite)

```ts
import { expect, test } from '../../fixtures/test';
import { aUser, mockUsersApi } from '../../mocks/users.mock';

test.describe('Users', { tag: '@mocked' }, () => {
  test('should list users when the API returns a page', async ({ page, userListPo }) => {
    // Arrange
    await mockUsersApi(page, [aUser({ name: 'Ada Lovelace' }), aUser({ name: 'Alan Turing', email: 'alan@example.test' })]);

    // Act
    await userListPo.goto();

    // Assert
    await expect(userListPo.rows).toHaveCount(2);
    await expect(userListPo.rowFor('Alan Turing')).toBeVisible();
  });

  test('should show the new user in the list when the form is valid', async ({ page, userListPo, userEditPo }) => {
    // Arrange
    const api = await mockUsersApi(page);
    await userEditPo.gotoNew();

    // Act
    await userEditPo.fill({ name: 'Grace Hopper', email: 'grace@example.test', roleLabel: 'Administrator' });
    await userEditPo.save();

    // Assert
    await expect(page.getByText('User created')).toBeVisible();
    await expect(page).toHaveURL(/\/users$/);
    await expect(userListPo.rowFor('Grace Hopper')).toBeVisible();
    expect(api.users).toHaveLength(1);
  });

  test('should keep the form and show an error when the API rejects the user', async ({ page, userEditPo }) => {
    // Arrange
    const api = await mockUsersApi(page);
    api.failNextWrite(409);
    await userEditPo.gotoNew();

    // Act
    await userEditPo.fill({ name: 'Grace Hopper', email: 'grace@example.test', roleLabel: 'Administrator' });
    await userEditPo.save();

    // Assert
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/users\/new$/);
    await expect(userEditPo.nameInput).toHaveValue('Grace Hopper');
  });

  test('should have no WCAG 2.2 AA violations when the users list is shown', async ({ page, userListPo, makeAxeBuilder }, testInfo) => {
    // Arrange
    await mockUsersApi(page, [aUser()]);
    await userListPo.goto();

    // Act
    const results = await makeAxeBuilder().analyze();
    await testInfo.attach('axe-results', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });

    // Assert
    expect(results.violations).toEqual([]);
  });

  test('should translate the page when the user switches to Spanish', async ({ page, userListPo }) => {
    // Arrange
    await mockUsersApi(page);
    await userListPo.goto();

    // Act
    await page.getByRole('button', { name: 'Language' }).click();
    await page.getByRole('menuitem', { name: 'Español' }).click();

    // Assert
    await expect(page.getByRole('heading', { name: 'Usuarios', level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('should open the navigation from the menu button when the viewport is mobile', { tag: '@mobile' }, async ({ page, isMobile, userListPo }) => {
    test.skip(!isMobile, 'Mobile layout only');

    // Arrange
    await mockUsersApi(page);
    await userListPo.goto();

    // Act
    await page.getByRole('button', { name: 'Open navigation' }).click();

    // Assert
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Users' })).toBeVisible();
  });
});
```

Field validation (required, email format) is not repeated here: it belongs to the Signal Forms schema unit tests.

## e2e/tests/users/users.smoke.spec.ts (smoke suite)

```ts
import { expect, test } from '../../fixtures/test';

test.describe('Users smoke', { tag: '@smoke' }, () => {
  test('should find the created user when the backend accepts the request', async ({ userListPo, userEditPo }) => {
    // Arrange
    const name = `e2e-${crypto.randomUUID()}`;
    await userEditPo.gotoNew();

    // Act
    await userEditPo.fill({ name, email: `${name}@example.test`, roleLabel: 'Reader' });
    await userEditPo.save();
    await userListPo.search(name);

    // Assert
    await expect(userListPo.rowFor(name)).toBeVisible();
  });
});
```

- Smoke data uses the `e2e-` prefix; a scheduled cleanup job (or the API's test-tenant reset) deletes it. Never assert on data the test did not create.
- Run against a deployed environment: `$env:E2E_BASE_URL = 'https://<test-env-host>'; npx playwright test --grep @smoke`.
