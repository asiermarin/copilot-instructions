# Testing and CI for Transloco

Reference for the `angular-i18n-transloco` skill. Follows `angular-testing`: Vitest through `@angular/build:unit-test`, zoneless `TestBed`, `describe`/`it('should … when …')`, mandatory `// Arrange` `// Act` `// Assert` comments.

## Rules

- Load the **real** translation files. A missing key renders the key itself, so assertions on translated text fail.
- Assert translated text in the default language (`'Users'`), never keys (`'users.list.title'`) and never a mocked `TranslocoService`.
- Substitute dependencies through TestBed DI (fake objects, `vi.fn()` typed with `Mocked<T>`, tokens such as `BROWSER_LANG`). Never use `vi.mock`, `vi.doMock` or `vi.hoisted`; the Angular unit-test builder rejects them.
- Test the language switch once per translated building block (component, title strategy, intl class), not in every spec.
- `tsconfig.json` needs `resolveJsonModule` and `esModuleInterop` for JSON imports.

## Shared Helper

`src/testing/transloco-testing.ts`:

```ts
import { TranslocoTestingModule, TranslocoTestingOptions } from '@jsverse/transloco';
import en from '../../public/i18n/en.json';
import es from '../../public/i18n/es.json';
import usersEn from '../../public/i18n/users/en.json';
import usersEs from '../../public/i18n/users/es.json';

// Add every feature scope here as '<scope>/<lang>'.
const LANGS = { en, es, 'users/en': usersEn, 'users/es': usersEs };

export function getTranslocoTestingModule(options: TranslocoTestingOptions = {}) {
  return TranslocoTestingModule.forRoot({
    langs: LANGS,
    preloadLangs: true,
    ...options,
    translocoConfig: {
      availableLangs: ['en', 'es'],
      defaultLang: 'en',
      // Must match provideAppI18n.
      scopes: { autoPrefixKeys: false },
      ...options.translocoConfig,
    },
  });
}
```

`src/test-providers.ts` (referenced by `angular.json` → `test` → `providersFile`) registers it for every spec, plus the plugins used by templates:

```ts
import { EnvironmentProviders, Provider, importProvidersFrom } from '@angular/core';
import { provideTranslocoLocale } from '@jsverse/transloco-locale';
import { provideTranslocoMessageformat } from '@jsverse/transloco-messageformat';
import { LOCALE_BY_LANG } from './app/core/i18n/i18n.providers';
import { getTranslocoTestingModule } from './testing/transloco-testing';

const testProviders: (Provider | EnvironmentProviders)[] = [
  importProvidersFrom(getTranslocoTestingModule()),
  ...provideTranslocoLocale({ langToLocaleMapping: LOCALE_BY_LANG }),
  // Declared after the testing module so its transpiler wins.
  provideTranslocoMessageformat({ locales: ['en', 'es'] }),
];

export default testProviders;
```

A spec imports `getTranslocoTestingModule({ ... })` itself only when it needs different options.

## Component

`user-list.spec.ts`:

```ts
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { UsersStore } from '../../data/users-store';
import { UserList } from './user-list';

describe('UserList', () => {
  function setup(total: number): { fixture: ComponentFixture<UserList>; transloco: TranslocoService } {
    const store = { users: signal([{ id: '1', name: 'Ada', createdAt: '2026-01-15T10:00:00Z' }]), total: signal(total) };
    TestBed.configureTestingModule({
      imports: [UserList],
      providers: [{ provide: UsersStore, useValue: store }],
    });
    return { fixture: TestBed.createComponent(UserList), transloco: TestBed.inject(TranslocoService) };
  }

  function text(fixture: ComponentFixture<UserList>, selector: string): string {
    return (fixture.nativeElement as HTMLElement).querySelector(selector)?.textContent?.trim() ?? '';
  }

  it('should render the translated title when the default language is active', async () => {
    // Arrange
    const { fixture } = setup(1);

    // Act
    await fixture.whenStable();

    // Assert
    expect(text(fixture, 'h1')).toBe('Users');
  });

  it('should render Spanish texts when the language changes to es', async () => {
    // Arrange
    const { fixture, transloco } = setup(1);
    await fixture.whenStable();

    // Act
    transloco.setActiveLang('es');
    await fixture.whenStable();

    // Assert
    expect(text(fixture, 'h1')).toBe('Usuarios');
  });

  it.each([
    [0, 'No users'],
    [1, '1 user'],
    [5, '5 users'],
  ])('should pluralize the summary when the total is %i', async (total, expected) => {
    // Arrange
    const { fixture } = setup(total);

    // Act
    await fixture.whenStable();

    // Assert
    expect(text(fixture, 'p')).toBe(expected);
  });
});
```

## LanguagePreference

```ts
import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Mocked } from 'vitest';
import { BrowserStorage } from '../platform/browser-storage';
import { BROWSER_LANG, LanguagePreference } from './language-preference';

describe('LanguagePreference', () => {
  function setup(stored: string | null, browserLang?: string) {
    const storage: Mocked<BrowserStorage> = {
      get: vi.fn().mockResolvedValue(stored),
      set: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: BrowserStorage, useValue: storage },
        { provide: BROWSER_LANG, useValue: () => browserLang },
      ],
    });
    return { preference: TestBed.inject(LanguagePreference), storage };
  }

  it('should activate the stored language when it is available', async () => {
    // Arrange
    const { preference } = setup('es', 'en');

    // Act
    await preference.restore();

    // Assert
    expect(preference.activeLang()).toBe('es');
  });

  it('should use the browser language when nothing is stored', async () => {
    // Arrange
    const { preference } = setup(null, 'es');

    // Act
    await preference.restore();

    // Assert
    expect(preference.activeLang()).toBe('es');
  });

  it('should use the default language when stored and browser languages are not available', async () => {
    // Arrange
    const { preference } = setup('fr', 'de');

    // Act
    await preference.restore();

    // Assert
    expect(preference.activeLang()).toBe('en');
  });

  it('should persist the language and update <html lang> when the language changes', async () => {
    // Arrange
    const { preference, storage } = setup(null);

    // Act
    await preference.change('es');
    TestBed.tick();

    // Assert
    expect(storage.set).toHaveBeenCalledWith('app.language', 'es');
    expect(TestBed.inject(DOCUMENT).documentElement.lang).toBe('es');
  });

  it('should ignore the change when the language is not available', async () => {
    // Arrange
    const { preference, storage } = setup(null);

    // Act
    await preference.change('fr');

    // Assert
    expect(preference.activeLang()).toBe('en');
    expect(storage.set).not.toHaveBeenCalled();
  });
});
```

## Title Strategy and Material Intl

```ts
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { TitleStrategy, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoService } from '@jsverse/transloco';
import { TranslatedTitleStrategy } from './translated-title-strategy';

@Component({ template: '' })
class Blank {}

describe('TranslatedTitleStrategy', () => {
  async function setup(): Promise<RouterTestingHarness> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'users', title: 'nav.users', component: Blank }]),
        { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
      ],
    });
    return RouterTestingHarness.create();
  }

  it('should set the translated title when navigation ends', async () => {
    // Arrange
    const harness = await setup();

    // Act
    await harness.navigateByUrl('/users');

    // Assert
    expect(TestBed.inject(Title).getTitle()).toBe('Users');
  });

  it('should translate the title again when the language changes', async () => {
    // Arrange
    const harness = await setup();
    await harness.navigateByUrl('/users');

    // Act
    TestBed.inject(TranslocoService).setActiveLang('es');

    // Assert
    expect(TestBed.inject(Title).getTitle()).toBe('Usuarios');
  });
});
```

`TranslatedPaginatorIntl`: provide the class in `providers`, then assert `itemsPerPageLabel` after `setActiveLang('es')`, that `changes` emitted (subscribe a `vi.fn()`), and `getRangeLabel(1, 10, 25)` → `'11 – 20 of 25'`.

## Playwright E2E

- Fix the browser language in `playwright.config.ts` (`use: { locale: 'en-US' }`) and start each test with empty storage, so the default language is predictable.
- Locate by role and accessible name in the default language: `page.getByRole('heading', { name: 'Users' })`. Never assert on keys or use translation files as test data.
- One language-switch test is enough: open the language menu by its name, pick the other language, assert one heading and `await expect(page.locator('html')).toHaveAttribute('lang', 'es')`, then reload and assert the choice persisted.
- Optional guard in smoke tests: fail if visible text matches the key pattern `/\b[a-z]+(\.[a-zA-Z]+){2,}\b/` (an untranslated key leaked to the UI).

## Keys-Manager in CI

The check runs after `npm ci` and before tests; it needs no build. `find` exits non-zero on missing keys, and on extra keys with `--emit-error-on-extra-keys`.

Azure DevOps (follow `azure-devops-pipelines`):

```yaml
steps:
  - task: UseNode@1
    displayName: 'Use Node.js 24.x'
    inputs:
      version: '24.x'

  - script: npm ci
    displayName: 'Install dependencies'

  - script: npm run i18n:check
    displayName: 'Check translation keys'
```

GitHub Actions:

```yaml
jobs:
  i18n:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run i18n:check
```

Pin actions to the major version or commit SHA required by your policy. Optionally add a JSON validity/format check (Prettier) for `public/i18n/**/*.json`.

## Translator Workflow

- Translation files live in the repository; developers add keys with `npm run i18n:extract` and fill the default language in the same PR as the feature.
- Missing languages are filled in a follow-up PR (or by a localization tool that commits JSON through PRs); `i18n:check` blocks merges with missing keys, so agree whether a placeholder copy of the default text is acceptable temporarily.
- Every non-default language change is reviewed by a native or fluent speaker. Machine translation may draft text but is never committed without that review.
- Give translators context: key names that describe the UI element, and a screenshot or description in the PR for ambiguous strings. Keep ICU plural/select messages whole.
- Renaming or deleting keys is a code change: run `i18n:check` locally; `--emit-error-on-extra-keys` catches leftovers.
