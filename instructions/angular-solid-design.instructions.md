---
description: 'SOLID and design principles for Angular 22 / TypeScript mapped to modern primitives (signals, resources, functional guards and interceptors, injection tokens, Signal Forms schemas), a catalog of the patterns used in the reference architecture (facade, signal store, API client, adapter/port, strategy map, mapper, provider function, presentational/routed split), when NOT to apply them, and code smells with their refactor.'
applyTo: '**/src/app/**/*.ts'
---

# Angular SOLID and Design Principles

Companion instructions: `typescript-angular` (coding rules), `angular-architecture` (layers and folders), `angular-testing` (how each pattern is tested).

Design for the change that is likely, not the one that is imaginable. Every abstraction must pay for itself in testability, replaceability or readability **now**.

## SOLID Mapped to Angular

### S — Single Responsibility

One reason to change per unit.

| Unit | Its one responsibility | Typical violation |
|---|---|---|
| Routed page | Orchestrate a screen: read route inputs, call store intents, open dialogs, navigate | Builds URLs, maps DTOs, formats dates, holds paging logic |
| Presentational component | Render inputs, emit outputs | Injects `HttpClient`, store or `Router` |
| `*Api` | Speak the backend contract for one resource | Caches, shows toasts, navigates |
| `*Store` | Own one feature's state and its intents | Talks to several unrelated backends, renders messages |
| Facade (`AuthSession`) | Hide one library behind an app vocabulary | Also handles theming, logging, navigation |
| Interceptor | One cross-cutting HTTP concern | Adds auth **and** maps errors **and** logs |
| Mapper | Translate between two shapes | Performs I/O |

Signals of a split: the spec needs more than ~4 unrelated providers; the template has more than ~150 lines or several independent `@if` blocks with their own state; a class has methods that never touch each other's fields.

### O — Open/Closed

Extend by adding, not by editing a growing `switch`.

```ts
// Strategy map: add a status by adding an entry, not a branch.
const STATUS_BADGES: Record<OrderStatus, StatusBadge> = {
  pending: { labelKey: 'orders.status.pending', tone: 'warning' },
  paid: { labelKey: 'orders.status.paid', tone: 'success' },
  cancelled: { labelKey: 'orders.status.cancelled', tone: 'neutral' },
};
```

- Multi-providers / `InjectionToken<readonly T[]>` for plug-in lists (navigation items, dashboard widgets, file exporters).
- Interceptor arrays (`withInterceptors([...])`) and guard arrays extend behavior without touching existing functions.
- Content projection (`<ng-content select="…">`) and `ng-template` inputs extend a component's rendering without new inputs for each variant.
- Signal Forms: compose reusable schema functions (`apply(path.address, addressSchema)`) instead of editing one huge schema.

### L — Liskov Substitution

Any implementation of a port must honor the same contract.

- Web and native adapters of `SecureStorage`, `ExternalBrowser`, `NetworkStatus` behave identically from the caller's view (same errors, same async shape, same empty values). If the web version can't do something, it returns a documented neutral result; it doesn't throw where the native one succeeds.
- Test fakes implement the full port, not just the method a test needs, so they can't drift from production.
- Custom form controls implementing `FormValueControl<T>` must update `value` exactly like a native control (touched/dirty semantics included).

### I — Interface Segregation

Small, role-based contracts.

- Expose **read-only signals** (`asReadonly()`, `computed`) and **intent methods**; never the writable signal or the `Subject`.
- Split read and write needs when consumers differ: `UserLookup` (search for a picker) vs `UsersStore` (CRUD screen).
- Components get the narrowest input: `user = input.required<UserSummary>()`, not the whole store or a 30-field DTO.
- Ports declare what the feature needs (`readonly online: Signal<boolean>`), not everything the plugin offers.

### D — Dependency Inversion

Depend on app-owned abstractions at volatile boundaries.

- Third-party libraries with app-wide reach (OIDC, notifications, analytics, Capacitor plugins, storage) are reached through an app facade or port in `core/`. Features import `AuthSession`, never `OidcSecurityService`.
- Abstract class as DI token for ports with several implementations: `{ provide: SecureStorage, useClass: NativeSecureStorage }`. Abstract classes are both type and token, so there's no separate `InjectionToken`.
- `InjectionToken<T>` for values and functions (`APP_CONFIG`, `NAV_ITEMS`, `CLOCK`).
- Choose implementations in one place (`provideX()` in `core`, called from `app.config.ts`), never with `if (platform)` inside features.

## Pattern Catalog

| Pattern | Use when | Angular 22 shape | Where |
|---|---|---|---|
| API client | Any backend resource | `@Service()` class with typed methods → `Observable<T>`; base URL from `APP_CONFIG` | `features/<f>/data/*-api.ts` |
| Signal store | A feature has state shared by several components or survives navigation inside the feature | `@Service({ autoProvided: false })` provided in the feature route; private `signal`s, `httpResource`/`rxResource` for reads, intent methods for writes, `computed` view models | `features/<f>/data/*-store.ts` |
| Resource in component | Data used by one page only | `httpResource(() => …)` / `rxResource({ params, stream })` in the page | page component |
| Facade | Wrap a library/subsystem with an app vocabulary | `@Service()` exposing signals + intents | `core/<concern>/` |
| Port + adapters | Behavior differs per platform or environment (web vs Capacitor, real vs fake) | Abstract class token + 2 implementations + `provideX()` selector | `core/platform/` |
| Provider function | A concern needs several providers | `export function provideAppI18n(...): EnvironmentProviders` with `makeEnvironmentProviders` | next to the concern |
| Functional guard / guard factory | Route access rules | `CanActivateFn` / `CanMatchFn`; factory `roleGuard(...roles)` returning a guard | `core/auth/` or feature |
| Functional interceptor | Cross-cutting HTTP concern | `HttpInterceptorFn`, one concern each | `core/http/`, `core/errors/` |
| Mapper | DTO ↔ view model ↔ form model | Pure exported functions, no DI | `features/<f>/data/*.mappers.ts` |
| Strategy map | Variants by a discriminator | `Record<Union, Strategy>` const or multi-provider token | where the variants live |
| Schema reuse | Same validation in several forms | `schema<T>((path) => …)` exported and `apply()`'d | `shared/forms/` or feature `data/` |
| Presentational / routed split | Any screen | Routed page orchestrates; `ui/` components are input/output only | feature folder |
| Custom form control | Reusable input not covered by Material | Component implementing `FormValueControl<T>` (`value = model<T>()`) | `shared/forms/` |
| Discriminated union | State with exclusive shapes | `type LoadState<T> = { status: 'idle' } \| { status: 'ok'; data: T } \| …` + exhaustive `switch` | models |

### Signal Store Shape

```ts
@Service({ autoProvided: false })
export class UsersStore {
  readonly #api = inject(UsersApi);
  readonly #query = signal<UserQuery>({ page: 1, pageSize: 20, search: '' });

  readonly query = this.#query.asReadonly();
  readonly users = rxResource({
    params: () => this.#query(),
    stream: ({ params }) => this.#api.getUsers(params),
  });
  readonly isEmpty = computed(() => this.users.hasValue() && this.users.value().items.length === 0);

  search(term: string): void {
    this.#query.update((query) => ({ ...query, search: term, page: 1 }));
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.#api.deleteUser(id));
    this.users.reload();
  }
}
```

Rules: state is private and writable only through intents; reads are resources or `computed`; writes return `Promise`/`Observable` so the page decides on toasts and navigation; no `effect` to copy state between signals (use `computed`/`linkedSignal`).

### Port and Adapters

```ts
export abstract class ExternalBrowser {
  abstract open(url: string): Promise<void>;
}

export class WebExternalBrowser extends ExternalBrowser {
  readonly #document = inject(DOCUMENT);
  async open(url: string): Promise<void> {
    this.#document.defaultView?.open(url, '_blank', 'noopener');
  }
}

export function providePlatformAdapters(): EnvironmentProviders {
  const native = Capacitor.isNativePlatform();
  return makeEnvironmentProviders([
    { provide: ExternalBrowser, useClass: native ? NativeExternalBrowser : WebExternalBrowser },
  ]);
}
```

## When NOT to Apply a Pattern

| Don't | Because | Instead |
|---|---|---|
| Store for a single page's data | Indirection without sharing | `httpResource` in the page |
| Facade over Angular's own APIs (`Router`, `HttpClient`, `Title`) | They are already stable abstractions and easy to test | Inject them directly (only `*Api` uses `HttpClient`) |
| Port with one implementation and no test need | Speculative generality | Concrete `@Service()`; extract a port when the second implementation appears |
| Generic `BaseApi<T>` / `BaseCrudPage<T>` inheritance | Couples features, hides behavior, breaks when one resource differs | Small duplicated API clients; shared pure helpers; composition |
| `@ngrx/store`/signals store library for simple CRUD | Ceremony | Plain signal store service; adopt `@ngrx/signals` only for complex cross-feature state |
| Abstract `Mapper` class hierarchy | Mapping is a function | Exported pure functions |
| Event bus / global `Subject` for component communication | Hidden coupling, untestable flows | Inputs/outputs, shared store intent, router |
| Inheritance for UI variants | Fragile base class | Inputs, content projection, host directives |
| Wrapping every Material component | Maintenance cost, a11y regressions | Wrap only repeated configuration or composite patterns |

## Code Smells → Refactor

| Smell | Refactor |
|---|---|
| Component injects `HttpClient` | Move the call to the feature `*Api`; read via resource/store |
| `subscribe()` inside `subscribe()` / manual `unsubscribe` | `switchMap`/`concatMap`, `rxResource`, `toSignal`, `takeUntilDestroyed` |
| `effect()` that sets another signal | `computed` or `linkedSignal` |
| Writable signal or `Subject` exposed publicly | Private `#signal` + `asReadonly()` + intent methods |
| Same `if (isNative)` in several places | Port + adapters selected once in `provideX()` |
| `switch` on a status repeated across files | Strategy map or a pipe over a single map |
| DTO used directly in templates and forms | Mapper to view/form model in `data/*.mappers.ts` |
| Page > ~300 lines, template > ~150 lines | Extract presentational components into `ui/`, move logic into store |
| Feature imports another feature | Promote the shared piece to `shared/` (UI) or `core/` (state/service) |
| Hard-coded URL, role or text | `APP_CONFIG` + path constants, `roles.ts`, Transloco key |
| `any`, `as` casts on API responses | Typed DTOs (generate with `openapi-typescript`), narrow with type guards |
| Boolean input flags multiplying (`isCompact`, `isInline`, `isDense`) | Single union input (`variant = input<'compact' \| 'inline'>()`) or separate components |
| Copy-pasted validation across forms | Exported Signal Forms schema + `apply()` |
| `setTimeout` to "wait for change detection" | Signals/`computed`, `afterNextRender`, or fix the data flow |
| Constructor with logic or subscriptions | Field initializers with `inject()`, resources, `afterNextRender`; `ngOnInit` only for input-dependent setup |
| Large `shared/` folder of unrelated things | Move feature-specific items back into the feature; shared means used by 2+ features |

## Review Checklist

- [ ] Each class/function has one reason to change; names say what it does.
- [ ] Features depend on `core` facades/ports, not on third-party libraries with app-wide reach.
- [ ] State is private; consumers get read-only signals and intent methods.
- [ ] No pattern added without a current second use, test need or boundary to protect.
- [ ] Variants extend through maps, tokens, projection or composition, not `switch` growth or inheritance.
- [ ] Platform differences are decided once, at composition time.
