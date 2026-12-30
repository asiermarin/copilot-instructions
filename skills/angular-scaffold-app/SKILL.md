---
name: angular-scaffold-app
description: 'Scaffold a new Angular 22 application following the organization standard: zoneless standalone app with strict TypeScript and SCSS, feature-first layout (core / shared / features), app.config.ts composition root, typed runtime configuration (public/config.json loaded before bootstrap), authenticated shell with OIDC, Transloco i18n, Angular Material + Aria, central error handling, Vitest with coverage thresholds and JUnit/Sonar reports, angular-eslint with layer boundaries, nginx container and CI stages. USE FOR: new frontend, new Angular app, bootstrap Angular project, start a web/mobile front end. DO NOT USE FOR: adding a feature to an existing app (use angular-add-feature), migrating an old app in place, .NET solutions (use dotnet-scaffold-solution).'
argument-hint: 'App name (kebab-case), API base URL, OIDC authority + client id + scopes, application roles, languages, target platforms (web, Android, iOS)'
---

# Scaffold an Angular Application

Follow `typescript-angular`, `angular-architecture`, `angular-solid-design` and `angular-testing`. Skeleton code is in [project-layout.md](./references/project-layout.md); files to copy are in [assets/](./assets/).

## 1. Inputs

Ask for anything missing:

| Input | Example |
|---|---|
| App name (kebab-case) | `asset-portal` |
| Component selector prefix | `app` |
| API base URL (local) | `https://localhost:5001` |
| OIDC authority, public client id, scopes | `https://id.example.com/realms/main`, `asset-portal-spa`, `openid profile email offline_access assets.api` |
| Role claim and application roles | `roles`; `asset-admin`, `asset-reader` |
| Languages (first = default) | `en`, `es` |
| Platforms | web only, or web + Android/iOS (Capacitor) |
| CI system | Azure DevOps or GitHub Actions |

## 2. Procedure

1. **Create the workspace** (Node 24 LTS, latest Angular CLI). Zoneless, Vitest and the esbuild application builder are defaults:

   ```powershell
   npx @angular/cli@latest new <app-name> --style=scss --ssr=false --prefix=app --ai-config=none
   ```

   The repository already provides AI instructions, so don't generate another set with `--ai-config`.
2. **Strict compiler.** In `tsconfig.json` confirm `strict`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, and add `resolveJsonModule`. In `angularCompilerOptions` keep `strictTemplates`, `strictInjectionParameters`, `strictInputAccessModifiers`, `strictStandalone`, and set `extendedDiagnostics.defaultCategory` to `error`.
3. **UI:** `ng add @angular/material` (custom theme with `mat.theme`, typography, density) and `npm i @angular/cdk @angular/aria`.
4. **Lint and format:** `ng add angular-eslint`; enable the template accessibility config; add the layer rules from [project-layout.md](./references/project-layout.md#eslintconfigjs-dependency-rule) (`npm i -D eslint-plugin-boundaries`). Copy [.editorconfig](./assets/.editorconfig). Optional: Prettier with `prettier-plugin-organize-imports`.
5. **Unit tests (Vitest):**
   - `npm i -D @vitest/coverage-v8 vitest-sonar-reporter`.
   - Copy [vitest-base.config.mts](./assets/vitest-base.config.mts) to the root, [test-providers.ts](./assets/test-providers.ts) to `src/`, [transloco-testing.ts](./assets/transloco-testing.ts) to `src/testing/`, and replace [tsconfig.spec.json](./assets/tsconfig.spec.json).
   - Configure the `test` target and scripts as in [project-layout.md](./references/project-layout.md#angularjson-relevant-parts).
6. **Runtime configuration:**
   - Copy [config.template.json](./assets/config.template.json) to `public/`, create `public/config.json` with local values.
   - Create `core/config/app-config.ts` and `load-app-config.ts`, then bootstrap from `main.ts` as in [project-layout.md](./references/project-layout.md#srcmaints).
7. **Core skeleton:** `app.config.ts`, `app.routes.ts`, `app.navigation.ts`, `app.ts`, `core/http`, `core/errors`, `core/notifications`, `core/logging`, `core/layout` (shell, home, forbidden, not-found pages) from [project-layout.md](./references/project-layout.md). Shared UI (`confirm-dialog`, `empty-state`) is created by the first feature that needs it (see `angular-add-feature`).
8. **i18n:** run the `angular-i18n-transloco` skill (provider function, HTTP loader, title strategy, `common.*` keys for every language, keys-manager config).
9. **Authentication:** run the `angular-oidc-auth` skill (`provideAppAuth`, `AuthSession`, `authGuard`, `roleGuard`, callback page, `roles.ts`). Register the SPA client in the identity provider with the local and deployed redirect URIs.
10. **Container:** copy [Dockerfile](./assets/Dockerfile) to `deploy/` and [default.conf](./assets/default.conf) to `deploy/nginx/`. Replace `<app-name>`, pin base images, and add the API/IdP hosts to the CSP/`connect-src` you deploy.
11. **E2E:** run the `angular-e2e-playwright` skill (config, auth setup, first smoke test, axe scan).
12. **Mobile (optional):** run the `angular-capacitor-mobile` skill.
13. **CI pipeline** (follow `azure-devops-pipelines` for Azure DevOps): `npm ci` → `npm run lint` → `npm run i18n:check` → `npm run test:ci` (publish JUnit + coverage, SonarQube analysis) → `npm run build` → Playwright mocked suite → container build, scan and push. Deploy-time variables fill `config.template.json`.
14. **README** (use the `create-readme` skill): prerequisites, commands, configuration keys table, how to add a feature.

## 3. Verify

```powershell
npm run lint
npm run test:ci
npm run build
npm run e2e
docker build -f deploy/Dockerfile -t <app-name>:local .
docker run --rm -p 8080:8080 -e API_BASE_URL=https://localhost:5001 -e OIDC_AUTHORITY=https://id.example.com -e OIDC_CLIENT_ID=<client-id> -e OIDC_SCOPE="openid profile" -e OIDC_ROLE_CLAIM=roles -e TELEMETRY_CONNECTION_STRING= <app-name>:local
```

- [ ] `npm start` redirects to the identity provider; after login the shell renders with role-filtered navigation.
- [ ] A missing or placeholder `config.json` shows the bootstrap error page instead of a blank screen.
- [ ] Coverage thresholds pass; `reports/junit.xml`, `reports/sonar-report.xml` and `coverage/**/lcov.info` exist.
- [ ] ESLint fails when `shared` imports `core` or a feature imports another feature.
- [ ] No `zone.js`, Karma, Jest, `NgModule` (except third-party wrappers), `standalone: true` or explicit `OnPush`.
- [ ] No secrets in the repo; `config.json` holds public values only; `/config.json` is served with `Cache-Control: no-store`.
- [ ] Axe scan of the shell has no violations; initial bundle is within budget.
- [ ] First commit: `#<work-item>: build: scaffold <app-name>`.
