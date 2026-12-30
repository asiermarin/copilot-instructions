---
description: 'Architecture standard for Angular 22 applications: feature-first folder layout (core / shared / features), dependency rule and how to enforce it, bootstrap and composition root, typed runtime configuration, lazy routing with functional guards, per-feature data access (API clients, DTOs, signal stores, resources), state-management policy, authentication (OIDC facade), i18n scopes, UI libraries, rendering strategy and mobile (Capacitor) reuse.'
applyTo: '**/src/app/**/*.ts, **/src/main.ts, **/src/environments/**/*.ts, **/angular.json, **/public/config*.json'
---

# Angular Architecture Standard

Companion instructions: `typescript-angular`, `angular-solid-design`, `angular-testing`.
Companion skills: `angular-scaffold-app`, `angular-add-feature`, `angular-i18n-transloco`, `angular-oidc-auth`, `angular-capacitor-mobile`.

## Core Rules

1. **Standalone, zoneless, signal-first.** `bootstrapApplication(App, appConfig)`. No new `NgModule`, no `zone.js`.
2. **Feature-first layout.** Code is grouped by business feature, not by Angular artifact type. No top-level `components/`, `services/`, `models/` folders.
3. **One-way dependencies:** `features` → `core`, `shared`; `core` → `shared`; `shared` → nothing in the app. A feature never imports another feature.
4. **`app.config.ts` is the only composition root** for application-wide providers. Feature-scoped providers live in the feature route's `providers`.
5. **Every feature is lazy-loaded** and protected with functional guards (`canMatch` for role-based access so the chunk isn't even downloaded).
6. **Only `*Api` services talk to the backend.** Components never inject `HttpClient`.
7. **Configuration is runtime, typed and injected** (`APP_CONFIG`). One build artifact runs in every environment.
8. **The backend is the authority.** The UI hides what the user can't do; the API enforces it.

## Folder Layout

```
public/
├── config.json                      runtime config (local values; generated at deploy time)
├── i18n/<lang>.json                 global translations
├── i18n/<scope>/<lang>.json         per-feature translations (lazy)
└── favicon.ico, images/
src/
├── main.ts                          load config → bootstrapApplication
├── index.html
├── styles.scss                      global styles + Material theme
└── app/
    ├── app.ts | app.html | app.scss root component (App)
    ├── app.config.ts                composition root: createAppConfig(config)
    ├── app.routes.ts                public routes + authenticated shell + lazy features
    ├── core/                        app-wide singletons; knows no feature
    │   ├── auth/                    auth-session.ts (facade), auth-guard.ts, role-guard.ts, auth.providers.ts, auth-callback-page/
    │   ├── config/                  app-config.ts (type + APP_CONFIG token), load-app-config.ts
    │   ├── errors/                  app-error.ts, app-error-handler.ts, api-error-interceptor.ts
    │   ├── http/                    correlation-id-interceptor.ts, api-paths.ts
    │   ├── i18n/                    transloco-http-loader.ts, i18n.providers.ts, translated-title-strategy.ts
    │   ├── layout/                  shell/, header/, side-nav/, not-found-page/, forbidden-page/
    │   ├── logging/                 app-logger.ts
    │   ├── notifications/           toast-notifier.ts
    │   └── platform/                device-platform.ts (web / Capacitor adapter), browser-storage.ts
    ├── shared/                      reusable, feature-agnostic, stateless
    │   ├── ui/                      confirm-dialog/, empty-state/, page-header/, loading-state/
    │   ├── forms/                   reusable Signal Forms schemas, custom controls (FormValueControl)
    │   ├── data/                    paged-result.ts, paging.constants.ts, sort.ts
    │   └── format/                  pipes and pure formatters (role-name-pipe.ts, file-size.ts)
    └── features/
        └── <feature>/               e.g. users/
            ├── <feature>.routes.ts  USERS_ROUTES with route-scoped providers
            ├── data/                users-api.ts, user.models.ts, users-store.ts, user.mappers.ts
            ├── ui/                  feature-private presentational components (user-card/, user-form/)
            ├── user-list-page/      user-list-page.ts | .html | .scss | .spec.ts
            ├── user-detail-page/
            ├── user-edit-page/      create + update share one page
            └── <sub-feature>/       nested feature with the same shape when it grows
```

- Split a folder when it gets hard to scan (~10 files). Nest sub-features instead of creating type folders.
- `environments/` holds **build-time flags only** (`production`, feature toggles known at build time). No URLs, client IDs or tenant data.

## Responsibilities

| Area | Contains | Responsibility | Must not |
|---|---|---|---|
| `core/auth` | OIDC providers, `AuthSession` facade, guards, callback page | Login/logout, session signals, role checks | Leak `OidcSecurityService` to features |
| `core/config` | `AppConfig` type, `APP_CONFIG` token, loader | Load and validate runtime config before bootstrap | Read `window`/env in features |
| `core/errors`, `core/http` | interceptors, `ErrorHandler`, error model | Map HTTP/runtime errors once, notify, report | Show feature-specific UI |
| `core/layout` | shell, header, navigation, 404/403 pages | Authenticated frame and navigation by role | Contain business logic |
| `core/platform` | adapters over browser/Capacitor APIs | Hide platform differences behind an interface | Be bypassed by direct `Capacitor.*` calls |
| `shared/*` | presentational UI, schemas, pipes, pure helpers | Reusable building blocks | Inject API clients, stores, `Router` or `AuthSession` |
| `features/<f>/data` | `*Api`, DTOs, mappers, `*Store` | Backend contract and feature state | Render UI, navigate, open dialogs |
| `features/<f>/ui` | feature-private presentational components | Render inputs, emit outputs | Inject stores or API clients |
| `features/<f>/*-page` | routed components | Orchestrate: route inputs, store, dialogs, navigation | Be imported by another feature |

## Dependency Rule

| From \ May import | `shared` | `core` | same feature | other feature | `app.*` |
|---|---|---|---|---|---|
| `shared` | ✓ | ✗ (tokens like `APP_CONFIG` only) | ✗ | ✗ | ✗ |
| `core` | ✓ | ✓ | ✗ | ✗ | ✗ |
| `features/<f>` | ✓ | ✓ | ✓ | ✗ | ✗ |
| `app.routes.ts`, `app.config.ts`, `main.ts` | ✓ | ✓ | lazy `import()` only | lazy `import()` only | ✓ |

- Inside a feature: pages → `ui`, `data`; `ui` → `data/*.models.ts` only; `data` → `core/config`, `core/http`, `shared/data`.
- Two features need the same component → move it to `shared/ui`. Two features need the same state → move it to `core/<concern>` with an explicit owner. Two features need the same backend resource → keep one `*Api` in the owning feature and expose what the other needs through `core`, or promote it to `core/<domain>`.
- Enforce with ESLint (`eslint-plugin-boundaries` or `no-restricted-imports` path patterns) so violations fail CI.

## Bootstrap and Composition Root

```ts
// main.ts
loadAppConfig()
  .then((config) => bootstrapApplication(App, createAppConfig(config)))
  .catch((error: unknown) => renderBootstrapError(error));
```

```ts
// app.config.ts
export function createAppConfig(config: AppConfig): ApplicationConfig {
  return {
    providers: [
      provideBrowserGlobalErrorListeners(),
      { provide: APP_CONFIG, useValue: config },
      { provide: ErrorHandler, useClass: AppErrorHandler },
      provideRouter(APP_ROUTES, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })),
      { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
      provideHttpClient(withInterceptors([correlationIdInterceptor, authInterceptor(), apiErrorInterceptor])),
      provideAppAuth(config.auth, config.apiBaseUrl),
      provideAppI18n(config.i18n),
    ],
  };
}
```

- Zoneless and OnPush are the defaults; don't add `provideZoneChangeDetection` or `provideZonelessChangeDetection`.
- Group related providers in `provideX()` functions (`provideAppAuth`, `provideAppI18n`) living next to their concern in `core/`. `app.config.ts` stays a readable list.
- Interceptor order matters: they run in array order on the request and in reverse order on the response. Correlation id first, then the auth token, then error mapping (closest to the backend, so it sees the raw error and the request headers).
- No `APP_INITIALIZER`. Use `provideAppInitializer(() => …)` only for work that must finish before first render and can't be done in `main.ts`.

## Runtime Configuration

- `AppConfig` is a typed `interface` in `core/config/app-config.ts`; `APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG')`.
- `loadAppConfig()` fetches `config.json` (relative URL, works for web and Capacitor), validates required keys, and fails fast with a readable error page.
- **Web/container:** the image ships `config.template.json` with `${VAR}` placeholders; the entrypoint runs `envsubst` to produce `config.json`. One image for dev/staging/prod. Serve `config.json` with `Cache-Control: no-store`.
- **Mobile (Capacitor):** config is bundled per build flavor (`angular.json` configuration copies `config/<flavor>.json` to `config.json`). See `angular-capacitor-mobile`.
- Adding a setting: `AppConfig` type → `config.template.json` → local `public/config.json` → deployment variables (and mobile flavors). Keep these four in sync in the same change.
- Config contains only public values (API base URLs, OIDC authority and public client id, telemetry connection string, feature flags). Never secrets.

## Routing

```ts
export const APP_ROUTES: Routes = [
  { path: 'auth/callback', canActivate: [authCallbackGuard], loadComponent: () => import('./core/auth/auth-callback-page/auth-callback-page').then((m) => m.AuthCallbackPage) },
  { path: 'forbidden', title: 'common.forbidden.title', loadComponent: () => import('./core/layout/forbidden-page/forbidden-page').then((m) => m.ForbiddenPage) },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'users' },
      { path: 'users', canMatch: [roleGuard(ROLES.userAdmin)], loadChildren: () => import('./features/users/users.routes').then((m) => m.USERS_ROUTES) },
    ],
  },
  { path: '**', title: 'common.notFound.title', loadComponent: () => import('./core/layout/not-found-page/not-found-page').then((m) => m.NotFoundPage) },
];
```

- Feature routes file: `''` → list page, `new` → create, `:id` → detail, `:id/edit` → update. Single pages use `loadComponent`.
- Route params, query params and resolved data bind to component inputs (`withComponentInputBinding()`): `readonly userId = input.required<string>()`. Don't inject `ActivatedRoute` in new code unless you need streams of fragments/outlets.
- `paramsInheritanceStrategy` is `'always'` by default (v22): child routes see parent params as inputs.
- Guards and resolvers are functions. Guards return `boolean | UrlTree | RedirectCommand` (or Observable/Promise of them); deny = `inject(Router).createUrlTree(['/forbidden'])`. `canMatch` receives `(route, segments, currentSnapshot)`.
- Prefer a loading state in the page (resource) over a resolver. Use a resolver only when the page can't render meaningfully without the data.
- Every route has a translated `title` key; `TranslatedTitleStrategy` resolves it.
- Paths are kebab-case and stable; they're part of the public URL contract (bookmarks, deep links, mobile App Links).

## Data Access per Feature

| Kind | Example | Scope | Pattern |
|---|---|---|---|
| API client | `UsersApi` | `@Service()` (root, stateless) | One per backend resource. Typed methods returning `Observable<T>`. URL from `APP_CONFIG` + path constant. No UI concerns. |
| DTOs | `user.models.ts` | — | `interface`s mirroring the backend contract 1:1 (ideally generated from OpenAPI). |
| Mappers | `user.mappers.ts` | — | Pure functions DTO ↔ view model / form model. |
| Feature store | `UsersStore` | `@Service({ autoProvided: false })` provided in the feature route | Private signals for query state (page, filter, sort), `httpResource` for reads, intent methods for writes that call the API and `reload()`. Exposes read-only signals and `computed`s. |
| App store | `SessionPreferences` in `core/` | `@Service()` | Cross-feature state with a clear owner. |

- **State policy (escalate only when needed):** component `signal` → feature store (route-scoped) → core store. Adopt `@ngrx/signals` (MIT) only when several features share complex state with many derived views; never "just in case".
- IDs exposed to the UI are the backend's public identifiers (GUID/ULID strings). Paging contract: `PagedResult<T> { items: readonly T[]; totalCount: number }` + request `{ page, pageSize, sort?, filter? }` in `shared/data`.

## Authentication and Authorization

- OIDC Authorization Code Flow + PKCE via `angular-auth-oidc-client` (MIT, OpenID-certified), configured in `core/auth/auth.providers.ts` from `AppConfig.auth`. Details in the `angular-oidc-auth` skill.
- `AuthSession` (facade) exposes `isAuthenticated`, `user`, `roles` as signals and `login()`, `logout()`, `hasRole()`, `hasAnyRole()`. Features, guards and the shell depend on `AuthSession`, never on the library.
- `authGuard` protects the shell; `roleGuard(...roles)` (a guard factory) protects features with `canMatch`. Navigation items declare the same role constants as their route guards (`core/auth/roles.ts`).
- Access tokens are attached only to configured API base URLs (`secureRoutes`). Never send tokens to third-party hosts.

## i18n

- Transloco is configured once in `core/i18n` (`provideAppI18n`): available languages, default/fallback language, HTTP loader reading `public/i18n`, missing-key handler that logs in dev.
- Each feature declares a scope in its routes (`provideTranslocoScope('users')`) with files in `public/i18n/users/<lang>.json`; the scope is loaded with the lazy chunk.
- Language selection is persisted through a `core/platform` storage adapter and applied on bootstrap; `<html lang>` and `LOCALE_ID`-dependent formatting follow the active language.

## UI Libraries

- Angular Material + CDK for components, dialogs, snackbars, tables and overlays; **Angular Aria** for headless accessible widgets with custom design. All MIT.
- Advanced needs stay free/OSS: tables with `mat-table` + CDK virtual scroll (AG Grid Community, MIT, if a real data grid is required); charts with Chart.js or ECharts. No commercial UI suites.
- Wrap repeated library configuration (dialog defaults, snackbar options, table paging) in `shared/ui` components or `core` providers instead of copying it.

## Rendering Strategy

- Authenticated business apps and Capacitor apps are **client-side rendered** (`ng new --ssr=false`).
- Public, SEO-relevant sites use `@angular/ssr` with prerendering or SSR + incremental hydration (default in v22). Keep code SSR-safe anyway: access `window`, `document`, `localStorage` only through injected tokens or `core/platform` adapters, and DOM work in `afterNextRender`.

## Mobile (Capacitor)

- The same Angular app is packaged for Android and iOS with Capacitor; no separate codebase.
- Native APIs (status bar, back button, deep links, secure storage, network, share, camera) are reached only through adapters in `core/platform`, provided with a web implementation and a native implementation chosen by `Capacitor.isNativePlatform()` at composition time.
- See the `angular-capacitor-mobile` skill.

## Micro-frontends

- Default is one deployable app per product. Split into micro-frontends only when independent teams must release independently; then use Native Federation (`@angular-architects/native-federation`, MIT) and keep each remote following this same standard.

## Legacy Exceptions

- Existing `core/pages/share` layouts, `.component.ts` names, Jest/Karma suites, Reactive Forms and `NgModule` wrappers stay until a dedicated refactor. New code in such a repo follows the repo's existing layout and this standard's coding rules.
- Wrapper `NgModule`s are allowed only to lazy-load a third-party library that still forces module-based routes.
