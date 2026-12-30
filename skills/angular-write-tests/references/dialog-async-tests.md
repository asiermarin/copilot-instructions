# Dialog and Async Tests

Zoneless async rules: `TestBed.tick()` runs effects, `await fixture.whenStable()` waits for rendering and pending tasks, and `vi` fake timers drive time. `fakeAsync`/`tick`/`flush` are forbidden.

## Dialog Component

Provide `MAT_DIALOG_DATA`, plus a `MatDialogRef` mock if the component closes itself programmatically. A component that closes through `[mat-dialog-close]` is tested from the caller with `MatDialogHarness`.

```ts
describe(ConfirmDialog.name, () => {
  function setup(data: ConfirmDialogData) {
    const dialogRef: Mocked<Pick<MatDialogRef<ConfirmDialog, boolean>, 'close'>> = { close: vi.fn() };
    TestBed.configureTestingModule({
      imports: [ConfirmDialog],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef },
      ],
    });
    const fixture = TestBed.createComponent(ConfirmDialog);
    return { fixture, dialogRef };
  }

  it('should render the translated title with params when it opens', async () => {
    // Arrange
    const { fixture } = setup({ titleKey: 'assets.delete.title', messageKey: 'assets.delete.message', confirmKey: 'common.actions.delete', params: { name: 'Pump' } });

    // Act
    await fixture.whenStable();

    // Assert
    expect(fixture.nativeElement.textContent).toContain('Delete Pump?');
  });
});
```

## Caller That Opens a Dialog (unit)

Mock `MatDialog.open` so the test controls the result.

```ts
function mockDialog(result: boolean | undefined): Mocked<Pick<MatDialog, 'open'>> {
  return { open: vi.fn().mockReturnValue({ afterClosed: () => of(result) }) };
}

it('should remove the asset and show a success toast when the deletion is confirmed', async () => {
  // Arrange
  const { fixture, store, notifier } = setup({ dialog: mockDialog(true) }); // setup() from component-tests.md plus { provide: MatDialog, useValue: dialog }
  await fixture.whenStable();

  // Act
  fixture.nativeElement.querySelector('button[aria-label="Delete Pump"]').click();
  await fixture.whenStable();

  // Assert
  expect(store.remove).toHaveBeenCalledWith('a-1');
  expect(notifier.success).toHaveBeenCalledWith('assets.delete.success', { name: 'Pump' });
});
```

The click handler is `async`; `await fixture.whenStable()` waits for it to finish. Don't call `protected` methods through casts.

```ts
it('should not remove the asset when the dialog is cancelled', async () => {
  // Arrange
  const { fixture, store } = setup({ dialog: mockDialog(false) });
  await fixture.whenStable();

  // Act
  fixture.nativeElement.querySelector('button[aria-label^="Delete"]').click();
  await fixture.whenStable();

  // Assert
  expect(store.remove).not.toHaveBeenCalled();
});
```

## Real Dialog with Harness (integration)

Open the real dialog and drive it as a user. `MatDialogHarness` is loaded from the document root because dialogs render in the overlay container.

```ts
it('should remove the asset when the user confirms in the dialog', async () => {
  // Arrange
  const { fixture, store } = setup(); // real MatDialog
  const rootLoader = TestbedHarnessEnvironment.documentRootLoader(fixture);
  await fixture.whenStable();
  fixture.nativeElement.querySelector('button[aria-label^="Delete"]').click();

  // Act
  const dialog = await rootLoader.getHarness(MatDialogHarness);
  const confirm = await dialog.getHarness(MatButtonHarness.with({ text: 'Delete' }));
  await confirm.click();
  await fixture.whenStable();

  // Assert
  expect(store.remove).toHaveBeenCalledWith('a-1');
  expect(await rootLoader.getAllHarnesses(MatDialogHarness)).toHaveLength(0);
});
```

No animation module is needed. If a Material component waits for animation events in jsdom, provide `{ provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } }` in `src/test-providers.ts`. Toasts are asserted through the `ToastNotifier` mock, never through `MatSnackBar` internals.

## Timers and Debounce

```ts
describe('debounced search', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('should search once with the last term when the user stops typing for 300 ms', async () => {
    // Arrange
    const { fixture, store } = setupTypeaheadPage();
    await fixture.whenStable();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="search"]');

    // Act
    for (const term of ['p', 'pu', 'pump']) {
      input.value = term;
      input.dispatchEvent(new Event('input'));
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(300);
    await fixture.whenStable();

    // Assert
    expect(store.search).toHaveBeenCalledTimes(1);
    expect(store.search).toHaveBeenCalledWith('pump');
  });
});
```

- Enable fake timers **before** creating the component, so timers scheduled during creation are faked.
- Use the `Async` variants (`advanceTimersByTimeAsync`, `runAllTimersAsync`) so promises queued between timers settle.
- Never `await new Promise((r) => setTimeout(r, ms))` with real timers.

## Effects and Signals

```ts
it('should persist the selected language when it changes', () => {
  // Arrange
  const storage: Mocked<Pick<Storage, 'setItem'>> = { setItem: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: LOCAL_STORAGE, useValue: storage }] });
  const preferences = TestBed.inject(LanguagePreference);

  // Act
  preferences.select('es');
  TestBed.tick();

  // Assert
  expect(storage.setItem).toHaveBeenCalledWith('lang', 'es');
});
```

`TestBed.tick()` flushes effects synchronously. Without it, the effect runs later and the assertion fails intermittently.

## Observables

- Single value: `await firstValueFrom(source$)`; error: `await expect(firstValueFrom(source$)).rejects.toMatchObject({...})`.
- Several emissions: subscribe and push into an array, then assert the array.
- Complex operator timing: RxJS `TestScheduler` marble tests (`testScheduler.run(({ cold, expectObservable }) => …)`). They need neither zone nor fake timers.

## `@defer` and Lazy Content

See [component-tests.md](./component-tests.md#defer-blocks). For `@defer (on viewport)` or `on idle`, render the block manually with `DeferBlockState.Complete` instead of simulating the trigger.
