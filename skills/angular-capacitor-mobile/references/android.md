# Android (Capacitor 9)

Companion reference for [SKILL.md](../SKILL.md). Values come from the official Capacitor 9 upgrade guide and Android docs; re-check them there when a new minor version lands.

## Requirements

| Item | Value |
|---|---|
| Node.js | 24+ |
| Android Studio | 2026.1.4 or newer stable |
| JDK | Android Studio's bundled JBR (JDK 21); point `JAVA_HOME` at it for CLI and CI builds |
| `minSdkVersion` | 26 (Android 8.0) |
| `compileSdkVersion` / `targetSdkVersion` | 37 (Android 17) |
| Android Gradle Plugin | 9.x (upgrade guide: 9.4.1) |
| Gradle wrapper | 9.x (upgrade guide: 9.8.2) |
| Kotlin | Built into AGP 9; remove `kotlin-android`, `kotlin-gradle-plugin` and explicit `kotlin-stdlib` |
| Repositories | `google()` + `mavenCentral()`; `jcenter()` was removed in Gradle 9 |

## `android/variables.gradle`

Single source of SDK and AndroidX versions. Keep the template values that `npx cap migrate` writes:

```groovy
ext {
    minSdkVersion = 26
    compileSdkVersion = 37
    targetSdkVersion = 37
    androidxActivityVersion = '1.13.0'
    androidxAppCompatVersion = '1.8.0'
    androidxCoordinatorLayoutVersion = '1.3.0'
    androidxCoreVersion = '1.19.1'
    androidxFragmentVersion = '1.9.1'
    coreSplashScreenVersion = '1.2.0'
    androidxWebkitVersion = '1.17.1'
    junitVersion = '4.13.2'
    androidxJunitVersion = '1.3.0'
    androidxEspressoCoreVersion = '3.7.0'
    cordovaAndroidVersion = '15.1.0'
}
```

Rules:

- Gradle 9.6+ deprecates implicit `rootProject.ext` lookups; declare what `app/build.gradle` uses at its top (`def compileSdkVersion = rootProject.ext.compileSdkVersion`).
- `targetSdkVersion` may be omitted in `app/build.gradle` (inferred from `compileSdk`).
- `androidx.core` 1.19 merges `core-ktx` into `core`: delete any explicit `androidx.core:core-ktx` dependency or the build fails with duplicate classes.
- Remove flags the AGP Upgrade Assistant added to `gradle.properties` (for example `android.builtInKotlin=false`, `android.sdk.defaultTargetSdkToCompileSdkIfUnset=false`).

## Edge-to-edge and safe areas

`MainActivity` enables edge-to-edge (Capacitor 9 template):

```java
public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
```

| `SystemBars.insetsHandling` | Behavior |
|---|---|
| `'native'` (default) | Native layer handles insets; `--safe-area-inset-*` CSS variables are **not** injected |
| `'css'` | Also injects `--safe-area-inset-*` (previous behavior) |
| `'disable'` | No inset handling; the app owns it |

- In CSS use `env(safe-area-inset-top|right|bottom|left)` with `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
- Set bar style at runtime through an adapter over `SystemBars.setStyle({ style: SystemBarsStyle.Dark })` (imported from `@capacitor/core`), driven by the theme signal.

## Hardware back button

- Register exactly one `App.addListener('backButton', ...)` (in `BackButtonHandler`, see [plugins-and-adapters.md](./plugins-and-adapters.md#back-button)). Adding a listener disables the default WebView history behavior.
- Order: close the top overlay (dialog, bottom sheet, menu) → `Location.back()` when `canGoBack` → `App.exitApp()` at the root.
- Predictive back: Capacitor 9 adds the App plugin option `enableEdgeGestureHandler`; it needs API 34+ and `android:enableOnBackInvokedCallback="true"` on `<application>`.

## App Links (verified deep links)

`android/app/src/main/AndroidManifest.xml`, inside the main activity (keep `android:launchMode="singleTask"`):

```xml
<intent-filter android:autoVerify="true">
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="https" android:host="app.example.com" />
</intent-filter>
```

`https://app.example.com/.well-known/assetlinks.json` (served as `application/json`, no redirects):

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.example.fieldapp",
    "sha256_cert_fingerprints": ["AA:BB:...:FF"]
  }
}]
```

- With Play App Signing use the **app signing key** fingerprint from Play Console (add the upload/debug fingerprints too for internal testing).
- Get a local fingerprint with `keytool -list -v -keystore <file> -alias <alias>`.
- Check verification with `adb shell pm get-app-links com.example.fieldapp`.
- Custom scheme fallback: the template intent-filter uses `@string/custom_url_scheme` (defaults to the package name); prefer App Links for OIDC redirects.

## Network security and live reload

- Release builds: HTTPS only, no `server.url`, no `server.cleartext`, `allowMixedContent: false`.
- Live reload over `http://<LAN-IP>` needs cleartext. Prefer `npx cap run android --url ...` (temporary config). If you must allow cleartext, put a `network_security_config.xml` with `cleartextTrafficPermitted` for the dev host under `src/debug/res/xml/` and reference it only from the debug manifest.
- Android 17 requires `ACCESS_LOCAL_NETWORK` to reach LAN hosts (`net::ERR_LOCAL_NETWORK_PERMISSION_MISSING`). `cap run --url` handles it; when launching from Android Studio with `server.url`, declare the permission in a debug manifest and run `adb shell pm grant <package> android.permission.ACCESS_LOCAL_NETWORK`.

## R8 / ProGuard

- Capacitor 9 enables R8 for release (`minifyEnabled true`) with `proguard-android-optimize.txt` (`proguard-android.txt` no longer exists in AGP 9).
- Capacitor and official plugins ship consumer keep rules. For third-party plugins or reflection-based libraries, add narrow `-keep` rules to `app/proguard-rules.pro`; copy anything R8 reports in `build/outputs/mapping/release/missing_rules.txt`.
- AGP 9 no longer keeps constructors of kept classes by default; older Room, WorkManager or Firebase components may need explicit rules (see the Capacitor Android docs).
- Keep `shrinkResources` off unless tested. `mapping.txt` is embedded in the AAB for Play crash deobfuscation.
- Always smoke-test the **release** build: R8 issues only appear there.

## Signing and release

- Never commit keystores or passwords. Store the upload keystore (base64) and passwords in the CI secret store; decode to a temp file at build time.

```groovy
android {
    signingConfigs {
        release {
            storeFile file(System.getenv('ANDROID_KEYSTORE_PATH') ?: 'missing.jks')
            storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
            keyAlias System.getenv('ANDROID_KEY_ALIAS')
            keyPassword System.getenv('ANDROID_KEY_PASSWORD')
        }
    }
    buildTypes {
        release { signingConfig signingConfigs.release }
    }
    defaultConfig {
        versionCode (System.getenv('BUILD_NUMBER') ?: '1').toInteger()
        versionName '1.4.0'
    }
}
```

```powershell
ng build --configuration mobile-prod
npx cap sync android
cd android; ./gradlew bundleRelease   # app/build/outputs/bundle/release/app-release.aab
```

- Alternative: `npx cap build android` with `android.buildOptions` (`keystorePath`, `keystoreAlias`, `releaseType: 'AAB'`) and passwords passed via CLI flags from secrets.
- Enroll in **Play App Signing**: you sign with the upload key, Google signs the distributed APKs.
- Google Play announced code-optimization requirements for larger apps from February 2027; keep R8 enabled.

## Cordova plugins

- Capacitor 9 includes the Cordova compatibility layer only when a Cordova plugin is installed (`forceCordovaInclusion: true` forces it). Prefer Capacitor plugins.
- Migrated projects must drop the old `capacitor-cordova-android-plugins` entries from `settings.gradle` and `app/build.gradle`; `npx cap migrate` does it, but verify on files with CRLF line endings.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `cdvPluginPostBuildExtras` / missing `capacitor-cordova-android-plugins` | Remove the old Cordova module lines from Gradle files |
| Duplicate class `androidx.core.*Ktx` | Delete explicit `core-ktx` dependency (merged into core 1.19) |
| `Could not find method jcenter()` | Replace with `mavenCentral()` |
| Kotlin plugin conflict after AGP 9 | Remove `kotlin-android` / `kotlin-gradle-plugin`; AGP has built-in Kotlin |
| `net::ERR_LOCAL_NETWORK_PERMISSION_MISSING` on live reload | Use `cap run --url` or grant `ACCESS_LOCAL_NETWORK` via adb |
| `net::ERR_CLEARTEXT_NOT_PERMITTED` | Debug-only network security config, never in release |
| Content under status/navigation bar | Missing `viewport-fit=cover` / `env(safe-area-inset-*)` padding |
| `--safe-area-inset-*` variables are empty | Default `insetsHandling: 'native'`; use `env()` or set `'css'` |
| App Link opens browser instead of app | Wrong fingerprint (use Play signing key), redirect on `assetlinks.json`, or missing `autoVerify` |
| Release crashes, debug works | R8 stripped a class: check `missing_rules.txt`, add keep rules |
| CORS errors against API | Allow origin `https://localhost` on the backend (or enable `CapacitorHttp` knowingly) |
| `JAVA_HOME` / wrong JDK in CLI | Point `JAVA_HOME` to Android Studio's bundled JBR |
