# Project context

Fill this in during Phase 0. Agents treat this file as the source of truth for
conventions. If something isn't here or in the repo, agents must ask, not guess.

A placeholder is one of the names below written between double curly braces (the
name `PROJECT_NAME` is the placeholder for the project's name). `scripts/bootstrap-new-project.sh`
fills the ones it asks for; fill the rest by hand. A file that still holds a placeholder is
not filled in (`scripts/bootstrap-check.sh` FAILs while the hosting type is one). The list
names them without braces, so a filled-in file holds no double curly brace at all.

Placeholders (the complete list):

| Name | What goes there |
|-------------|-----------------|
| `PROJECT_NAME` | the project's name |
| `PROJECT_DESCRIPTION` | what it does, in two sentences |
| `HOSTING_TYPE` | `Supabase-hosted`, `self-hosted Supabase` or `plain Postgres` |
| `REPO_URL` | the GitHub repository URL (`https://github.com/<owner>/<repo>`) |
| `SUPABASE_PROJECT` | the Supabase project's display name and region (never its ref, keys or passwords) |
| `PRODUCTION_URL` | the app's production URL, or "not decided yet" |
| `DEPLOY_PATH` | `Supabase GitHub integration` or `CI job (supabase db push)` |
| `NODE_VERSION` | the version in `.nvmrc` |
| `NPM_VERSION` | the npm version in `package.json#packageManager` |
| `SUPABASE_CLI_VERSION` | the `supabase` devDependency in `package.json` |
| `POSTGRES_MAJOR` | `major_version` in `supabase/config.toml` |
| `FRAMEWORK_VERSIONS` | e.g. Next.js, React and TypeScript versions from the lockfile |
| `TEST_RUNNER_VERSION` | the Vitest version from the lockfile |
| `LINT_VERSION` | the ESLint (and eslint-config-next) versions from the lockfile |
| `CSP_E2E_TESTS` | the project's CSP e2e test files, once they exist (roles/devops-cicd.md rule 6) |
| `PROXY_BYPASS_E2E_TESTS` | the project's proxy-bypass header test files, once they exist (same rule) |
| `FOLDER_LAYOUT` | the folder layout (fill by hand) |
| `NAMING` | naming of files, components, tables and columns (fill by hand) |
| `API_STYLE` | route handlers, server actions or edge functions (fill by hand) |
| `VALIDATION_LIBRARY` | the validation library (fill by hand) |
| `ERROR_FORMAT` | the error format the APIs return (fill by hand) |
| `EXAMPLE_FILES` | one existing file per pattern: API route, component, migration, test (fill by hand) |
| `BASELINE_NA_ROWS` | one table row (row number, reason) per baseline row that doesn't apply, or a row saying none (fill by hand; security confirms) |

## Project

- **Name:** {{PROJECT_NAME}}
- **What it does (2 sentences):** {{PROJECT_DESCRIPTION}}
- **Hosting type:** {{HOSTING_TYPE}}
- **Repo URL:** {{REPO_URL}}
- **Supabase project:** {{SUPABASE_PROJECT}}. The project ref, keys and passwords are never written in files; CI reads them from the GitHub Environment `production` (main only).
- **Production URL:** {{PRODUCTION_URL}}
- **Deploy path:** {{DEPLOY_PATH}}

## Stack and pinned versions

| Tool | Version | Pinned in |
|------|---------|-----------|
| Node | {{NODE_VERSION}} | `.nvmrc`, `package.json#engines` |
| Package manager | npm {{NPM_VERSION}} | `package.json#packageManager` |
| Supabase CLI | {{SUPABASE_CLI_VERSION}} | `package.json` devDependency / CI setup step |
| Postgres image | {{POSTGRES_MAJOR}} | `supabase/config.toml` (`major_version`) |
| Framework (e.g. Next.js) | {{FRAMEWORK_VERSIONS}} | lockfile |
| Test runner | Vitest {{TEST_RUNNER_VERSION}} | lockfile |
| Lint | {{LINT_VERSION}} | lockfile |

Every version in `package.json` is exact (`.npmrc` has `save-exact=true` and `engine-strict=true`).

## Commands (agents use only these)

| Purpose | Command |
|---------|---------|
| Install | `npm ci` |
| Dev server | `npm run dev` |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Unit/integration tests (only the files a change touches) | `bash scripts/db-lock.sh run -- npx vitest run <files>` |
| End-to-end tests (only the files a change touches) | `bash scripts/db-lock.sh run -- npx playwright test <files>` |
| CSP e2e tests (devops-cicd rule 6) | {{CSP_E2E_TESTS}} |
| Proxy-bypass header tests (devops-cicd rule 6) | {{PROXY_BYPASS_E2E_TESTS}} |
| Build | `npm run build` |
| Start local DB | `npx supabase start` |
| Reset local DB from migrations | `bash scripts/db-lock.sh run -- npx supabase db reset` |
| DB tests | `bash scripts/db-lock.sh run -- npx supabase test db [<files>]` |
| Generate DB types | `npx supabase gen types typescript --local > types/database.ts` |
| SQL lint | `bash scripts/db-lock.sh run -- npx supabase db lint` |
| New migration | `npx supabase migration new <what>` |
| Done gate (GitHub CI only) | `bash scripts/verify.sh --brief tasks/<id>/TASK_BRIEF.md`, run by CI's `verify` job on the draft PR |
| Phase 0 gate | `bash scripts/bootstrap-check.sh` |

Use `npx supabase` so the pinned CLI from `node_modules` runs, not a global install.

The full suite (`scripts/verify.sh`, `npm test`, `npm run test:e2e` with no files) runs only on GitHub CI
(`ORCHESTRATOR.md` section 3b). On the PC or the agent machine, run only the tests a change touches, one test job at
a time, each through `bash scripts/db-lock.sh run -- <command>`. Plain `npm test` and `npm run test:e2e` fail outside
`db-lock.sh run` (guards in `vitest.config.ts` and `playwright.config.ts`). `bash scripts/db-lock.sh status` shows who
holds the lock. `bash scripts/db-lock.sh restart-stack` restarts the local stack from this worktree. Never run
`npm audit fix` locally.

## Conventions

- **Folder layout:** {{FOLDER_LAYOUT}}
- **Naming (files, components, tables, columns):** {{NAMING}}
- **API style (route handlers / server actions / edge functions):** {{API_STYLE}}
- **Validation library:** {{VALIDATION_LIBRARY}}
- **Error format returned by APIs:** {{ERROR_FORMAT}}
- **Where an example of each lives:** {{EXAMPLE_FILES}}

## Role paths

Leave empty to use the defaults in `roles/README.md`. List only overrides; no
path may belong to two roles.

| Role | Allowed paths (globs) |
|------|-----------------------|
| devops-cicd | `.npmrc`, `vitest.config.*`, `eslint.config.*`, `tsconfig.json`, `next.config.*` (tooling config) |
| git-release | `PROJECT_CONTEXT.md` (Phase 0 fill-in; later edits need the person's OK) |

## Exposed DB schemas

- Schemas exposed to the API: `public` (plus `graphql_public` per `supabase/config.toml`)
- Schemas checked by the drift check: `public`

## Environment variables (names only, never values)

| Name | Client or server | Where it's stored |
|------|------------------|-------------------|
| `NEXT_PUBLIC_SUPABASE_URL` | client | hosting provider |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client | hosting provider |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | hosting provider, GitHub Environment `production` secret (main only) |
| `SUPABASE_DRIFT_DB_URL` | CI only (drift check) | GitHub Environment `production` secret (main only) |
| `GATE_APP_ID` | CI only (merge gate) | GitHub Environment `merge-gate` variable (main only) |
| `GATE_APP_PRIVATE_KEY` | CI only (merge gate) | GitHub Environment `merge-gate` secret (main only); never a repository or organization secret |
| `MAILPIT_URL` | tests only, if the e2e tests read e-mails | not stored: read at run time from `npx supabase status -o env` (local stack) |

## Security baseline: rows that don't apply

List any row from `rules/security-baseline.md` that doesn't apply, with a reason.
Every other row applies. **security** confirms the list in the first threat model.

| Row | Reason it's N/A |
|-----|-----------------|
{{BASELINE_NA_ROWS}}

## Hard constraints

- Agents never write to production (AGENT_RULES §4); every merge to `main` deploys migrations.
- No new paid services, tools or major dependencies without the person's approval.
- Production changes only via migrations merged to `main` and applied by automation.
