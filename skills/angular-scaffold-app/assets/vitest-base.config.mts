// Copy to the repo root and reference it from angular.json → test → options → "runnerConfig": "vitest-base.config.mts".
// Coverage options (thresholds, include/exclude, reporters) stay in angular.json; this file holds what the builder doesn't expose.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    restoreMocks: true,
    reporters: ['default', 'junit', ['vitest-sonar-reporter', { outputFile: 'reports/sonar-report.xml' }]],
    outputFile: { junit: 'reports/junit.xml' },
  },
});
