---
description: 'Angular 22 / TypeScript coding standard (single source of truth): platform and compiler strictness, file and symbol naming (modern style guide, no type suffixes), types, class members, components (signals, host object, OnPush by default), templates (control flow, @let, @defer), signals, resources and RxJS, Signal Forms, HTTP and errors, Transloco i18n, styles, accessibility (WCAG 2.2 AA), performance, security, comments and commits.'
applyTo: '**/src/**/*.ts, **/src/**/*.html, **/src/**/*.scss, **/src/**/*.css'
---

# Angular / TypeScript Coding Standard

Companion instructions: `angular-architecture`, `angular-solid-design`, `angular-testing`.
Companion skills: `angular-scaffold-app`, `angular-add-feature`, `angular-write-tests`, `angular-i18n-transloco`, `angular-oidc-auth`, `angular-e2e-playwright`, `angular-capacitor-mobile`.

## Precedence

- `.editorconfig`, `tsconfig*.json`, `angular.json`, ESLint and Prettier config in the repository win on formatting.
- **Modern target, legacy tolerated.** New code follows this standard. When you edit a file that uses a legacy API (`@Input()`, `EventEmitter`, `*ngIf`, constructor DI, `.component.ts` names, Reactive Forms), keep that file consistent. Don't migrate it as a drive-by change; use the official `ng generate @angular/core:<migration>` schematics in a dedicated change.
- When this standard and the official [Angular style guide](https://angular.dev/style-guide) disagree, this standard wins inside the organization.

## Platform

- Angular **22.x** (latest major), standalone APIs only, **zoneless** (no `zone.js` in new apps), CLI builder `@angular/build` (esbuild + Vite).
- TypeScript version required by the Angular major (v22 drops TypeScript ≤ 5.9).
- `tsconfig.json`: `strict`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `noImplicitReturns`, `noFallthroughCasesInSwitch`. `angularCompilerOptions`: `strictTemplates`, `strictInjectionParameters`, `strictInputAccessModifiers`, `strictStandalone`, and extended diagnostics as errors (`nullishCoalescingNotNullable`, `optionalChainNotNullable`, `uninvokedFunctionInEventBinding`, `unusedStandaloneImports`). Never relax them.
- Fix compiler and lint warnings instead of suppressing them. A suppression (`// eslint-disable-next-line <rule>`, `@ts-expect-error`) needs a one-line justification. `@ts-ignore` is forbidden.
- Lint with `angular-eslint` (recommended + template accessibility rules); format with Prettier.

## Files and Folders

- File and folder names are `kebab-case`. File name matches the main identifier inside: `UserList` → `user-list.ts`.
- One concept per file. A component has `<name>.ts`, `<name>.html`, `<name>.scss` and `<name>.spec.ts` in the same folder. Inline `template`/`styles` only for small components (≤ ~15 template lines, no styles beyond a few rules).
- Tests live next to the code under test (`user-list.spec.ts`). No central `tests/` folder.
- No barrel `index.ts` files inside an application (they hide dependencies and create cycles). Libraries expose one `public-api.ts`.
- Avoid generic names: no `utils.ts`, `helpers.ts`, `common.ts`, `misc/`. Name the theme (`date-range.ts`, `currency-format.ts`).

| Artifact | Class / symbol | File |
|---|---|---|
| Routed component (page) | `UserListPage` | `user-list-page.ts` |
| Presentational component | `UserCard` | `user-card.ts` |
| Dialog component | `ConfirmDialog` | `confirm-dialog.ts` |
| Form component | `UserForm` | `user-form.ts` |
| HTTP client service | `UsersApi` | `users-api.ts` |
| State service | `UsersStore` | `users-store.ts` |
| Facade / adapter over a library or platform | `AuthSession`, `ToastNotifier`, `DevicePlatform` | `auth-session.ts` |
| Functional guard / resolver / interceptor | `authGuard`, `userResolver`, `apiErrorInterceptor` | `auth-guard.ts`, `user-resolver.ts`, `api-error-interceptor.ts` |
| Pipe | `RoleNamePipe` | `role-name-pipe.ts` |
| Directive | `Tooltip` (selector `[appTooltip]`) | `tooltip.ts` |
| Models / DTOs of one feature | `UserResponse`, `CreateUserRequest` | `user.models.ts` |
| Enum / const-object union | `UserStatus` | `user-status.ts` |
| Signal Forms schema | `userSchema` | `user-schema.ts` |
| Feature routes | `USERS_ROUTES` | `users.routes.ts` |
| Injection token | `APP_CONFIG` | `app-config.ts` |
| Constants | `PAGE_SIZES` | `paging.constants.ts` |

The role word (`Page`, `Dialog`, `Form`, `Api`, `Store`, `Pipe`, `Guard`) describes **what the class does**, not the Angular decorator type. Never add `Component`, `Service`, `Directive` or `Module` as a suffix in new code.

## Naming

Names describe what a thing is and what it's for. A long, descriptive name beats a short, ambiguous one.

| Element | Convention | Example |
|---|---|---|
| Class, type alias, interface, enum | PascalCase, **no `I` prefix** | `UserResponse`, `PagedResult<T>` |
| Methods, properties, variables, signals | camelCase | `loadUsers()`, `selectedTenant` |
| Functional guard / interceptor / resolver | camelCase + role | `adminGuard`, `apiErrorInterceptor` |
| Route arrays, injection tokens, module-level constants | UPPER_SNAKE_CASE | `USERS_ROUTES`, `APP_CONFIG` |
| Component selector | `<prefix>-` + kebab-case (default prefix `app`) | `app-user-card` |
| Directive attribute selector | `<prefix>` + camelCase | `[appAutofocus]` |
| i18n keys | `<scope>.<section>.<key>` camelCase segments | `users.actions.resendInvite` |
| Observable | `$` suffix | `userChanges$` |
| Boolean | `is` / `has` / `can` / `should` prefix | `isLoading`, `canEdit` |

Method names are verb + noun in domain language:
- `get…` returns data (Observable/Promise for I/O). `load…` fetches and stores in state. `find…` may return `undefined`. `is…`/`has…`/`can…` return `boolean`.
- Commands use intent verbs: `create`, `update`, `delete`, `assign`, `archive`, `toggle`.
- Template event handlers are named for **what they do**, not the event: `(click)="deleteUser(user)"`, not `onClick()`/`handleClick()`. A dispatcher name (`handleKeydown`) is fine only when it delegates to well-named methods.
- No abbreviations except well-known ones (`id`, `url`, `uri`, `dto`, `api`, `i18n`).
- No underscore prefixes. The writable signal behind a public read-only one uses the `#` private field or a descriptive name (`#users = signal(...)`, `readonly users = this.#users.asReadonly()`).

## Types

- Explicit return types on every public method and exported function. Let inference work for locals and obvious field initializers.
- No `any`. Use `unknown` and narrow it, a generic, or a proper type. `HttpClient` calls are always typed: `http.get<UserResponse>(…)`.
- Contracts (requests, responses, view models) are `interface`s with `readonly` properties. Optional properties use `?`.
- Closed sets: string-literal unions (`'success' | 'error'`) or a `const` object + derived union. Use `enum` (string values) only when interop with a generated API client requires it.
- No non-null assertion (`!`) except where the framework guarantees definite assignment (`viewChild.required`). Prefer optional chaining and `??`.
- `readonly T[]` for inputs and state you don't mutate. `satisfies` to type-check literals without widening.
- Generate DTOs from the backend OpenAPI document when available (`openapi-typescript`, MIT) instead of hand-writing them.

## Classes and Members

- Dependency injection with `inject()` in field initializers: `private readonly usersApi = inject(UsersApi)`. No constructor injection in new code.
- Visibility:
  - `protected` for members used **only by the template** (signals, computed, handlers).
  - `public` (no modifier in components; explicit `public` in services) only for the real public API: inputs, outputs, models, queries, and methods other classes call.
  - `private` (or `#private`) for everything else.
- `readonly` on everything Angular initializes or you never reassign: `input()`, `output()`, `model()`, queries, injected deps, signals, forms.
- Member order: injected dependencies → inputs / models / outputs / queries → public state → protected template state (signals, computed, forms) → private state → constructor (only for `effect()`s) → lifecycle hooks → public methods → protected handlers → private methods.
- Lifecycle hooks implement their interface (`implements OnInit`) and only call well-named methods.
- No magic strings or numbers: `const`, `static readonly` or `*.constants.ts`. Roles, API paths and page sizes are named constants.

## Functions

- One job per function. If the name needs "And", split it.
- Aim for under 20 lines, 40 as the ceiling. At most 3 parameters; group more into an options object.
- No boolean flag parameters that switch behavior. Write two functions.
- Guard clauses and early returns. Max nesting depth 2.
- Pure helpers (no `this`) are module-level functions, not private methods, so they can be tested without TestBed.
- `const` by default, never `var`. Immutable updates (`[...items, item]`, `{ ...user, name }`, `signal.update(…)`).
- Array methods (`map`, `filter`, `some`, `find`, `toSorted`) over manual loops when they express intent. Strict equality only.

## Components

- Standalone by default: **never write `standalone: true`**.
- **OnPush is the default in Angular 22: don't set `changeDetection`.** Use `ChangeDetectionStrategy.Eager` only for a component wrapping a third-party widget that mutates state outside signals, with a comment saying why.
- Signal APIs only: `input()`, `input.required()`, `input({ transform })`, `output()`, `model()` for two-way binding, `viewChild()`, `viewChildren()`, `contentChild()`, `contentChildren()`.
- Host bindings and listeners go in the `host` object of `@Component`/`@Directive`. No `@HostBinding`/`@HostListener`.

  ```ts
  @Component({
    selector: 'app-user-card',
    templateUrl: './user-card.html',
    styleUrl: './user-card.scss',
    host: { role: 'article', '[class.is-selected]': 'selected()', '(keydown.enter)': 'select()' },
  })
  export class UserCard {
    readonly user = input.required<UserResponse>();
    readonly selected = input(false);
    readonly selectedChange = output<UserResponse>();

    protected readonly fullName = computed(() => `${this.user().firstName} ${this.user().lastName}`);

    protected select(): void {
      this.selectedChange.emit(this.user());
    }
  }
  ```

- `imports: [...]` lists only what the template uses. Never import `CommonModule` or `BrowserModule`.
- Local state in `signal()`; derived state in `computed()`; state derived from inputs that the user can also edit in `linkedSignal()`.
- `effect()` only to sync with non-reactive APIs (DOM, storage, third-party widgets, logging). Never use it to set other signals; use `computed`/`linkedSignal` instead. DOM work after render: `afterNextRender` / `afterRenderEffect`.
- Never mutate an input. Emit an output, update a `model()`, or update a store.
- Routed components (pages) orchestrate: route inputs, stores, navigation, dialogs. Presentational components only receive inputs and emit outputs; they don't inject API clients, stores or `Router`.
- Static images use `NgOptimizedImage` (`ngSrc`, `width`/`height` or `fill`, `priority` for the LCP image). Not for inline base64.

## Templates

- Built-in control flow only: `@if`/`@else if`/`@else`, `@for (item of items(); track item.id) { } @empty { }`, `@switch`. `track` uses a stable identity, never `$index` when items have ids.
- `@let` for values reused in a template (`@let user = selectedUser();`). It doesn't replace `computed()` for logic.
- `@defer` for below-the-fold or heavy UI (charts, editors) with an explicit trigger (`on viewport`, `on interaction`, `on idle`) plus `@placeholder`/`@loading`. Don't defer above-the-fold content.
- Keep logic out of templates: simple expressions and signal reads are fine; anything beyond that is a `computed()` or a pure pipe. No calls with side effects.
- `[class.x]`, `[class]="{…}"`, `[style.x]` bindings. No `ngClass`/`ngStyle`.
- Every user-visible text goes through Transloco (`*transloco` directive or `transloco` pipe). No hard-coded literals, including `aria-label`, `title`, `alt` and placeholders.
- Use `===`/`!==`. Don't call signals you don't need: bind `[value]="name()"`, not the signal itself, unless the input expects a signal.
- Stable test hooks: `data-testid` only where role/label selectors are ambiguous.

## Signals, Resources and RxJS

- **Signals** for synchronous state. **Resources** for async data that depends on signals. **RxJS** for event streams that need operators (websockets, complex retry/combination, `exhaustMap` submissions).
- Reading data:
  - `httpResource<T>(() => url-or-request)` in stores/pages for GET data driven by signals (filters, route inputs). Expose `value`, `isLoading`, `error`, `hasValue()`; call `reload()` after writes.
  - `resource({ params, loader })` for Promise-based loaders; `rxResource({ params, stream })` to reuse an Observable API.
  - `debounced(signal, ms)` (or `debounceTime` in RxJS) before hitting the backend from user typing.
- Writes (POST/PUT/DELETE) are Observable methods on the `*Api` service, triggered by user intent. Handle them with `firstValueFrom` in an `async` method or with RxJS in the store; don't model writes as resources.
- Bridge with `toSignal()` / `toObservable()`. Prefer, in order: resource → `toSignal()` → `async` pipe → `subscribe` with `takeUntilDestroyed()`. Every manual subscription has a cleanup strategy.
- Never nest `subscribe`. Compose with `switchMap` (latest wins), `concatMap` (ordered writes), `mergeMap` (parallel independent), `exhaustMap` (ignore while busy), `forkJoin` (parallel, wait all).
- Reset loading flags in `finalize()` (RxJS) or `try/finally` (async), not in both branches.
- Stores expose read-only state (`asReadonly()`, `computed`) and intent methods. Don't expose `Subject`/`BehaviorSubject`; never use `signal.mutate`.

## Forms

- **Signal Forms** (`@angular/forms/signals`) for every new form:
  - The model is a `signal<FormModel>()`; build the tree with `form(model, schemaFn, { submission })`.
  - Validation lives in the schema (`required`, `email`, `min`, `max`, `minLength`, `pattern`, `validate`, `validateAsync`/`validateHttp` with `debounce`). Reusable rules are exported `schema()` functions in the feature (`user-schema.ts`).
  - Bind with `[formField]="userForm.email"`; bind the `<form>` with `[formRoot]` and handle submit in `submission.action`; focus the first error in `onInvalid`.
  - Show errors from `field().errors()` only when `touched()`; translate `kind` → message via i18n keys.
  - Custom controls implement `FormValueControl<T>` / `FormCheckboxControl`.
- Map the form model → request DTO in a pure function (`toCreateUserRequest(model)`); never send the form value blindly.
- Reactive Forms (typed, `NonNullableFormBuilder`) remain for existing forms; bridge with `SignalFormControl` from `@angular/forms/signals/compat` when mixing. No template-driven forms beyond a single search box.

## HTTP and Error Handling

- Only `*Api` services (in a feature's `data/` folder or `core/`) call `HttpClient`. Components and stores never inject `HttpClient` (except `httpResource` inside a store).
- `provideHttpClient(withInterceptors([...]))`. Fetch is the default backend; use `withXhr()` only when upload progress is required (`reportUploadProgress`).
- Build URLs from the typed runtime config (`inject(APP_CONFIG).apiBaseUrl`) + versioned path constant (`/api/v1/users`). Query strings with `HttpParams`, never string concatenation of user input.
- Errors are handled once, centrally: an `apiErrorInterceptor` maps `HttpErrorResponse` → `AppError` (status, translated message key, correlation id), notifies the user through `ToastNotifier`, reports it, and rethrows. `provideBrowserGlobalErrorListeners()` + a custom `ErrorHandler` catch the rest.
- Components only restore UI state on error; they don't show a second toast. Use `catchError(() => EMPTY)` after the call (before `finalize`) or `try/catch` around `firstValueFrom`.
- Where the installed 22.x minor provides `@boundary` blocks (ErrorBoundary), wrap independent widgets so one failing widget doesn't break the page; otherwise render an error state from the resource's `error()`.
- No `console.*` in production code; use the logger abstraction (`AppLogger`) so the sink can be swapped (console in dev, telemetry in prod).

## i18n (Transloco)

- Runtime i18n with Transloco (`@jsverse/transloco`). JSON files under `public/i18n/<lang>.json` (global) and `public/i18n/<scope>/<lang>.json` (per feature scope, lazy-loaded with the route).
- Keys `<scope>.<section>.<key>`; shared keys under `common.`. Every key exists in **every** language file in the same change; CI runs `transloco-keys-manager find --emit-error-on-extra-keys`.
- Templates: `*transloco="let t; prefix: 'users'"` for many keys, `| transloco` for a few. TypeScript: `translateSignal('users.title')` for reactive text, `TranslocoService.translate()` only for one-off strings (toasts, dialog data).
- Dates, numbers and currencies through Transloco Locale pipes or Angular `DatePipe`/`DecimalPipe` with the active locale; never format manually.

## Styles

- SCSS, component-scoped (`styleUrl`). Global styles only in `src/styles.scss` and theme files.
- Theme Angular Material with `mat.theme()` and system tokens (`--mat-sys-*`). Colors, spacing and typography come from CSS custom properties; no hard-coded hex colors in components.
- No `::ng-deep`, `!important` or `ViewEncapsulation.None` in new code. Override Material through its token mixins (`mat.button-overrides(...)`).
- Layout with CSS grid/flex and container queries; respect `prefers-reduced-motion` and `prefers-color-scheme`.
- Animations with native CSS and `animate.enter` / `animate.leave`; don't add `@angular/animations` to new code.

## Accessibility

- Every screen meets **WCAG 2.2 AA** and passes **axe** checks (unit-level with `angular-eslint` template rules, E2E with `@axe-core/playwright`).
- Semantic HTML first: `<button type="button">` for actions, `<a>` for navigation, real `<label>`s, headings in order, landmarks.
- Icon-only buttons have a translated `aria-label`; images have meaningful `alt` (or `alt=""` if decorative).
- Visible focus, logical tab order, focus moved to the dialog/heading on open and restored on close (CDK `FocusTrap`, Material dialogs). Announce async results with CDK `LiveAnnouncer`.
- Color contrast ≥ 4.5:1 (3:1 for large text and UI components); never convey state by color alone.
- Build custom widgets (tabs, listbox, menu, tree, combobox) on **Angular Aria** or CDK primitives, not from scratch.

## Performance

- Every feature route is lazy (`loadChildren`/`loadComponent`); heavy UI is `@defer`red; heavy rarely-used services use `injectAsync()`.
- Keep `angular.json` `budgets` enabled (initial ≤ 500 kB warning / 1 MB error by default); a PR that breaks a budget is fixed, not re-budgeted, unless justified.
- `track` on every `@for`; virtual scrolling (`cdk-virtual-scroll-viewport`) for long lists; pagination on the server.
- Avoid expensive work in `computed()` over large arrays without memoized inputs; precompute in the store.

## Security

- Never use `bypassSecurityTrust*` or bind `[innerHTML]` with API or user data. Angular sanitizes by default; keep it that way.
- Enable `"security": { "autoCsp": true }` in `angular.json` for production builds, and serve a strict `Content-Security-Policy`.
- No secrets, client secrets or credentials in source, `environment*.ts` or `public/config.json`. Public client IDs and URLs are configuration, not secrets.
- Authentication only through the OIDC library and its interceptor (see `angular-oidc-auth`). Never hand-roll token storage in `localStorage`.
- Route guards and hidden buttons are UX only. The backend authorizes every request.
- Encode user input via `HttpParams` and typed requests. Don't log PII or tokens.
- Third-party dependencies: free/OSS licenses only (MIT, Apache-2.0, BSD, ISC, MPL-2.0); run `npm audit` in CI.

## Comments

- Code explains itself. A comment says **why** (business rule, workaround, external constraint), in one short line.
- No commented-out code, no `TODO` without a work item (`// TODO #12345: …`).
- JSDoc only on the public API of shared libraries and on exported `shared/` utilities.

## Git

- Commit message: `#<work-item>: <type>[(<scope>)][!]: <description>`.
- Types: `feat`, `fix`, `test`, `refactor`, `style`, `docs`, `build`, `ci`, `perf`, `revert`, `chore`.
- One logical change per commit; tests in the same commit as the code they cover.
