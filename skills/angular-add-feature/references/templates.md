# Feature Templates

Copy-paste templates for a CRUD feature in the feature-first layout. Replace `Asset`/`asset`/`assets`/`ASSETS` with the real names. Imports are omitted when obvious.

```
src/app/features/assets/
├── assets.routes.ts
├── data/
│   ├── asset.models.ts
│   ├── asset.mappers.ts
│   ├── asset-schema.ts
│   ├── assets-api.ts
│   └── assets-store.ts
├── ui/
│   └── asset-status-badge/asset-status-badge.ts | .scss | .spec.ts
├── asset-list-page/asset-list-page.ts | .html | .scss | .spec.ts
├── asset-detail-page/asset-detail-page.ts | .html | .spec.ts
└── asset-edit-page/asset-edit-page.ts | .html | .spec.ts
public/i18n/assets/en.json, es.json
```

## Models

`data/asset.models.ts`: mirror the backend contract. If the API publishes OpenAPI, generate types with `openapi-typescript` into `data/generated/` and re-export the ones the feature uses.

```ts
export type AssetStatus = 'active' | 'maintenance' | 'retired';

export interface AssetSummary {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly status: AssetStatus;
}

export interface AssetDetail extends AssetSummary {
  readonly description: string | null;
  readonly purchasedOn: string; // ISO 8601 date
  readonly updatedAt: string;
}

export interface AssetQuery {
  readonly page: number; // 1-based
  readonly pageSize: number;
  readonly search: string;
  readonly sort?: 'name' | '-name' | 'code' | '-code';
}

export interface CreateAssetRequest {
  readonly name: string;
  readonly code: string;
  readonly description: string | null;
  readonly purchasedOn: string;
}

export type UpdateAssetRequest = CreateAssetRequest & { readonly status: AssetStatus };

export interface AssetFormModel {
  name: string;
  code: string;
  description: string;
  purchasedOn: string;
  status: AssetStatus;
}
```

`PagedResult<T>` and paging constants live in `shared/data/paged-result.ts`:

```ts
export interface PagedResult<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

export const DEFAULT_PAGE_SIZE = 20;
export const PAGE_SIZE_OPTIONS: readonly number[] = [10, 20, 50];
```

## Mappers

`data/asset.mappers.ts`: pure functions, unit-tested without TestBed.

```ts
export const EMPTY_ASSET_FORM: AssetFormModel = { name: '', code: '', description: '', purchasedOn: '', status: 'active' };

export function toAssetFormModel(asset: AssetDetail): AssetFormModel {
  return {
    name: asset.name,
    code: asset.code,
    description: asset.description ?? '',
    purchasedOn: asset.purchasedOn,
    status: asset.status,
  };
}

export function toCreateAssetRequest(model: AssetFormModel): CreateAssetRequest {
  return {
    name: model.name.trim(),
    code: model.code.trim().toUpperCase(),
    description: model.description.trim() || null,
    purchasedOn: model.purchasedOn,
  };
}

export function toUpdateAssetRequest(model: AssetFormModel): UpdateAssetRequest {
  return { ...toCreateAssetRequest(model), status: model.status };
}
```

## Form Schema

`data/asset-schema.ts`: Signal Forms validation reused by create and update.

```ts
import { maxLength, pattern, required, schema } from '@angular/forms/signals';

export const ASSET_CODE_PATTERN = /^[A-Z0-9-]{3,20}$/i;

export const assetSchema = schema<AssetFormModel>((path) => {
  required(path.name);
  maxLength(path.name, 100);
  required(path.code);
  pattern(path.code, ASSET_CODE_PATTERN);
  maxLength(path.description, 500);
  required(path.purchasedOn);
});
```

Cross-field or server-side rules (`validate`, `validateHttp` with `debounce`) go in the same schema. Check the exact signatures against the installed `@angular/forms/signals` version.

## API Client

`data/assets-api.ts`: the only place that knows URLs and HTTP verbs for this resource.

```ts
const ASSETS_PATH = '/api/v1/assets';

@Service()
export class AssetsApi {
  readonly #http = inject(HttpClient);
  readonly #baseUrl = `${inject(APP_CONFIG).apiBaseUrl}${ASSETS_PATH}`;

  getAssets(query: AssetQuery): Observable<PagedResult<AssetSummary>> {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.search) {
      params = params.set('search', query.search);
    }
    if (query.sort) {
      params = params.set('sort', query.sort);
    }
    return this.#http.get<PagedResult<AssetSummary>>(this.#baseUrl, { params });
  }

  getAsset(id: string): Observable<AssetDetail> {
    return this.#http.get<AssetDetail>(`${this.#baseUrl}/${encodeURIComponent(id)}`);
  }

  createAsset(request: CreateAssetRequest): Observable<AssetDetail> {
    return this.#http.post<AssetDetail>(this.#baseUrl, request);
  }

  updateAsset(id: string, request: UpdateAssetRequest): Observable<AssetDetail> {
    return this.#http.put<AssetDetail>(`${this.#baseUrl}/${encodeURIComponent(id)}`, request);
  }

  deleteAsset(id: string): Observable<void> {
    return this.#http.delete<void>(`${this.#baseUrl}/${encodeURIComponent(id)}`);
  }
}
```

No `catchError` and no toasts here: `apiErrorInterceptor` maps and notifies errors, and pages show success messages.

## Store

`data/assets-store.ts`: route-scoped state for the list plus the write intents.

```ts
@Service({ autoProvided: false })
export class AssetsStore {
  readonly #api = inject(AssetsApi);
  readonly #query = signal<AssetQuery>({ page: 1, pageSize: DEFAULT_PAGE_SIZE, search: '' });

  readonly query = this.#query.asReadonly();
  readonly assets = rxResource({
    params: () => this.#query(),
    stream: ({ params }) => this.#api.getAssets(params),
  });
  readonly items = computed(() => (this.assets.hasValue() ? this.assets.value().items : []));
  readonly totalCount = computed(() => (this.assets.hasValue() ? this.assets.value().totalCount : 0));

  search(term: string): void {
    this.#query.update((query) => ({ ...query, search: term.trim(), page: 1 }));
  }

  changePage(page: number, pageSize: number): void {
    this.#query.update((query) => ({ ...query, page, pageSize }));
  }

  async create(model: AssetFormModel): Promise<AssetDetail> {
    const created = await firstValueFrom(this.#api.createAsset(toCreateAssetRequest(model)));
    this.assets.reload();
    return created;
  }

  async update(id: string, model: AssetFormModel): Promise<AssetDetail> {
    const updated = await firstValueFrom(this.#api.updateAsset(id, toUpdateAssetRequest(model)));
    this.assets.reload();
    return updated;
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.#api.deleteAsset(id));
    this.assets.reload();
  }
}
```

## Routes

`assets.routes.ts`:

```ts
export const ASSETS_ROUTES: Routes = [
  {
    path: '',
    providers: [AssetsStore, provideTranslocoScope('assets')],
    children: [
      { path: '', title: 'assets.list.title', loadComponent: () => import('./asset-list-page/asset-list-page').then((m) => m.AssetListPage) },
      { path: 'new', title: 'assets.edit.createTitle', canMatch: [roleGuard(ROLES.assetAdmin)], loadComponent: () => import('./asset-edit-page/asset-edit-page').then((m) => m.AssetEditPage) },
      { path: ':assetId', title: 'assets.detail.title', loadComponent: () => import('./asset-detail-page/asset-detail-page').then((m) => m.AssetDetailPage) },
      { path: ':assetId/edit', title: 'assets.edit.updateTitle', canMatch: [roleGuard(ROLES.assetAdmin)], loadComponent: () => import('./asset-edit-page/asset-edit-page').then((m) => m.AssetEditPage) },
    ],
  },
];
```

Register the feature inside the shell children in `app.routes.ts`, and add the navigation item to `app.navigation.ts` with the **same** roles:

```ts
// app.routes.ts
{ path: 'assets', canMatch: [roleGuard(ROLES.assetReader, ROLES.assetAdmin)], loadChildren: () => import('./features/assets/assets.routes').then((m) => m.ASSETS_ROUTES) },

// app.navigation.ts
{ path: '/assets', labelKey: 'common.nav.assets', icon: 'inventory_2', roles: [ROLES.assetReader, ROLES.assetAdmin] },
```

Add the role constants to `core/auth/roles.ts`.

## Presentational Component

`ui/asset-status-badge/asset-status-badge.ts`: inputs in, nothing injected.

```ts
const STATUS_TONES: Record<AssetStatus, 'success' | 'warning' | 'neutral'> = {
  active: 'success',
  maintenance: 'warning',
  retired: 'neutral',
};

@Component({
  selector: 'app-asset-status-badge',
  imports: [TranslocoPipe],
  template: `<span class="badge" [class]="'badge--' + tone()">{{ 'assets.status.' + status() | transloco }}</span>`,
  styleUrl: './asset-status-badge.scss',
})
export class AssetStatusBadge {
  readonly status = input.required<AssetStatus>();
  protected readonly tone = computed(() => STATUS_TONES[this.status()]);
}
```

## List Page

`asset-list-page/asset-list-page.ts`:

```ts
@Component({
  selector: 'app-asset-list-page',
  imports: [RouterLink, MatTableModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatProgressBarModule, TranslocoDirective, AssetStatusBadge, EmptyState],
  templateUrl: './asset-list-page.html',
  styleUrl: './asset-list-page.scss',
})
export class AssetListPage {
  readonly #store = inject(AssetsStore);
  readonly #session = inject(AuthSession);
  readonly #dialog = inject(MatDialog);
  readonly #notifier = inject(ToastNotifier);

  protected readonly displayedColumns = ['code', 'name', 'status', 'actions'];
  protected readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  protected readonly assets = this.#store.items;
  protected readonly totalCount = this.#store.totalCount;
  protected readonly query = this.#store.query;
  protected readonly isLoading = this.#store.assets.isLoading;
  protected readonly canManage = computed(() => this.#session.hasRole(ROLES.assetAdmin));

  protected search(term: string): void {
    this.#store.search(term);
  }

  protected changePage(event: PageEvent): void {
    this.#store.changePage(event.pageIndex + 1, event.pageSize);
  }

  protected async deleteAsset(asset: AssetSummary): Promise<void> {
    const confirmed = await firstValueFrom(
      this.#dialog
        .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
          data: { titleKey: 'assets.delete.title', messageKey: 'assets.delete.message', confirmKey: 'common.actions.delete', params: { name: asset.name } },
        })
        .afterClosed(),
    );
    if (!confirmed) {
      return;
    }
    try {
      await this.#store.remove(asset.id);
      this.#notifier.success('assets.delete.success', { name: asset.name });
    } catch {
      // The interceptor already notified the user; nothing to restore.
    }
  }
}
```

`asset-list-page.html`:

```html
<ng-container *transloco="let t; prefix: 'assets.list'">
  <header class="page-header">
    <h1>{{ t('title') }}</h1>
    @if (canManage()) {
      <a mat-flat-button routerLink="new">{{ t('create') }}</a>
    }
  </header>

  <mat-form-field appearance="outline" class="search">
    <mat-label>{{ t('search') }}</mat-label>
    <input matInput #searchBox type="search" [value]="query().search" (keyup.enter)="search(searchBox.value)" />
    <mat-icon matSuffix aria-hidden="true">search</mat-icon>
  </mat-form-field>

  @if (isLoading()) {
    <mat-progress-bar mode="indeterminate" [attr.aria-label]="t('loading')" />
  }

  @if (!isLoading() && assets().length === 0) {
    <app-empty-state messageKey="assets.list.empty" />
  } @else {
    <table mat-table [dataSource]="assets()">
      <ng-container matColumnDef="code">
        <th mat-header-cell *matHeaderCellDef scope="col">{{ t('columns.code') }}</th>
        <td mat-cell *matCellDef="let asset">{{ asset.code }}</td>
      </ng-container>
      <ng-container matColumnDef="name">
        <th mat-header-cell *matHeaderCellDef scope="col">{{ t('columns.name') }}</th>
        <td mat-cell *matCellDef="let asset"><a [routerLink]="asset.id">{{ asset.name }}</a></td>
      </ng-container>
      <ng-container matColumnDef="status">
        <th mat-header-cell *matHeaderCellDef scope="col">{{ t('columns.status') }}</th>
        <td mat-cell *matCellDef="let asset"><app-asset-status-badge [status]="asset.status" /></td>
      </ng-container>
      <ng-container matColumnDef="actions">
        <th mat-header-cell *matHeaderCellDef scope="col"><span class="visually-hidden">{{ t('columns.actions') }}</span></th>
        <td mat-cell *matCellDef="let asset">
          @if (canManage()) {
            <a mat-icon-button [routerLink]="[asset.id, 'edit']" [attr.aria-label]="t('edit', { name: asset.name })"><mat-icon>edit</mat-icon></a>
            <button mat-icon-button type="button" (click)="deleteAsset(asset)" [attr.aria-label]="t('delete', { name: asset.name })"><mat-icon>delete</mat-icon></button>
          }
        </td>
      </ng-container>
      <tr mat-header-row *matHeaderRowDef="displayedColumns"></tr>
      <tr mat-row *matRowDef="let row; columns: displayedColumns"></tr>
    </table>
    <mat-paginator [length]="totalCount()" [pageIndex]="query().page - 1" [pageSize]="query().pageSize" [pageSizeOptions]="pageSizeOptions" (page)="changePage($event)" />
  }
</ng-container>
```

For type-ahead search, debounce in the store (a `debounced()` signal or `toObservable(...).pipe(debounceTime(300))` feeding the query) instead of in the template.

## Detail Page

`asset-detail-page/asset-detail-page.ts`: the data is used only here, so the resource lives in the page.

```ts
@Component({
  selector: 'app-asset-detail-page',
  imports: [RouterLink, DatePipe, MatButtonModule, MatProgressBarModule, TranslocoDirective, AssetStatusBadge],
  templateUrl: './asset-detail-page.html',
})
export class AssetDetailPage {
  readonly #api = inject(AssetsApi);
  readonly #session = inject(AuthSession);

  readonly assetId = input.required<string>(); // bound from the :assetId route param

  protected readonly asset = rxResource({
    params: () => this.assetId(),
    stream: ({ params }) => this.#api.getAsset(params),
  });
  protected readonly canManage = computed(() => this.#session.hasRole(ROLES.assetAdmin));
}
```

```html
<ng-container *transloco="let t; prefix: 'assets.detail'">
  @if (asset.isLoading()) {
    <mat-progress-bar mode="indeterminate" [attr.aria-label]="t('loading')" />
  } @else if (asset.error()) {
    <p role="alert">{{ t('loadError') }}</p>
    <button mat-button type="button" (click)="asset.reload()">{{ t('retry') }}</button>
  } @else if (asset.hasValue()) {
    @let current = asset.value();
    <h1>{{ current.name }} <app-asset-status-badge [status]="current.status" /></h1>
    <dl>
      <dt>{{ t('code') }}</dt><dd>{{ current.code }}</dd>
      <dt>{{ t('purchasedOn') }}</dt><dd>{{ current.purchasedOn | date: 'mediumDate' }}</dd>
    </dl>
    @if (canManage()) {
      <a mat-flat-button routerLink="edit">{{ t('edit') }}</a>
    }
  }
</ng-container>
```

## Edit Page (Create and Update)

`asset-edit-page/asset-edit-page.ts`: one page for both modes; `assetId` is undefined on `/new`.

```ts
@Component({
  selector: 'app-asset-edit-page',
  imports: [FormField, FormRoot, MatFormFieldModule, MatInputModule, MatSelectModule, MatButtonModule, TranslocoDirective, TranslocoPipe],
  templateUrl: './asset-edit-page.html',
})
export class AssetEditPage {
  readonly #api = inject(AssetsApi);
  readonly #store = inject(AssetsStore);
  readonly #router = inject(Router);
  readonly #notifier = inject(ToastNotifier);

  readonly assetId = input<string>();

  protected readonly isEdit = computed(() => this.assetId() !== undefined);
  protected readonly statuses: readonly AssetStatus[] = ['active', 'maintenance', 'retired'];

  readonly #existing = rxResource({
    params: () => this.assetId(),
    stream: ({ params }) => this.#api.getAsset(params),
  });
  // Reset the form whenever the loaded asset changes; it stays editable in between.
  readonly #model = linkedSignal<AssetFormModel>(() =>
    this.#existing.hasValue() ? toAssetFormModel(this.#existing.value()) : EMPTY_ASSET_FORM,
  );

  protected readonly assetForm = form(this.#model, assetSchema, {
    submission: {
      action: async () => this.#save(),
      onInvalid: (tree) => tree.errorSummary()[0]?.fieldTree().focusBoundControl(),
    },
  });

  protected cancel(): void {
    void this.#router.navigate(['/assets']);
  }

  async #save(): Promise<void> {
    const id = this.assetId();
    try {
      const saved = id ? await this.#store.update(id, this.#model()) : await this.#store.create(this.#model());
      this.#notifier.success(id ? 'assets.edit.updated' : 'assets.edit.created', { name: saved.name });
      await this.#router.navigate(['/assets', saved.id]);
    } catch {
      // The interceptor already notified the user; the form keeps what the user typed.
    }
  }
}
```

The `submission` options, `errorSummary()` and `focusBoundControl()` follow the Angular 22 Signal Forms API. Verify the names against the installed version.

`asset-edit-page.html`:

```html
<ng-container *transloco="let t; prefix: 'assets.edit'">
  <h1>{{ isEdit() ? t('updateTitle') : t('createTitle') }}</h1>

  <form [formRoot]="assetForm" novalidate>
    <mat-form-field appearance="outline">
      <mat-label>{{ t('fields.name') }}</mat-label>
      <input matInput [formField]="assetForm.name" autocomplete="off" />
      @if (assetForm.name().touched() && assetForm.name().invalid()) {
        @for (error of assetForm.name().errors(); track error.kind) {
          <mat-error>{{ t('errors.' + error.kind) }}</mat-error>
        }
      }
    </mat-form-field>

    <mat-form-field appearance="outline">
      <mat-label>{{ t('fields.code') }}</mat-label>
      <input matInput [formField]="assetForm.code" />
      <mat-hint>{{ t('hints.code') }}</mat-hint>
    </mat-form-field>

    <mat-form-field appearance="outline">
      <mat-label>{{ t('fields.purchasedOn') }}</mat-label>
      <input matInput type="date" [formField]="assetForm.purchasedOn" />
    </mat-form-field>

    <mat-form-field appearance="outline">
      <mat-label>{{ t('fields.description') }}</mat-label>
      <textarea matInput rows="4" [formField]="assetForm.description"></textarea>
    </mat-form-field>

    @if (isEdit()) {
      <mat-form-field appearance="outline">
        <mat-label>{{ t('fields.status') }}</mat-label>
        <mat-select [formField]="assetForm.status">
          @for (status of statuses; track status) {
            <mat-option [value]="status">{{ 'assets.status.' + status | transloco }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    }

    <div class="actions">
      <button mat-button type="button" (click)="cancel()">{{ t('cancel') }}</button>
      <button mat-flat-button type="submit" [disabled]="assetForm().submitting()">{{ t('save') }}</button>
    </div>
  </form>
</ng-container>
```

Material controls that aren't native inputs (`mat-select`, datepicker) need Signal Forms support in the installed Material version; otherwise wrap them in a `FormValueControl` in `shared/forms/`.

## Confirm Dialog and Empty State (shared)

Create these in `shared/ui/` the first time a feature needs them; later features reuse them.

`shared/ui/confirm-dialog/confirm-dialog.ts`:

```ts
export interface ConfirmDialogData {
  readonly titleKey: string;
  readonly messageKey: string;
  readonly confirmKey: string;
  readonly params?: HashMap;
}

@Component({
  selector: 'app-confirm-dialog',
  imports: [MatDialogModule, MatButtonModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>{{ data.titleKey | transloco: data.params }}</h2>
    <mat-dialog-content>{{ data.messageKey | transloco: data.params }}</mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [mat-dialog-close]="false">{{ 'common.actions.cancel' | transloco }}</button>
      <button mat-flat-button type="button" [mat-dialog-close]="true" cdkFocusInitial>{{ data.confirmKey | transloco }}</button>
    </mat-dialog-actions>
  `,
})
export class ConfirmDialog {
  protected readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);
}
```

`shared/ui/empty-state/empty-state.ts`:

```ts
@Component({
  selector: 'app-empty-state',
  imports: [MatIconModule, TranslocoPipe],
  template: `
    <div class="empty-state" role="status">
      <mat-icon aria-hidden="true">{{ icon() }}</mat-icon>
      <p>{{ messageKey() | transloco }}</p>
      <ng-content />
    </div>
  `,
})
export class EmptyState {
  readonly messageKey = input.required<string>();
  readonly icon = input('inbox');
}
```

## i18n

`public/i18n/assets/en.json` (same keys in every language file). Keys in a scope file are written **without** the scope prefix and used as `assets.<key>`.

```json
{
  "list": {
    "title": "Assets",
    "create": "New asset",
    "search": "Search by name or code",
    "loading": "Loading assets",
    "empty": "No assets match your search.",
    "edit": "Edit {{ name }}",
    "delete": "Delete {{ name }}",
    "columns": { "code": "Code", "name": "Name", "status": "Status", "actions": "Actions" }
  },
  "detail": { "title": "Asset", "loading": "Loading asset", "loadError": "The asset could not be loaded.", "retry": "Retry", "code": "Code", "purchasedOn": "Purchased on", "edit": "Edit" },
  "edit": {
    "createTitle": "New asset",
    "updateTitle": "Edit asset",
    "created": "Asset {{ name }} created.",
    "updated": "Asset {{ name }} updated.",
    "save": "Save",
    "cancel": "Cancel",
    "fields": { "name": "Name", "code": "Code", "purchasedOn": "Purchase date", "description": "Description", "status": "Status" },
    "hints": { "code": "3–20 letters, digits or hyphens." },
    "errors": { "required": "This field is required.", "maxLength": "Too long.", "pattern": "Invalid format." }
  },
  "delete": { "title": "Delete asset", "message": "Delete {{ name }}? This can't be undone.", "success": "Asset {{ name }} deleted." },
  "status": { "active": "Active", "maintenance": "In maintenance", "retired": "Retired" }
}
```

Add `common.nav.assets` to the global `public/i18n/<lang>.json` files.

## Specs to Create

| File | Scenarios |
|---|---|
| `asset.mappers.spec.ts` | Trims, uppercases code, empty description → `null`, detail → form model |
| `asset-schema.spec.ts` | Required, max length, pattern; a valid model has no errors |
| `assets-api.spec.ts` | URL, verb, params (search/sort omitted when empty), body per method; id encoded |
| `assets-store.spec.ts` | Query updates (search resets page), resource reload after create/update/remove |
| `asset-list-page.spec.ts` | Renders rows, empty state, paging, delete confirmed/cancelled, actions hidden without role |
| `asset-detail-page.spec.ts` | Loads by route input, error + retry, edit link by role |
| `asset-edit-page.spec.ts` | Create vs update mode, form populated on edit, invalid submit focuses first error, success navigates, error keeps the form |
| `asset-status-badge.spec.ts` | Tone and label per status |
