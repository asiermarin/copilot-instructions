# Transloco Setup and Usage

Reference code for the `angular-i18n-transloco` skill. Versions: `@jsverse/transloco` 8.4.x, `@jsverse/transloco-locale` 8.x, `@jsverse/transloco-messageformat` 8.x, `@jsverse/transloco-keys-manager` 8.x. Adapt names to the app; keep the structure.

## Core Wiring

### `core/config/app-config.ts` (excerpt)

```ts
export interface I18nSettings {
  readonly availableLangs: readonly string[];
  readonly defaultLang: string;
}
```

`public/config.json` holds `"i18n": { "availableLangs": ["en", "es"], "defaultLang": "en" }`. Adding a language needs only the JSON files and this setting.

### `core/i18n/transloco-http-loader.ts`

```ts
import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Translation, TranslocoLoader } from '@jsverse/transloco';
import { Observable } from 'rxjs';

@Service()
export class TranslocoHttpLoader implements TranslocoLoader {
  readonly #http = inject(HttpClient);

  // Relative URL: resolves against <base href> on the web and inside the Capacitor WebView.
  // Scoped files arrive as 'users/en'.
  getTranslation(lang: string): Observable<Translation> {
    return this.#http.get<Translation>(`i18n/${lang}.json`);
  }
}
```

### `core/platform/browser-storage.ts`

Use the existing adapter if `core/platform` already has one. Minimal port with a web implementation (a Capacitor app provides a `@capacitor/preferences` implementation instead):

```ts
import { DOCUMENT, inject } from '@angular/core';

export abstract class BrowserStorage {
  abstract get(key: string): Promise<string | null>;
  abstract set(key: string, value: string): Promise<void>;
}

export class WebBrowserStorage extends BrowserStorage {
  readonly #storage = inject(DOCUMENT).defaultView?.localStorage;

  async get(key: string): Promise<string | null> {
    return this.#storage?.getItem(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.#storage?.setItem(key, value);
  }
}
```

Register it in `app.config.ts`: `{ provide: BrowserStorage, useClass: WebBrowserStorage }`.

### `core/i18n/language-preference.ts`

```ts
import { DOCUMENT, InjectionToken, Service, effect, inject } from '@angular/core';
import { TranslocoService, getBrowserLang } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { BrowserStorage } from '../platform/browser-storage';

const STORAGE_KEY = 'app.language';

// Module-level browser API behind a token so tests can replace it through DI.
export const BROWSER_LANG = new InjectionToken<() => string | undefined>('BROWSER_LANG', {
  factory: () => getBrowserLang,
});

@Service()
export class LanguagePreference {
  readonly #transloco = inject(TranslocoService);
  readonly #storage = inject(BrowserStorage);
  readonly #browserLang = inject(BROWSER_LANG);
  readonly #document = inject(DOCUMENT);

  readonly activeLang = this.#transloco.activeLang;
  readonly availableLangs: readonly string[] = this.#transloco
    .getAvailableLangs()
    .map((lang) => (typeof lang === 'string' ? lang : lang.id));

  constructor() {
    effect(() => {
      this.#document.documentElement.lang = this.activeLang();
    });
  }

  /** Runs once before the first render: stored choice → browser language → default. */
  async restore(): Promise<void> {
    const stored = await this.#storage.get(STORAGE_KEY);
    const lang = [stored, this.#browserLang()].find((candidate) => this.#isAvailable(candidate)) ?? this.#transloco.getDefaultLang();
    this.#transloco.setActiveLang(lang);
    await firstValueFrom(this.#transloco.load(lang));
  }

  async change(lang: string): Promise<void> {
    if (!this.#isAvailable(lang) || lang === this.activeLang()) {
      return;
    }
    this.#transloco.setActiveLang(lang);
    await this.#storage.set(STORAGE_KEY, lang);
  }

  #isAvailable(lang: string | null | undefined): lang is string {
    return !!lang && this.availableLangs.includes(lang);
  }
}
```

### `core/i18n/i18n.providers.ts`

```ts
import { EnvironmentProviders, inject, isDevMode, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { provideTransloco } from '@jsverse/transloco';
import { provideTranslocoLocale } from '@jsverse/transloco-locale';
import { provideTranslocoMessageformat } from '@jsverse/transloco-messageformat';
import { I18nSettings } from '../config/app-config';
import { LanguagePreference } from './language-preference';
import { TranslatedPaginatorIntl } from './translated-paginator-intl';
import { TranslocoHttpLoader } from './transloco-http-loader';

// BCP 47 locale used by Intl for each language (dates, numbers, currency, plural rules).
export const LOCALE_BY_LANG: Readonly<Record<string, string>> = { en: 'en-US', es: 'es-ES' };

export function provideAppI18n(settings: I18nSettings): EnvironmentProviders {
  const availableLangs = [...settings.availableLangs];
  return makeEnvironmentProviders([
    ...provideTransloco({
      config: {
        availableLangs,
        defaultLang: settings.defaultLang,
        fallbackLang: settings.defaultLang,
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
        missingHandler: { useFallbackTranslation: true, logMissingKey: isDevMode() },
        // Same full keys ('users.list.title') in templates and TypeScript; see "Keys in TypeScript".
        scopes: { autoPrefixKeys: false },
      },
      loader: TranslocoHttpLoader,
    }),
    ...provideTranslocoLocale({ langToLocaleMapping: LOCALE_BY_LANG }),
    provideTranslocoMessageformat({ locales: availableLangs }),
    { provide: MatPaginatorIntl, useClass: TranslatedPaginatorIntl },
    provideAppInitializer(() => inject(LanguagePreference).restore()),
  ]);
}
```

- Drop the locale or messageformat lines if the plugin is not installed.
- To send missing keys to `AppLogger` instead of the console, implement `TranslocoMissingHandler` (`handle(key, data, params)`) and register it with `provideTranslocoMissingHandler(...)`.

### `core/i18n/translated-title-strategy.ts`

```ts
import { Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { marker } from '@jsverse/transloco-keys-manager/marker';
import { BehaviorSubject, switchMap } from 'rxjs';

const APP_NAME_KEY = marker('common.app.name');

/** Treats `route.title` as a translation key and re-translates it on language change. */
@Service({ autoProvided: false })
export class TranslatedTitleStrategy extends TitleStrategy {
  readonly #transloco = inject(TranslocoService);
  readonly #title = inject(Title);
  readonly #titleKey = new BehaviorSubject<string>(APP_NAME_KEY);

  constructor() {
    super();
    this.#titleKey
      .pipe(
        switchMap((key) => this.#transloco.selectTranslate<string>(key)),
        takeUntilDestroyed(),
      )
      .subscribe((title) => this.#title.setTitle(title));
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.#titleKey.next(this.buildTitle(snapshot) ?? APP_NAME_KEY);
  }
}
```

Register in `app.config.ts`: `{ provide: TitleStrategy, useClass: TranslatedTitleStrategy }`. Title keys (`nav.*`) live in the global files: the strategy is root-level and doesn't wait for feature scopes.

### Material Paginator Labels

`core/i18n/translated-paginator-intl.ts`:

```ts
import { Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { TranslocoService } from '@jsverse/transloco';
import { marker } from '@jsverse/transloco-keys-manager/marker';
import { switchMap } from 'rxjs';

const KEYS = {
  itemsPerPage: marker('common.paginator.itemsPerPage'),
  nextPage: marker('common.paginator.nextPage'),
  previousPage: marker('common.paginator.previousPage'),
  firstPage: marker('common.paginator.firstPage'),
  lastPage: marker('common.paginator.lastPage'),
  range: marker('common.paginator.range'),
  rangeEmpty: marker('common.paginator.rangeEmpty'),
} as const;

@Service({ autoProvided: false })
export class TranslatedPaginatorIntl extends MatPaginatorIntl {
  readonly #transloco = inject(TranslocoService);

  constructor() {
    super();
    this.#transloco.langChanges$
      .pipe(
        switchMap((lang) => this.#transloco.load(lang)),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.itemsPerPageLabel = this.#transloco.translate(KEYS.itemsPerPage);
        this.nextPageLabel = this.#transloco.translate(KEYS.nextPage);
        this.previousPageLabel = this.#transloco.translate(KEYS.previousPage);
        this.firstPageLabel = this.#transloco.translate(KEYS.firstPage);
        this.lastPageLabel = this.#transloco.translate(KEYS.lastPage);
        this.changes.next();
      });
  }

  override getRangeLabel = (page: number, pageSize: number, length: number): string => {
    if (length === 0 || pageSize === 0) {
      return this.#transloco.translate(KEYS.rangeEmpty, { length });
    }
    const start = page * pageSize + 1;
    const end = Math.min(start + pageSize - 1, length);
    return this.#transloco.translate(KEYS.range, { start, end, length });
  };
}
```

Apply the same pattern to other Material intl classes you use (`MatSortHeaderIntl`, `MatDatepickerIntl`, `MatStepperIntl`).

## Translation Files

`public/i18n/en.json` (global):

```json
{
  "common": {
    "app": { "name": "My App" },
    "actions": { "save": "Save", "cancel": "Cancel", "close": "Close", "retry": "Retry" },
    "paginator": {
      "itemsPerPage": "Items per page",
      "nextPage": "Next page",
      "previousPage": "Previous page",
      "firstPage": "First page",
      "lastPage": "Last page",
      "range": "{{ start }} – {{ end }} of {{ length }}",
      "rangeEmpty": "0 of {{ length }}"
    }
  },
  "nav": { "home": "Home", "users": "Users", "language": "Language" }
}
```

`public/i18n/es.json`:

```json
{
  "common": {
    "app": { "name": "Mi aplicación" },
    "actions": { "save": "Guardar", "cancel": "Cancelar", "close": "Cerrar", "retry": "Reintentar" },
    "paginator": {
      "itemsPerPage": "Elementos por página",
      "nextPage": "Página siguiente",
      "previousPage": "Página anterior",
      "firstPage": "Primera página",
      "lastPage": "Última página",
      "range": "{{ start }} – {{ end }} de {{ length }}",
      "rangeEmpty": "0 de {{ length }}"
    }
  },
  "nav": { "home": "Inicio", "users": "Usuarios", "language": "Idioma" }
}
```

`public/i18n/users/en.json` (scope file: no `users` root; Transloco adds the namespace):

```json
{
  "list": {
    "title": "Users",
    "summary": "{count, plural, =0 {No users} one {# user} other {# users}}",
    "tableLabel": "User list",
    "columns": { "name": "Name", "createdAt": "Created" },
    "empty": "No users match the filter."
  }
}
```

`public/i18n/users/es.json`:

```json
{
  "list": {
    "title": "Usuarios",
    "summary": "{count, plural, =0 {Ningún usuario} one {# usuario} other {# usuarios}}",
    "tableLabel": "Lista de usuarios",
    "columns": { "name": "Nombre", "createdAt": "Creado" },
    "empty": "Ningún usuario coincide con el filtro."
  }
}
```

Nested JSON, sorted keys, UTF-8 without BOM, same keys in every language.

## Feature Scope

`features/users/users.routes.ts`:

```ts
import { Routes } from '@angular/router';
import { provideTranslocoScope } from '@jsverse/transloco';
import { marker } from '@jsverse/transloco-keys-manager/marker';
import { UsersStore } from './data/users-store';

export const USERS_ROUTES: Routes = [
  {
    path: '',
    providers: [provideTranslocoScope('users'), UsersStore],
    children: [
      {
        path: '',
        title: marker('nav.users'),
        loadComponent: () => import('./pages/user-list/user-list').then((m) => m.UserList),
      },
    ],
  },
];
```

- The scope file loads the first time a directive, pipe or `translateSignal` under this injector needs it.
- Long or kebab-case scope names: `provideTranslocoScope({ scope: 'user-profile', alias: 'profile' })` → keys `profile.*`. Without an alias the namespace is the camelCase scope name (`userProfile.*`).
- `marker()` returns the key unchanged; it only tells keys-manager that the string is a key.

## Templates

`features/users/pages/user-list/user-list.html`:

```html
<ng-container *transloco="let t; prefix: 'users.list'">
  <h1>{{ t('title') }}</h1>
  <p>{{ t('summary', { count: total() }) }}</p>

  <table mat-table [dataSource]="users()" [attr.aria-label]="t('tableLabel')">
    <ng-container matColumnDef="name">
      <th mat-header-cell *matHeaderCellDef>{{ t('columns.name') }}</th>
      <td mat-cell *matCellDef="let user">{{ user.name }}</td>
    </ng-container>
    <ng-container matColumnDef="createdAt">
      <th mat-header-cell *matHeaderCellDef>{{ t('columns.createdAt') }}</th>
      <td mat-cell *matCellDef="let user">{{ user.createdAt | translocoDate: { dateStyle: 'medium' } }}</td>
    </ng-container>
    <tr mat-header-row *matHeaderRowDef="columns"></tr>
    <tr mat-row *matRowDef="let row; columns: columns"></tr>
    <tr class="mat-mdc-no-data-row" *matNoDataRow>
      <td class="mat-mdc-cell" [attr.colspan]="columns.length">{{ t('empty') }}</td>
    </tr>
  </table>

  <mat-paginator [length]="total()" [pageSize]="20" />
</ng-container>
```

- `prefix` is prepended to every `t()` key in the block. A template that mixes many global and feature keys uses `*transloco="let t"` with full keys instead.
- `t` is memoized; calling it in templates is cheap.
- Pipe form for isolated strings: `<button mat-button>{{ 'common.actions.save' | transloco }}</button>`.

## Keys in TypeScript

`features/users/pages/user-list/user-list.ts`:

```ts
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, computed, effect, inject } from '@angular/core';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';
import { TranslocoDirective, translateSignal } from '@jsverse/transloco';
import { TranslocoDatePipe } from '@jsverse/transloco-locale';
import { UsersStore } from '../../data/users-store';

@Component({
  selector: 'app-user-list',
  imports: [TranslocoDirective, TranslocoDatePipe, MatTableModule, MatPaginatorModule],
  templateUrl: './user-list.html',
})
export class UserList {
  readonly #store = inject(UsersStore);
  readonly #announcer = inject(LiveAnnouncer);

  protected readonly users = this.#store.users;
  protected readonly total = this.#store.total;
  protected readonly columns = ['name', 'createdAt'];

  // Re-evaluates when the language or the count changes.
  readonly #summary = translateSignal('users.list.summary', computed(() => ({ count: this.total() })));

  constructor() {
    effect(() => {
      const summary = this.#summary();
      if (summary) {
        void this.#announcer.announce(summary);
      }
    });
  }
}
```

- `translateSignal` / `translateObjectSignal` need an injection context (field initializer or constructor) or an explicit `injector` argument. Inside a scoped injector they also load the scope file.
- Transloco's default `scopes.autoPrefixKeys: true` makes `translateSignal` and service calls under a scope prefix keys with the scope namespace, while templates do not. `provideAppI18n` sets it to `false`, so the same full key works everywhere.
- Services: `transloco.selectTranslate(key, params)` (stream that follows the language) or `transloco.translate(key, params)` when the file is already loaded (after `restore()` for global keys).
- Keys stored in variables or maps must be wrapped in `marker()` so keys-manager sees them. Never build keys with template literals.

## Language Switcher

```ts
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@jsverse/transloco';
import { LanguagePreference } from '../../i18n/language-preference';

@Component({
  selector: 'app-language-switcher',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, TranslocoPipe],
  template: `
    <button mat-icon-button [matMenuTriggerFor]="menu" [attr.aria-label]="'nav.language' | transloco">
      <mat-icon>translate</mat-icon>
    </button>
    <mat-menu #menu>
      @for (lang of languages; track lang.code) {
        <button mat-menu-item [attr.lang]="lang.code" [attr.aria-current]="lang.code === activeLang()" (click)="select(lang.code)">
          {{ lang.name }}
        </button>
      }
    </mat-menu>
  `,
})
export class LanguageSwitcher {
  readonly #preference = inject(LanguagePreference);

  protected readonly activeLang = this.#preference.activeLang;
  // Each language is shown in its own language (endonym), so it needs no translation key.
  protected readonly languages = this.#preference.availableLangs.map((code) => ({
    code,
    name: new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code,
  }));

  protected select(lang: string): void {
    void this.#preference.change(lang);
  }
}
```

## Locale Formatting

With `@jsverse/transloco-locale` the locale follows the active language at runtime:

```html
<td>{{ user.createdAt | translocoDate: { dateStyle: 'medium', timeStyle: 'short' } }}</td>
<td>{{ order.quantity | translocoDecimal }}</td>
<td>{{ order.total | translocoCurrency: 'symbol' : {} : order.currency }}</td>
<td>{{ order.discountRate | translocoPercent }}</td>
```

- Import the standalone pipes (`TranslocoDatePipe`, `TranslocoDecimalPipe`, `TranslocoCurrencyPipe`, `TranslocoPercentPipe`) in the component.
- Pass the currency code from the data; never infer currency from the UI language.
- In TypeScript use `TranslocoLocaleService` (`localizeDate`, `localizeNumber`, `localeChanges$`).
- Alternative without the plugin: Angular `date`/`number`/`currency` pipes with `registerLocaleData(...)` for every language and an explicit locale argument; `LOCALE_ID` alone is fixed at bootstrap and won't follow a language switch. Pick one approach per app.

## Plurals with Messageformat

`provideTranslocoMessageformat({ locales })` (in `provideAppI18n`) enables ICU syntax in translation values; `{{ param }}` interpolation keeps working.

```json
{
  "summary": "{count, plural, =0 {No users} one {# user} other {# users}}",
  "assigned": "{gender, select, female {She was assigned} male {He was assigned} other {They were assigned}}"
}
```

```html
<p>{{ t('summary', { count: total() }) }}</p>
```

- Always use `other`; languages have different plural categories (`few`, `many`), so translators may add branches.
- Keep the whole sentence inside one ICU message; don't split it across keys.
- Every value is compiled as an ICU message after `{{ }}` interpolation; quote literal braces (`'{'`) in translations.

## Keys-Manager Configuration

`transloco.config.ts` at the repository root:

```ts
import { TranslocoGlobalConfig } from '@jsverse/transloco-utils';

const config: TranslocoGlobalConfig = {
  rootTranslationsPath: 'public/i18n/',
  langs: ['en', 'es'],
  keysManager: {
    input: ['src/app'],
    output: 'public/i18n',
    unflat: true,
    sort: true,
  },
};

export default config;
```

`package.json` scripts:

```json
{
  "i18n:extract": "transloco-keys-manager extract",
  "i18n:check": "transloco-keys-manager find --emit-error-on-extra-keys"
}
```

- `extract` adds new keys (empty or default values) to every language file and the right scope folder; review the diff and fill the values.
- `find` exits with an error on missing keys, and with `--emit-error-on-extra-keys` also on keys no code uses. It runs in CI.
- Scopes are detected from `provideTranslocoScope(...)` calls (including aliases); `prefix` blocks, pipes, `translateSignal`, `TranslocoService` calls and `marker()` are extracted.
- The default paths point to `src/assets/i18n`; the explicit `rootTranslationsPath` and `output` above are required for `public/i18n`.

## Upgrading to v9

v9 is in pre-release at the time of writing. According to its migration notes (verify against the final release):

- Run `ng update @jsverse/transloco`; it automates most changes.
- `read` / `translocoRead` are removed; this setup already uses `prefix`.
- Global `translate()` / `translateObject()` functions need `provideGlobalTranslateFn()`; this setup uses `TranslocoService` and `translateSignal` instead.
- `marker` moves to `@jsverse/transloco` and `TranslocoGlobalConfig` becomes `import type { TranslocoGlobalConfig } from '@jsverse/transloco'`.
- Keys-manager commands move to the `transloco` CLI (`@jsverse/transloco-cli`: `transloco extract`, `transloco find`), which requires Node `^22.18.0 || >=24`.
- A built-in `TranslocoTitleStrategy` is added; it can replace `TranslatedTitleStrategy` if it covers the same behavior.
