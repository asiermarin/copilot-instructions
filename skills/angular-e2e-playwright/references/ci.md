# CI for Playwright E2E

Two pipelines, matching the suites in [SKILL.md](../SKILL.md#44-suites-mocking-and-runtime-config):

- **PR gate**: `@mocked` tests, chromium + mobile-chrome, sharded, against the local server started by `webServer`.
- **Post-deploy smoke**: `@smoke` tests, all projects, against the deployed environment (`E2E_BASE_URL`).

## Rules

- Run in the official image `mcr.microsoft.com/playwright:v<version>-noble`, pinned to **exactly** the `@playwright/test` version in `package-lock.json` (example: `v1.66.1-noble` with `@playwright/test@1.66.1`). The image contains browsers and OS dependencies, not the npm package: still run `npm ci`. Upgrade both together.
- Without the container, run `npx playwright install --with-deps` after `npm ci`.
- Set `CI=true` so the config enables `forbidOnly`, retries and `globalTimeout`.
- Always publish JUnit results and the HTML report, also when tests fail.
- Shard with `--shard=<index>/<total>`; each shard writes a `blob` report (`E2E_BLOB_REPORT=1`) and a final job merges them with `npx playwright merge-reports`.
- Run `npm run e2e:typecheck` before the tests; Playwright does not type-check.

## Secrets

- Test-user credentials live in pipeline secret variables (Azure DevOps variable group linked to Key Vault, GitHub environment secrets). Never in the repository, `config.json`, HAR files or logs.
- Azure DevOps does not expose secret variables to scripts automatically: map each one in the step `env:` block.
- Use dedicated test users per environment, least privilege, no interactive MFA; rotate like any other secret.
- `playwright/.auth/*.json` contains tokens: never publish it as an artifact. Traces may contain tokens too; keep report artifacts restricted to the project and short-lived.

## Browser Caching

- Caching browsers is not recommended: restoring the cache takes about as long as downloading, and OS dependencies cannot be cached. The container image already contains the browsers.
- Cache npm instead (`~/.npm`, keyed on `package-lock.json`).
- If agents cannot run containers and caching is still required, cache `~/.cache/ms-playwright` (Linux) keyed on the exact Playwright version, and still run `npx playwright install-deps`.

## Azure DevOps

```yaml
trigger: none
pr:
  branches:
    include: [main]

variables:
  npm_config_cache: $(Pipeline.Workspace)/.npm

resources:
  containers:
    - container: playwright
      image: mcr.microsoft.com/playwright:v1.66.1-noble   # same version as @playwright/test
      options: --ipc=host

stages:
  - stage: e2e_pr
    displayName: E2E (mocked)
    jobs:
      - job: shard
        displayName: Playwright shard
        pool:
          vmImage: ubuntu-latest
        container: playwright
        strategy:
          parallel: 4
        timeoutInMinutes: 40
        steps:
          - task: Cache@2
            inputs:
              key: 'npm | "$(Agent.OS)" | package-lock.json'
              path: $(npm_config_cache)
            displayName: Cache npm
          - script: npm ci
            displayName: Install dependencies
          - script: npm run e2e:typecheck
            displayName: Type-check E2E
          - script: >-
              npx playwright test --grep @mocked
              --project=chromium --project=mobile-chrome
              --shard=$(System.JobPositionInPhase)/$(System.TotalJobsInPhase)
            displayName: Run Playwright
            env:
              CI: 'true'
              E2E_BLOB_REPORT: '1'
              E2E_OIDC_AUTHORITY: $(E2E_OIDC_AUTHORITY)
              E2E_ADMIN_USER: $(E2E_ADMIN_USER)
              E2E_ADMIN_PASSWORD: $(E2E_ADMIN_PASSWORD)   # secret: mapped explicitly
          - task: PublishTestResults@2
            condition: succeededOrFailed()
            inputs:
              testResultsFormat: JUnit
              testResultsFiles: junit.xml
              searchFolder: test-results
              testRunTitle: E2E mocked shard $(System.JobPositionInPhase)
            displayName: Publish JUnit results
          - task: PublishPipelineArtifact@1
            condition: succeededOrFailed()
            inputs:
              targetPath: blob-report
              artifact: blob-report-$(System.JobPositionInPhase)-$(System.JobAttempt)
            displayName: Publish blob report

      - job: merge_reports
        displayName: Merge HTML report
        dependsOn: shard
        condition: succeededOrFailed()
        pool:
          vmImage: ubuntu-latest
        container: playwright
        steps:
          - script: npm ci
            displayName: Install dependencies
          - task: DownloadPipelineArtifact@2
            inputs:
              buildType: current
              itemPattern: blob-report-*/**
              targetPath: $(Pipeline.Workspace)/blobs
          - script: |
              mkdir -p all-blob-reports
              find "$(Pipeline.Workspace)/blobs" -name '*.zip' -exec cp {} all-blob-reports/ \;
              npx playwright merge-reports --reporter html ./all-blob-reports
            displayName: Merge reports
          - task: PublishPipelineArtifact@1
            inputs:
              targetPath: playwright-report
              artifact: playwright-report-$(System.JobAttempt)
            displayName: Publish HTML report
```

- The mocked suite needs a test IdP reachable from the job (`E2E_OIDC_AUTHORITY`): a shared test realm, or an OSS mock IdP declared under `resources.containers` and attached with `services:`. Verify the service hostname and issuer URL your IdP image reports before relying on it.
- With retried runs, `$(System.JobAttempt)` keeps artifact names unique; download only the latest attempt when merging if old blobs must be excluded.

Post-deploy smoke stage (append after the deployment stage of the release pipeline):

```yaml
  - stage: e2e_smoke
    displayName: E2E smoke (test environment)
    dependsOn: deploy_test
    variables:
      - group: e2e-test-users        # variable group linked to Key Vault
    jobs:
      - job: smoke
        pool:
          vmImage: ubuntu-latest
        container: playwright
        timeoutInMinutes: 30
        steps:
          - script: npm ci
            displayName: Install dependencies
          - script: npx playwright test --grep @smoke
            displayName: Run smoke tests
            env:
              CI: 'true'
              E2E_BASE_URL: $(E2E_BASE_URL)
              E2E_ADMIN_USER: $(E2E_ADMIN_USER)
              E2E_ADMIN_PASSWORD: $(E2E_ADMIN_PASSWORD)
          - task: PublishTestResults@2
            condition: succeededOrFailed()
            inputs:
              testResultsFormat: JUnit
              testResultsFiles: junit.xml
              searchFolder: test-results
              testRunTitle: E2E smoke
          - task: PublishPipelineArtifact@1
            condition: succeededOrFailed()
            inputs:
              targetPath: playwright-report
              artifact: playwright-smoke-report-$(System.JobAttempt)
```

With `E2E_BASE_URL` set, the config skips `webServer` and runs against the deployed app.

## GitHub Actions

```yaml
name: e2e
on:
  pull_request:
    branches: [main]

jobs:
  mocked:
    timeout-minutes: 40
    runs-on: ubuntu-latest
    container:
      image: mcr.microsoft.com/playwright:v1.66.1-noble   # same version as @playwright/test
      options: --user 1001
    strategy:
      fail-fast: false
      matrix:
        shardIndex: [1, 2, 3, 4]
        shardTotal: [4]
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: lts/*
          cache: npm
      - run: npm ci
      - run: npm run e2e:typecheck
      - run: >-
          npx playwright test --grep @mocked
          --project=chromium --project=mobile-chrome
          --shard=${{ matrix.shardIndex }}/${{ matrix.shardTotal }}
        env:
          CI: 'true'
          E2E_BLOB_REPORT: '1'
          E2E_OIDC_AUTHORITY: ${{ vars.E2E_OIDC_AUTHORITY }}
          E2E_ADMIN_USER: ${{ secrets.E2E_ADMIN_USER }}
          E2E_ADMIN_PASSWORD: ${{ secrets.E2E_ADMIN_PASSWORD }}
      - uses: actions/upload-artifact@v5
        if: ${{ !cancelled() }}
        with:
          name: blob-report-${{ matrix.shardIndex }}
          path: blob-report
          retention-days: 3

  merge-reports:
    if: ${{ !cancelled() }}
    needs: [mocked]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: lts/*
          cache: npm
      - run: npm ci
      - uses: actions/download-artifact@v5
        with:
          path: all-blob-reports
          pattern: blob-report-*
          merge-multiple: true
      - run: npx playwright merge-reports --reporter html ./all-blob-reports
      - uses: actions/upload-artifact@v5
        with:
          name: playwright-report
          path: playwright-report
          retention-days: 14
```

Post-deploy smoke job (in the deployment workflow, after the deploy job):

```yaml
  smoke:
    needs: [deploy-test]
    runs-on: ubuntu-latest
    environment: test                 # environment-scoped secrets and vars
    container:
      image: mcr.microsoft.com/playwright:v1.66.1-noble
      options: --user 1001
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v6
        with:
          node-version: lts/*
          cache: npm
      - run: npm ci
      - run: npx playwright test --grep @smoke
        env:
          CI: 'true'
          E2E_BASE_URL: ${{ vars.E2E_BASE_URL }}
          E2E_ADMIN_USER: ${{ secrets.E2E_ADMIN_USER }}
          E2E_ADMIN_PASSWORD: ${{ secrets.E2E_ADMIN_PASSWORD }}
      - uses: actions/upload-artifact@v5
        if: ${{ !cancelled() }}
        with:
          name: playwright-smoke-report
          path: |
            playwright-report
            test-results/junit.xml
          retention-days: 14
```

## Visual Baselines

Screenshot names include project and platform (`…-chromium-linux.png`) and rendering differs per OS, so baselines are generated in the same pinned container CI uses:

```powershell
docker run --rm --ipc=host --init -v "${PWD}:/work" -w /work `
  mcr.microsoft.com/playwright:v1.66.1-noble `
  /bin/bash -c "npm ci && npx playwright test --grep @visual --project=chromium --update-snapshots"
```

- Review the updated PNGs in the pull request like code; never accept baselines generated on Windows or macOS.
- `npm ci` inside the container replaces `node_modules` with Linux binaries; run `npm ci` again on the host afterwards.
- A failing `toHaveScreenshot` in CI is investigated with the diff in the HTML report, not fixed by raising `maxDiffPixels`.
