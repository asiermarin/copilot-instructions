// Copy to src/testing/transloco-testing.ts.
// Loads the real translation files so a missing key shows up as the key text and fails assertions.
import { TranslocoTestingModule, TranslocoTestingOptions } from '@jsverse/transloco';
import en from '../../public/i18n/en.json';
import es from '../../public/i18n/es.json';

// Add every feature scope as '<scope>/<lang>' (e.g. import assetsEn from '../../public/i18n/assets/en.json' → 'assets/en': assetsEn).
const LANGS = { en, es };

export function getTranslocoTestingModule(options: TranslocoTestingOptions = {}) {
  return TranslocoTestingModule.forRoot({
    langs: LANGS,
    preloadLangs: true,
    ...options,
    translocoConfig: {
      availableLangs: ['en', 'es'],
      defaultLang: 'en',
      // Must match provideAppI18n.
      scopes: { autoPrefixKeys: false },
      ...options.translocoConfig,
    },
  });
}
