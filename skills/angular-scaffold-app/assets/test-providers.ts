// Copy to src/test-providers.ts and reference it from angular.json → test → options → "providersFile".
// Providers every spec needs. Keep this list short; specific providers belong in each spec.
import { EnvironmentProviders, Provider, importProvidersFrom } from '@angular/core';
import { provideTranslocoLocale } from '@jsverse/transloco-locale';
import { provideTranslocoMessageformat } from '@jsverse/transloco-messageformat';
import { LOCALE_BY_LANG } from './app/core/i18n/i18n.providers';
import { getTranslocoTestingModule } from './testing/transloco-testing';

const testProviders: (Provider | EnvironmentProviders)[] = [
  importProvidersFrom(getTranslocoTestingModule()),
  ...provideTranslocoLocale({ langToLocaleMapping: LOCALE_BY_LANG }),
  // Declared after the testing module so its transpiler wins.
  provideTranslocoMessageformat({ locales: ['en', 'es'] }),
];

export default testProviders;
