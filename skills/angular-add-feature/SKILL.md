---
name: angular-add-feature
description: 'Add a complete feature (data access, state, routes, pages, UI, translations and tests) to an Angular 22 app that follows the feature-first clean architecture. Use when asked to add a feature, screen, CRUD module, page or entity management to an Angular front-end.'
---

# Add an Angular Feature

Build a feature end-to-end in `src/app/features/<feature>/`, following [angular-architecture.instructions.md](../../instructions/angular-architecture.instructions.md), [typescript-angular.instructions.md](../../instructions/typescript-angular.instructions.md) and [angular-testing.instructions.md](../../instructions/angular-testing.instructions.md). Copy-paste templates are in [templates.md](./references/templates.md).

## Inputs

Ask only for what you can't find in the repository or the API contract:
- Feature name (plural noun, e.g. `assets`) and the entity it manages.
- Backend endpoints and DTOs (OpenAPI document, controller code or examples).
- Operations: list (search, sort, paging), detail, create, update, delete, others.
- Roles that can read and that can write.
- Languages to translate (default: every file in `public/i18n/`).

## 1. Understand

1. Read `app.routes.ts`, `app.navigation.ts`, `core/auth/roles.ts`, `public/config.json` and one existing feature (if any) to copy its conventions.
2. Map the API: URL, verb, request/response shapes, paging contract, validation rules and error codes. If an OpenAPI document exists, generate the types (`openapi-typescript`) instead of writing them by hand.
3. Decide where state lives:
   - Used by one page → `rxResource`/`httpResource` inside the page.
   - Shared by the feature's pages → `<Feature>Store` provided on the feature route.
   - Shared by several features → `core/<concern>` with an explicit owner.
4. Check `shared/ui` for `ConfirmDialog`, `EmptyState` and other reusable pieces before creating new ones.

## 2. Implement Inside-Out

| Step | File(s) | Rules |
|---|---|---|
| Models | `data/<entity>.models.ts` | `readonly` interfaces that mirror the API; string unions for enums; a separate mutable `<Entity>FormModel` |
| Mappers | `data/<entity>.mappers.ts` | Pure functions DTO ↔ form model; trimming and normalization live here |
| Form schema | `data/<entity>-schema.ts` | Signal Forms `schema<T>()` with `required`, `maxLength`, `pattern`, `validate`; shared by create and update |
| API client | `data/<feature>-api.ts` | `@Service()`; base URL from `APP_CONFIG`; `HttpParams`; `encodeURIComponent` for ids; no `catchError`, toasts or state |
| Store | `data/<feature>-store.ts` | `@Service({ autoProvided: false })`; private writable signals, public read-only signals/`computed`; `rxResource` for reads; intent methods that call the API and `reload()` |
| Routes | `<feature>.routes.ts` | `<FEATURE>_ROUTES`; `providers: [<Feature>Store, provideTranslocoScope('<feature>')]`; lazy `loadComponent`; `roleGuard` on `canMatch` for write routes; translation keys as `title` |
| UI components | `ui/<name>/` | Presentational: `input()`/`output()` only, no injected services |
| Pages | `<name>-page/` | `inject()` the store/API; route params as `input()` (component input binding); `@if`/`@for`/`@defer` control flow; loading, empty and error states |
| Edit page | `<entity>-edit-page/` | One page for create and update; `linkedSignal` model + `form(model, schema, { submission })`; `[formRoot]`/`[formField]`; errors by `kind`; focus the first invalid field |
| Registration | `app.routes.ts`, `app.navigation.ts`, `core/auth/roles.ts` | Lazy `loadChildren` inside the shell; nav item with the **same** roles as `canMatch` |
| Translations | `public/i18n/<feature>/<lang>.json`, `src/testing/transloco-testing.ts` | Keys without the scope prefix; every language file has the same keys; nav label in the global files; register the scope files (`'<feature>/<lang>'`) in the testing helper |
| Settings | `public/config.json`, `config.template.json`, `AppConfig` | Only for values that change per environment; never `environment.ts` |

Rules that apply to every file:
- Modern naming with no suffix: `AssetListPage`, `AssetsApi`, `AssetsStore`, `asset-list-page.ts`.
- `protected` for template-only members, `#private` for internals, `readonly` everywhere possible.
- No `any`, no non-null `!` on data from the API, no `subscribe` in components when a resource or `toSignal` works.
- Every user-visible string goes through Transloco; ARIA labels too.
- Success messages are shown by pages through `ToastNotifier`; HTTP errors are already mapped and notified by `apiErrorInterceptor`, so pages only stop their flow (`try`/`catch` with no extra toast).

## 3. Test

Write the specs in the [templates table](./references/templates.md#specs-to-create) using the `angular-write-tests` skill:
- Pure units (mappers, schema) without TestBed.
- `<Feature>Api` with `provideHttpClient()` + `provideHttpClientTesting()` and `HttpTestingController`.
- Store and pages with fakes for the API (`Mocked<AssetsApi>` of `vi.fn()`), `TestBed.tick()`/`await fixture.whenStable()` for signals and resources.
- Routed pages with `RouterTestingHarness` to cover `input()` binding from params; Material via component harnesses.
- Never `vi.mock`; substitute through DI.

If the app has Playwright, add or extend one E2E journey for the main happy path (see `angular-e2e-playwright`).

## 4. Verify

```powershell
npm run lint
npm run test:ci
npm run build
npm run i18n:check   # if the app defines the Transloco keys check
```

- All new files pass lint (including the boundaries rule: the feature imports only `core`, `shared` and itself).
- Coverage thresholds still pass.
- The initial bundle didn't grow (the feature is lazy-loaded).
- Manually: navigate with the keyboard, check the screen reader labels, switch the language and try a user without the write role (routes and buttons hidden).

## Companion Skills

- `angular-scaffold-app`: creates the app this skill extends.
- `angular-write-tests`: specs for every file created here.
- `angular-i18n-transloco`: scopes, lazy translations and key checks.
- `angular-oidc-auth`: roles, guards and `AuthSession`.
- `angular-e2e-playwright`: end-to-end journeys.
- `angular-capacitor-mobile`: when the feature uses device capabilities (camera, files, network).
