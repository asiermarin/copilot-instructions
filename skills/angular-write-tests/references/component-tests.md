# Component Tests

Templates for presentational components, pages, routed pages, Signal Forms and pure functions. The Transloco testing provider from `src/test-providers.ts` is global, so templates render real English text.

## DOM Helpers

Keep small query helpers in `src/testing/dom.ts` so specs read like user intent:

```ts
export function queryByText(fixture: ComponentFixture<unknown>, selector: string, text: string): HTMLElement | undefined {
  const elements = Array.from(fixture.nativeElement.querySelectorAll<HTMLElement>(selector));
  return elements.find((element) => element.textContent?.trim() === text);
}

export function queryAllText(fixture: ComponentFixture<unknown>, selector: string): string[] {
  return Array.from(fixture.nativeElement.querySelectorAll<HTMLElement>(selector)).map((element) => element.textContent?.trim() ?? '');
}
```

Prefer Material/CDK **harnesses** for Material components; they are stable across Material DOM changes.

## Presentational Component (signal inputs and outputs)

```ts
describe(AssetStatusBadge.name, () => {
  async function setup(status: AssetStatus) {
    const fixture = TestBed.createComponent(AssetStatusBadge);
    fixture.componentRef.setInput('status', status);
    await fixture.whenStable();
    return fixture;
  }

  it.each([
    ['active', 'badge--success', 'Active'],
    ['maintenance', 'badge--warning', 'In maintenance'],
    ['retired', 'badge--neutral', 'Retired'],
  ] as const)('should render the %s tone and label when the status is set', async (status, cssClass, label) => {
    // Arrange & Act
    const fixture = await setup(status);

    // Assert
    const badge: HTMLElement = fixture.nativeElement.querySelector('.badge');
    expect(badge.classList).toContain(cssClass);
    expect(badge.textContent?.trim()).toBe(label);
  });
});
```

For a component with an output, subscribe to it:

```ts
it('should emit the selected id when a row is clicked', async () => {
  // Arrange
  const fixture = TestBed.createComponent(AssetTable);
  fixture.componentRef.setInput('assets', [anAssetSummary({ id: 'a-7' })]);
  const selected = vi.fn();
  fixture.componentInstance.selected.subscribe(selected);
  await fixture.whenStable();

  // Act
  fixture.nativeElement.querySelector('tr[mat-row]').click();

  // Assert
  expect(selected).toHaveBeenCalledWith('a-7');
});
```

For `model()` inputs, set the value with `setInput`, interact, then assert both the signal and the `<name>Change` output.

## Page with a Store (mocked collaborators)

Fake the store with writable signals so each test drives the state it needs.

```ts
function setup(options: { items?: AssetSummary[]; canManage?: boolean } = {}) {
  const items = signal(options.items ?? [anAssetSummary()]);
  const store = {
    items,
    totalCount: computed(() => items().length),
    query: signal<AssetQuery>({ page: 1, pageSize: 20, search: '' }),
    assets: { isLoading: signal(false) },
    search: vi.fn(),
    changePage: vi.fn(),
    remove: vi.fn().mockResolvedValue(undefined),
  };
  const session: Mocked<Pick<AuthSession, 'hasRole'>> = { hasRole: vi.fn().mockReturnValue(options.canManage ?? true) };
  const notifier: Mocked<Pick<ToastNotifier, 'success' | 'error'>> = { success: vi.fn(), error: vi.fn() };

  TestBed.configureTestingModule({
    imports: [AssetListPage],
    providers: [
      provideRouter([]),
      { provide: AssetsStore, useValue: store },
      { provide: AuthSession, useValue: session },
      { provide: ToastNotifier, useValue: notifier },
    ],
  });
  const fixture = TestBed.createComponent(AssetListPage);
  const loader = TestbedHarnessEnvironment.loader(fixture);
  return { fixture, loader, store, notifier, items };
}

describe(AssetListPage.name, () => {
  it('should render one row per asset when the store has items', async () => {
    // Arrange
    const { fixture, loader } = setup({ items: [anAssetSummary(), anAssetSummary({ id: 'a-2', name: 'Valve' })] });

    // Act
    await fixture.whenStable();

    // Assert
    const table = await loader.getHarness(MatTableHarness);
    expect(await table.getRows()).toHaveLength(2);
  });

  it('should show the empty state when the store has no items', async () => {
    // Arrange
    const { fixture } = setup({ items: [] });

    // Act
    await fixture.whenStable();

    // Assert
    expect(fixture.nativeElement.querySelector('app-empty-state')).not.toBeNull();
  });

  it('should hide the create and row actions when the user lacks the admin role', async () => {
    // Arrange
    const { fixture, loader } = setup({ canManage: false });

    // Act
    await fixture.whenStable();

    // Assert
    expect(await loader.getAllHarnesses(MatButtonHarness.with({ text: 'New asset' }))).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('[aria-label^="Delete"]')).toBeNull();
  });

  it('should search with the typed term when the user presses enter', async () => {
    // Arrange
    const { fixture, loader, store } = setup();
    await fixture.whenStable();
    const input = await loader.getHarness(MatInputHarness);

    // Act
    await input.setValue('pump');
    (await input.host()).dispatchEvent('keyup', { key: 'Enter' });

    // Assert
    expect(store.search).toHaveBeenCalledWith('pump');
  });
});
```

Dialog-driven flows (delete with confirmation) are in [dialog-async-tests.md](./dialog-async-tests.md).

## Routed Page (`RouterTestingHarness`)

Use the router harness when the page depends on route params bound to `input()` (`withComponentInputBinding()`), guards or navigation.

```ts
it('should load the asset from the route id when navigating to the detail page', async () => {
  // Arrange
  const api: Mocked<Pick<AssetsApi, 'getAsset'>> = { getAsset: vi.fn().mockReturnValue(of(anAssetDetail({ id: 'a-42', name: 'Pump' }))) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'assets/:assetId', component: AssetDetailPage }], withComponentInputBinding()),
      { provide: AssetsApi, useValue: api },
      { provide: AuthSession, useValue: { hasRole: vi.fn().mockReturnValue(false) } },
    ],
  });
  const harness = await RouterTestingHarness.create();

  // Act
  await harness.navigateByUrl('/assets/a-42', AssetDetailPage);

  // Assert
  expect(api.getAsset).toHaveBeenCalledWith('a-42');
  expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Pump');
});
```

Assert navigation with `TestBed.inject(Router).url` after `await harness.fixture.whenStable()`, or spy on `router.navigate` when the page is created directly.

## Signal Forms

### Schema (no component)

```ts
describe('assetSchema', () => {
  function createForm(model: Partial<AssetFormModel> = {}) {
    return TestBed.runInInjectionContext(() => form(signal({ ...EMPTY_ASSET_FORM, ...model }), assetSchema));
  }

  it('should report a pattern error when the code has invalid characters', () => {
    // Arrange
    const assetForm = createForm({ name: 'Pump', code: 'P#1', purchasedOn: '2025-01-01' });

    // Act
    const errors = assetForm.code().errors();

    // Assert
    expect(errors).toEqual([expect.objectContaining({ kind: 'pattern' })]);
    expect(assetForm().valid()).toBe(false);
  });

  it('should be valid when every required field is filled', () => {
    // Arrange & Act
    const assetForm = createForm({ name: 'Pump', code: 'PMP-01', purchasedOn: '2025-01-01' });

    // Assert
    expect(assetForm().valid()).toBe(true);
  });
});
```

Async validators (`validateHttp`): `TestBed.tick()`, then flush the request with `HttpTestingController`, then assert `pending()` before and `errors()` after. Debounced validators also need fake timers.

### Edit Page

Find fields by their visible label with `MatFormFieldHarness`. Directive bindings such as `[formField]` are not DOM attributes, so CSS selectors can't target them.

```ts
async function fillField(loader: HarnessLoader, label: string, value: string): Promise<void> {
  const field = await loader.getHarness(MatFormFieldHarness.with({ floatingLabelText: label }));
  const control = await field.getControl(MatInputHarness);
  if (!control) {
    throw new Error(`No input found for the "${label}" field.`);
  }
  await control.setValue(value);
  await control.blur();
}

it('should not call the store and focus the first invalid field when the form is submitted empty', async () => {
  // Arrange
  const { fixture, loader, store } = setupEditPage(); // creates AssetEditPage with fakes, no assetId
  await fixture.whenStable();
  const submit = await loader.getHarness(MatButtonHarness.with({ text: 'Save' }));

  // Act
  await submit.click();
  await fixture.whenStable();

  // Assert
  expect(store.create).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(fixture.nativeElement.querySelector('input'));
});

it('should create the asset and navigate to it when the form is valid', async () => {
  // Arrange
  const { fixture, loader, store, router } = setupEditPage();
  store.create.mockResolvedValue(anAssetDetail({ id: 'a-9', name: 'Pump' }));
  await fixture.whenStable();
  await fillField(loader, 'Name', 'Pump');
  await fillField(loader, 'Code', 'PMP-01');
  await fillField(loader, 'Purchase date', '2025-01-01');

  // Act
  await (await loader.getHarness(MatButtonHarness.with({ text: 'Save' }))).click();
  await fixture.whenStable();

  // Assert
  expect(store.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Pump', code: 'PMP-01' }));
  expect(router.navigate).toHaveBeenCalledWith(['/assets', 'a-9']);
});
```

`TestBed` attaches the component to `document`, so focus assertions work in jsdom. Use Vitest browser mode only if a test depends on real layout. Labels come from the real `public/i18n/assets/en.json`. If the translation keys change, the test fails, and that's intended.

## `@defer` Blocks

```ts
it('should render the chart when the deferred block completes', async () => {
  // Arrange
  const fixture = TestBed.createComponent(AssetDashboardPage);
  await fixture.whenStable();
  const [chartBlock] = await fixture.getDeferBlocks();

  // Act
  await chartBlock.render(DeferBlockState.Complete);

  // Assert
  expect(fixture.nativeElement.querySelector('app-usage-chart')).not.toBeNull();
});
```

Render `DeferBlockState.Placeholder`/`Loading`/`Error` to cover the other branches. Set `deferBlockBehavior: DeferBlockBehavior.Manual` in `configureTestingModule` if the block would otherwise render on its own.

## Pure Functions, Mappers and Pipes

No TestBed. Import and call.

```ts
describe('toCreateAssetRequest', () => {
  it('should trim text, uppercase the code and send null when the description is blank', () => {
    // Arrange
    const model: AssetFormModel = { ...EMPTY_ASSET_FORM, name: ' Pump ', code: 'pmp-01', description: '   ', purchasedOn: '2025-01-01' };

    // Act
    const request = toCreateAssetRequest(model);

    // Assert
    expect(request).toEqual({ name: 'Pump', code: 'PMP-01', description: null, purchasedOn: '2025-01-01' });
  });
});
```

A pure pipe is a class with a `transform` method: `new FileSizePipe().transform(1536)`. Pipes that `inject()` need `TestBed.runInInjectionContext(() => new LocalizedDatePipe())`.
