# Platform Ports, Adapters and Plugin Tests

Companion reference for [SKILL.md](../SKILL.md). Follows the `typescript-angular` naming rules (no suffixes, `#private` signals, `inject()` in fields, explicit return types) and the port/adapter pattern of `angular-solid-design`.

## Rules

- Only files under `src/app/core/platform/` import `@capacitor/*` or call `Capacitor.*`. Enforce it with a lint rule (for example `no-restricted-imports` for `@capacitor/*` outside `core/platform`).
- A **port** is an abstract class used as DI token. It has a web and a native implementation, chosen once in `providePlatformAdapters()`.
- A capability with a single implementation for both targets is a concrete `@Service()` (no port).
- Ports speak app vocabulary: signals for state, `Promise<void>` / `Promise<T>` for actions. No plugin types leak out.
- Angular 22 is zoneless: plugin listeners update signals or call `router.navigateByUrl()` directly; no `NgZone.run`.
- Remove listener handles on `DestroyRef.onDestroy`.

## Layout

```text
src/app/core/platform/
├── device-platform.ts          DevicePlatform (@Service)
├── secure-storage.ts           SecureStorage port + WebSecureStorage + NativeSecureStorage
├── network-status.ts           NetworkStatus port + WebNetworkStatus + NativeNetworkStatus
├── app-lifecycle.ts            AppLifecycle port + web/native
├── external-browser.ts         ExternalBrowser port + web/native
├── back-button-handler.ts      BackButtonHandler (@Service, native only)
├── deep-link-router.ts         DeepLinkRouter (@Service, native only)
└── platform.providers.ts       providePlatformAdapters()
```

Split a file into `web-*.ts` / `native-*.ts` when an implementation grows beyond a few dozen lines.

## DevicePlatform

```ts
import { Service, signal, type Signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export type PlatformName = 'web' | 'android' | 'ios';

@Service()
export class DevicePlatform {
  readonly isNative: boolean = Capacitor.isNativePlatform();
  readonly platform: Signal<PlatformName> = signal(Capacitor.getPlatform() as PlatformName).asReadonly();
}
```

Use it for presentation differences only (e.g. hide a "download app" banner). Never branch on it to call plugins; that's what ports are for.

## SecureStorage

```ts
import { DOCUMENT, inject } from '@angular/core';
import { SecureStorage as KeychainStorage } from '@aparajita/capacitor-secure-storage';

export abstract class SecureStorage {
  abstract get(key: string): Promise<string | null>;
  abstract set(key: string, value: string): Promise<void>;
  abstract remove(key: string): Promise<void>;
}

/** Web: tab-scoped sessionStorage; tokens never reach localStorage. */
export class WebSecureStorage extends SecureStorage {
  readonly #storage = inject(DOCUMENT).defaultView?.sessionStorage;
  readonly #memory = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.#storage?.getItem(key) ?? this.#memory.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    if (this.#storage) {
      this.#storage.setItem(key, value);
      return;
    }
    this.#memory.set(key, value);
  }

  async remove(key: string): Promise<void> {
    this.#storage?.removeItem(key);
    this.#memory.delete(key);
  }
}

/** Native: iOS Keychain / Android Keystore-backed storage. */
export class NativeSecureStorage extends SecureStorage {
  async get(key: string): Promise<string | null> {
    return KeychainStorage.getItem(key);
  }

  async set(key: string, value: string): Promise<void> {
    await KeychainStorage.setItem(key, value);
  }

  async remove(key: string): Promise<void> {
    await KeychainStorage.removeItem(key);
  }
}
```

`@aparajita/capacitor-secure-storage` is MIT; check its README for the exact API of the installed major and for Capacitor 9 support before adding it. Never fall back to `@capacitor/preferences` for secrets.

## NetworkStatus

```ts
import { DOCUMENT, DestroyRef, InjectionToken, inject, signal, type Signal } from '@angular/core';
import { Network, type NetworkPlugin } from '@capacitor/network';

export const NETWORK_PLUGIN = new InjectionToken<NetworkPlugin>('NETWORK_PLUGIN', { factory: () => Network });

export abstract class NetworkStatus {
  abstract readonly online: Signal<boolean>;
}

export class WebNetworkStatus extends NetworkStatus {
  readonly #window = inject(DOCUMENT).defaultView;
  readonly #online = signal(this.#window?.navigator.onLine ?? true);
  readonly online = this.#online.asReadonly();

  constructor() {
    super();
    const update = (): void => this.#online.set(this.#window?.navigator.onLine ?? true);
    this.#window?.addEventListener('online', update);
    this.#window?.addEventListener('offline', update);
    inject(DestroyRef).onDestroy(() => {
      this.#window?.removeEventListener('online', update);
      this.#window?.removeEventListener('offline', update);
    });
  }
}

export class NativeNetworkStatus extends NetworkStatus {
  readonly #network = inject(NETWORK_PLUGIN);
  readonly #destroyRef = inject(DestroyRef);
  readonly #online = signal(true);
  readonly online = this.#online.asReadonly();

  constructor() {
    super();
    void this.#listen();
  }

  async #listen(): Promise<void> {
    const handle = await this.#network.addListener('networkStatusChange', (status) => this.#online.set(status.connected));
    this.#destroyRef.onDestroy(() => void handle.remove());
    const current = await this.#network.getStatus();
    this.#online.set(current.connected);
  }
}
```

`NETWORK_PLUGIN` is the injectable seam for the plugin object (see [Testing](#testing)). Wrap other plugins the same way when their adapters need unit tests.

## AppLifecycle

```ts
import { DOCUMENT, DestroyRef, inject, signal, type Signal } from '@angular/core';
import { App } from '@capacitor/app';

export abstract class AppLifecycle {
  abstract readonly isActive: Signal<boolean>;
}

export class WebAppLifecycle extends AppLifecycle {
  readonly #document = inject(DOCUMENT);
  readonly #isActive = signal(this.#document.visibilityState === 'visible');
  readonly isActive = this.#isActive.asReadonly();

  constructor() {
    super();
    const update = (): void => this.#isActive.set(this.#document.visibilityState === 'visible');
    this.#document.addEventListener('visibilitychange', update);
    inject(DestroyRef).onDestroy(() => this.#document.removeEventListener('visibilitychange', update));
  }
}

export class NativeAppLifecycle extends AppLifecycle {
  readonly #destroyRef = inject(DestroyRef);
  readonly #isActive = signal(true);
  readonly isActive = this.#isActive.asReadonly();

  constructor() {
    super();
    void this.#listen();
  }

  async #listen(): Promise<void> {
    const handle = await App.addListener('appStateChange', ({ isActive }) => this.#isActive.set(isActive));
    this.#destroyRef.onDestroy(() => void handle.remove());
  }
}
```

Consumers react with `effect()` or `computed()` (e.g. refresh data when `isActive()` turns true, pause polling when false).

## ExternalBrowser

```ts
import { DOCUMENT, inject } from '@angular/core';
import { Browser } from '@capacitor/browser';

export abstract class ExternalBrowser {
  abstract open(url: string): Promise<void>;
  abstract close(): Promise<void>;
}

export class WebExternalBrowser extends ExternalBrowser {
  readonly #document = inject(DOCUMENT);

  async open(url: string): Promise<void> {
    this.#document.defaultView?.open(url, '_blank', 'noopener');
  }

  async close(): Promise<void> {
    // Nothing to close: the web opens a regular tab.
  }
}

export class NativeExternalBrowser extends ExternalBrowser {
  async open(url: string): Promise<void> {
    await Browser.open({ url });
  }

  async close(): Promise<void> {
    await Browser.close();
  }
}
```

The OIDC login flow (`angular-oidc-auth`) uses `ExternalBrowser.open` as the `urlHandler` and `close()` after `checkAuth(url)`.

## Back Button

```ts
import { Location } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { App } from '@capacitor/app';

@Service()
export class BackButtonHandler {
  readonly #dialog = inject(MatDialog);
  readonly #location = inject(Location);
  readonly #destroyRef = inject(DestroyRef);

  async start(): Promise<void> {
    const handle = await App.addListener('backButton', ({ canGoBack }) => this.#handle(canGoBack));
    this.#destroyRef.onDestroy(() => void handle.remove());
  }

  #handle(canGoBack: boolean): void {
    const topDialog = this.#dialog.openDialogs.at(-1);
    if (topDialog) {
      topDialog.close();
      return;
    }
    if (canGoBack) {
      this.#location.back();
      return;
    }
    void App.exitApp();
  }
}
```

Extend `#handle` with other overlays (bottom sheets, side nav) through a small registry if needed; keep a single listener.

## Deep Links

```ts
import { DestroyRef, InjectionToken, Service, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';

export const DEEP_LINK_HOSTS = new InjectionToken<readonly string[]>('DEEP_LINK_HOSTS');
const AUTH_CALLBACK_PATH = '/auth/callback';

@Service()
export class DeepLinkRouter {
  readonly #router = inject(Router);
  readonly #hosts = inject(DEEP_LINK_HOSTS);
  readonly #destroyRef = inject(DestroyRef);

  async start(): Promise<void> {
    const handle = await App.addListener('appUrlOpen', ({ url }) => this.#navigate(url));
    this.#destroyRef.onDestroy(() => void handle.remove());
    const launch = await App.getLaunchUrl();
    if (launch?.url) {
      this.#navigate(launch.url);
    }
  }

  #navigate(rawUrl: string): void {
    const url = toUrl(rawUrl);
    if (!url || url.protocol !== 'https:' || !this.#hosts.includes(url.host)) {
      return;
    }
    if (url.pathname.startsWith(AUTH_CALLBACK_PATH)) {
      return; // Handled by AuthSession (angular-oidc-auth).
    }
    void this.#router.navigateByUrl(url.pathname + url.search + url.hash);
  }
}

// URL.parse() is missing in the iOS 16 WebView.
function toUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
```

- Only verified `https` hosts are routed; anything else is ignored. Guards still run, so a protected route redirects to login as usual.
- Some platforms deliver the cold-start URL through both `getLaunchUrl()` and `appUrlOpen`; navigation to the same URL is idempotent, but verify on both platforms.

## Composition

```ts
// core/platform/platform.providers.ts
import { makeEnvironmentProviders, provideEnvironmentInitializer, inject, type EnvironmentProviders } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export interface PlatformOptions {
  readonly deepLinkHosts: readonly string[];
}

export function providePlatformAdapters(options: PlatformOptions): EnvironmentProviders {
  const native = Capacitor.isNativePlatform();
  return makeEnvironmentProviders([
    { provide: SecureStorage, useClass: native ? NativeSecureStorage : WebSecureStorage },
    { provide: NetworkStatus, useClass: native ? NativeNetworkStatus : WebNetworkStatus },
    { provide: AppLifecycle, useClass: native ? NativeAppLifecycle : WebAppLifecycle },
    { provide: ExternalBrowser, useClass: native ? NativeExternalBrowser : WebExternalBrowser },
    { provide: DEEP_LINK_HOSTS, useValue: options.deepLinkHosts },
    native
      ? provideEnvironmentInitializer(() => {
          void inject(BackButtonHandler).start();
          void inject(DeepLinkRouter).start();
        })
      : [],
  ]);
}
```

```ts
// app.config.ts (inside the providers array)
providePlatformAdapters({ deepLinkHosts: [appConfig.deepLinkHost] }),
```

Port and implementation imports are omitted for brevity; they all live in `core/platform/`.

## Testing

### Features: fake the port

Features never see Capacitor, so their specs provide a fake adapter:

```ts
describe('OfflineBanner', () => {
  it('should show the offline message when the network is down', async () => {
    // Arrange
    const online = signal(false);
    TestBed.configureTestingModule({
      imports: [OfflineBanner],
      providers: [{ provide: NetworkStatus, useValue: { online: online.asReadonly() } satisfies NetworkStatus }],
    });
    const fixture = TestBed.createComponent(OfflineBanner);

    // Act
    await fixture.whenStable();

    // Assert
    expect(fixture.nativeElement.querySelector('[role="status"]')).not.toBeNull();
  });
});
```

### Adapters: override the plugin token

The Angular CLI `@angular/build:unit-test` builder rejects `vi.mock` (angular/angular-cli#32641), so adapters get the plugin object from an injection token (`NETWORK_PLUGIN` above), and specs replace it:

```ts
import { type ConnectionStatusChangeListener, type NetworkPlugin } from '@capacitor/network';

describe('NativeNetworkStatus', () => {
  function setup() {
    let listener: ConnectionStatusChangeListener | undefined;
    const network: Mocked<Pick<NetworkPlugin, 'addListener' | 'getStatus'>> = {
      getStatus: vi.fn().mockResolvedValue({ connected: true, connectionType: 'wifi' }),
      addListener: vi.fn().mockImplementation(async (_event: string, callback: ConnectionStatusChangeListener) => {
        listener = callback;
        return { remove: vi.fn() };
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: NETWORK_PLUGIN, useValue: network },
        { provide: NetworkStatus, useClass: NativeNetworkStatus },
      ],
    });
    return { status: TestBed.inject(NetworkStatus), emit: (connected: boolean) => listener?.({ connected, connectionType: connected ? 'wifi' : 'none' }) };
  }

  it('should report offline when the plugin emits a disconnected status', async () => {
    // Arrange
    const { status, emit } = setup();
    await TestBed.inject(ApplicationRef).whenStable();

    // Act
    emit(false);

    // Assert
    expect(status.online()).toBe(false);
  });
});
```

If `whenStable()` resolves before the adapter's async setup finishes, `await vi.waitFor(() => expect(network.getStatus).toHaveBeenCalled())` waits for it without real timers.

### What to cover

| Unit | Cases |
|---|---|
| Web adapters | Initial state from `navigator`/`document`; event updates the signal; listeners removed on destroy |
| Native adapters | Plugin call arguments; listener updates the signal; handle removed on destroy |
| `BackButtonHandler` | Closes top dialog first; goes back when `canGoBack`; exits at root |
| `DeepLinkRouter` | Navigates allowed host; ignores foreign host, `http:`, malformed URL and auth callback |
| `providePlatformAdapters` | Not unit-tested; covered by device smoke tests |
