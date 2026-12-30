---
name: angular-i18n-transloco
description: 'Set up and use Transloco (@jsverse/transloco 8.x, MIT) for runtime i18n in an Angular 22 app: provideAppI18n composition, HTTP loader over public/i18n, key conventions, lazy feature scopes, templates (structural directive with prefix, pipe), translateSignal in TypeScript, language switching and persistence, <html lang>, locale formatting (transloco-locale), plurals (transloco-messageformat), translated route titles, MatPaginatorIntl, keys-manager CI check, Vitest testing and migration from ngx-translate. USE FOR: add i18n, add a language, add translations for a feature, translate route titles or Material labels, fix missing keys, set up keys-manager, migrate ngx-translate to Transloco. DO NOT USE FOR: Angular built-in compile-time i18n (@angular/localize), backend localization (.NET resources), generic Angular features (use angular-add-feature).'
argument-hint: 'Languages (first = default) and locale per language, feature scopes to add, whether plurals/locale formatting are needed, CI system (Azure DevOps or GitHub Actions)'
---

# Angular i18n with Transloco

Follow `typescript-angular` (i18n section) and `angular-architecture` (`core/i18n`). Complete code is in [setup-and-usage.md](./references/setup-and-usage.md); tests and CI are in [testing-and-ci.md](./references/testing-and-ci.md).

Target `@jsverse/transloco` **8.4.x** (current stable). v9 is in pre-release; the code here is written to upgrade cleanly (see [Upgrading to v9](./references/setup-and-usage.md#upgrading-to-v9)).

## 1. Inputs

| Input | Example |
|---|---|
| Languages (first = default and fallback) | `en`, `es` |
| Locale per language | `en` → `en-US`, `es` → `es-ES` |
| Feature scopes | `users`, `orders` |
| Plurals / gender (ICU) needed | yes → add `transloco-messageformat` |
| Date, number, currency formatting | yes → add `transloco-locale` |
| CI system | Azure DevOps or GitHub Actions |

## 2. Procedure

1. **Install** (all MIT):

   ```powershell
   npm i @jsverse/transloco @jsverse/transloco-locale @jsverse/transloco-messageformat
   npm i -D @jsverse/transloco-keys-manager
   ```

   Skip the plugins you don't need. Don't run `ng add` on an existing standard app; it generates files outside `core/i18n`.
2. **Files:** global keys in `public/i18n/<lang>.json`, feature keys in `public/i18n/<scope>/<lang>.json`. Every language has the same keys.
3. **Core wiring** in `core/i18n` ([code](./references/setup-and-usage.md#core-wiring)):
   - `transloco-http-loader.ts`: `TranslocoLoader` that requests the **relative** URL `i18n/${lang}.json` (works with any `<base href>` and inside Capacitor). Scoped requests arrive as `users/en`.
   - `i18n.providers.ts`: `provideAppI18n(settings)` returns `makeEnvironmentProviders([...])` with `provideTransloco({ config, loader })`, the optional plugins, the paginator intl and the language restore initializer. Config: `availableLangs`, `defaultLang`, `fallbackLang`, `reRenderOnLangChange: true`, `prodMode: !isDevMode()`, `missingHandler: { useFallbackTranslation: true, logMissingKey: isDevMode() }`, `scopes: { autoPrefixKeys: false }` (full keys everywhere).
   - `language-preference.ts`: `@Service()` that restores (stored → browser → default), changes and persists the language through the `core/platform` storage adapter and keeps `<html lang>` in sync.
   - `translated-title-strategy.ts`: `TitleStrategy` that treats `route.title` as a key and re-translates on language change. Register it in `app.config.ts`.
4. **Keys:** `<scope>.<section>.<element>` with camelCase segments: `users.list.title`, `users.form.email.required`. Shared text under `common.*` (`common.actions.save`), navigation and route titles under `nav.*`.
   - Keys are identifiers, never sentences. Never concatenate translated fragments or build keys from strings; use params `"{{ name }}"` and typed key maps.
   - Keys built at runtime must still appear literally in code (map of literals or `marker()`), otherwise keys-manager reports them as extra.
5. **Feature scope:** in the feature routes add `providers: [provideTranslocoScope('users')]` (lazy routes only). Keys are read as `users.*` (namespace = camelCase scope name); use `{ scope: 'user-profile', alias: 'profile' }` only to shorten long names.
6. **Templates:** one approach per template.
   - Default: `<ng-container *transloco="let t; prefix: 'users.list'">` and `t('title')`. Use `prefix`; `read` is deprecated in v8 and removed in v9.
   - Single strings: `{{ 'common.actions.save' | transloco }}`; params `{{ 'users.list.count' | transloco: { count: total() } }}`.
   - Translate attributes too: `[attr.aria-label]`, `placeholder`, `matTooltip`, `alt`.
7. **TypeScript:** in an injection context use `translateSignal('users.list.title', params)` / `translateObjectSignal(...)`; they follow language and param signals and load the injector's scope. Without `autoPrefixKeys: false` they would prefix keys with the scope namespace while templates don't. Services use `TranslocoService.selectTranslate()`, or `translate()` only when the file is loaded. Avoid the global `translate()` function (v9 requires `provideGlobalTranslateFn()`).
8. **Language switch:** only through `LanguagePreference.change(lang)`. Read the active language from `TranslocoService.activeLang` (signal) or `LanguagePreference.activeLang`.
9. **Formatting** ([code](./references/setup-and-usage.md#locale-formatting)): with `transloco-locale` use `translocoDate`, `translocoDecimal`, `translocoCurrency`, `translocoPercent`; they follow the active language through `langToLocaleMapping`. Angular pipes (`date`, `number`, `currency`) use the static `LOCALE_ID` fixed at bootstrap; don't mix both in one app.
10. **Plurals** ([code](./references/setup-and-usage.md#plurals-with-messageformat)): `provideTranslocoMessageformat({ locales })` and ICU values `"{count, plural, =0 {No users} one {# user} other {# users}}"`. Never pick singular/plural keys with `@if`.
11. **Route titles:** `title: marker('nav.users')` in routes. Title keys live in the **global** files, because the strategy runs before the feature scope loads.
12. **Material:** provide `MatPaginatorIntl` with a Transloco-backed subclass ([code](./references/setup-and-usage.md#material-paginator-labels)); translate `MatSnackBar` and dialog texts before passing them.
13. **Keys-manager** ([code](./references/setup-and-usage.md#keys-manager-configuration)): `transloco.config.ts` at the root with `rootTranslationsPath: 'public/i18n/'`, `langs` and `keysManager.output: 'public/i18n'`; scripts `i18n:extract` (`transloco-keys-manager extract`) and `i18n:check` (`transloco-keys-manager find --emit-error-on-extra-keys`). The check runs in CI before tests.
14. **HTTP:** attach tokens only to API URLs, don't toast failed `i18n/` loads, and serve `/i18n/*` with `Cache-Control: no-cache` so deployments don't show stale texts.
15. **Tests** ([testing-and-ci.md](./references/testing-and-ci.md)): `getTranslocoTestingModule()` loads the real JSON files with `preloadLangs: true`; assert translated text, not keys. Substitute dependencies through TestBed DI, never `vi.mock` (rejected by `@angular/build:unit-test`).

### Migrating from ngx-translate

Run the schematic `ng g @jsverse/transloco-schematics:ngx-migrate` on a clean branch, then review and fix the rest by hand:

| ngx-translate | Transloco |
|---|---|
| `{{ 'key' \| translate }}`, `[translate]`, `[translateParams]` | `{{ 'key' \| transloco }}`, `[transloco]`, `[translocoParams]` |
| `TranslateService` | `TranslocoService` |
| `instant(key, params)` | `translate(key, params)` (file must be loaded) or `translateSignal()` |
| `get(key)` / `stream(key)` | `selectTranslate(key).pipe(take(1))` / `selectTranslate(key)` |
| `use(lang)`, `currentLang`, `onLangChange` | `LanguagePreference.change(lang)`, `activeLang()`, `langChanges$` |
| `TranslateModule.forChild()` / per-module loaders | `provideTranslocoScope('<scope>')` in the lazy route + `public/i18n/<scope>/` |
| `TranslateHttpLoader` (`assets/i18n`) | `TranslocoHttpLoader` (`public/i18n`) |
| `getBrowserLang()` (service method) | `getBrowserLang()` (function import) |

`addLangs`, `getLangs`, `reloadLang` and `resetLang` have no direct equivalent; `availableLangs` comes from configuration. Remove `@ngx-translate/*` when no import remains.

## 3. Verify

```powershell
npm run i18n:check
npm run test:ci
npm run build
```

- [ ] `i18n:check` passes: no missing keys in any language and no extra keys.
- [ ] No hardcoded user-visible text in templates, attributes, snackbars, dialogs or titles.
- [ ] No `read:` inputs, no sentence keys, no concatenated translations, no keys built from untracked strings.
- [ ] Switching language updates texts, the document title, paginator labels, dates/numbers and `<html lang>` without reload; the choice survives a reload.
- [ ] A missing key falls back to the default language and is logged only in development.
- [ ] Feature translations load with the lazy chunk (`i18n/users/<lang>.json` in the network tab).
- [ ] Specs use the real translation files and assert translated text; no `vi.mock`.
- [ ] Every new language was reviewed by a native speaker before merge.
