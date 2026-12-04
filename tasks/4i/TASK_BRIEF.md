# Task 4i: package the framework as the template repository `agent-team-framework`

| Field | Value |
|-------|-------|
| State | SPEC_READY |
| Owner role | devops-cicd (build: export, bootstrap script, template-only files, workflow and script changes); qa-test (tests: `tests/integration/**`); security (design note before the build, then the gate); git-release (first publish to the template repo, with the person); product-spec (sub-briefs 4ia-4ie from this brief) |
| Branch | one per slice (section "Slices"): `chore/4ia-template-ready`, `feat/4ib-template-export`, `ci/4ic-gate-private-repos`, `chore/4id-template-publish`, `feat/4ie-plugin-and-skills`. This brief itself: `docs/4i-template-packaging` |
| Worktree | `../wt-4i<x>-<role>` per slice (e.g. `../wt-4ia-devops-cicd`, `../wt-4ia-qa-test`) |
| Depends on | 4r (PR #36, main `df7e6f1`); the person's decision `tasks/decisions/2026-12-03-4i-framework-own-repo.md` |

## Request

1. `tasks/4/PLAN.md`, row **4i template packaging**: "New repo layout `agent-team-framework/` (or a `template`
   branch): framework files only (ORCHESTRATOR, rules, roles, templates, scripts, workflows, tests of the framework),
   pilot app stripped; `scripts/bootstrap-new-project.sh` copies it into a new repo and fills PROJECT_CONTEXT
   placeholders; README with the Phase 0 checklist."
2. `tasks/4/PLAN.md`, **4i additions (the person, 2026-11-26 20:00 UTC)**: Claude Code plugin (`.claude-plugin/` with
   `marketplace.json` and `plugin.json`) for a one-line install; roles as skills (`name` / `description` frontmatter on
   each role file, e.g. `/backend-dev`); role self-checks (small scripts next to the roles that use them, e.g. an RLS
   checker for db-architect); gate limits (a "what this can't catch" note on each gate).
3. The person's decision, 2026-12-03 14:41 UTC, "I will go with A" (a new separate repo, not a template branch), with
   the repo name `agent-team-framework` chosen and the repo created on 2026-12-04
   (`tasks/decisions/2026-12-03-4i-framework-own-repo.md`). Intended use: customers make their own repos from the
   template and use their own Claude account or API key. The template carries no owner names, keys or project values;
   the bootstrap script asks for them; the Phase 0 checklist walks a new owner through their own merge-gate GitHub App,
   environment, secrets and settings.
4. Step 5 (`tasks/4/PLAN.md`) starts from this template: a fresh project bootstrapped from it (the ERP-style dashboard).

State of the new repo (read-only `gh api repos/masterege96/agent-team-framework`, 2026-12-04): exists, `private: true`,
`is_template: true`, default branch `main`, empty (size 0). Push access for agents is **not** tested: agents can push
there only once the person grants the Claude GitHub App access to that repository. Until then slice 4id is
`BLOCKED` on the person; slices 4ia-4ic don't need the new repo.

## Goal

A new owner clicks "Use this template" on `agent-team-framework`, runs `bash scripts/bootstrap-new-project.sh`, answers
a few questions (no secrets), follows the README's Phase 0 checklist (their own merge-gate App, environments, secrets,
branch protection, labels) and ends with `bash scripts/bootstrap-check.sh` passing and CI green on their first PR. The
template is produced from AutomationTest by a repeatable export, so every later framework fix made (and gated) in
AutomationTest can be re-exported. AutomationTest stays the pilot app and the only place framework changes are made.

## Definitions (used by every AC)

- **Framework file (F):** goes into the template byte-identical to AutomationTest.
- **Genericise file (G):** belongs to the framework but holds owner names, repo names, App names or ids, Supabase
  project values, pointers into the pilot's task history, or depends on pilot files or pilot git history. It goes into
  the template only after it is made generic: preferably **in place in AutomationTest** (so the export copies it
  byte-identical), otherwise by an explicit, listed substitution at export time.
- **Pilot file (P):** the to-do app, its tests, the task history (`tasks/**`, `specs/**`), the filled
  `PROJECT_CONTEXT.md`, `CHANGELOG.md`. Never goes into the template.
- **Template-only file (T):** exists only in the template (README with the Phase 0 checklist, the template's own
  CHANGELOG, an empty `tasks/` skeleton, the placeholder page of Q4, the version file). Its source lives in
  AutomationTest under a protected path (AC-B3) and is excluded from AutomationTest's own app.
- **Owner values (deny list):** `masterege96`, `AutomationTest`, `AutomationTests`, `automation-test`,
  `automationtest-merge-gate`, `6043332`, matched case-insensitively, plus any value the person adds. The deny list
  lives in AutomationTest only and is itself never exported.
- **Export:** a command run in an AutomationTest checkout at a named commit that writes a clean tree (no `.git` from
  AutomationTest) containing only F, made-generic G and T files.
- **Exported tree:** the output of one export. **Template repo:** `masterege96/agent-team-framework`.
- **History-pinned test:** a test that reads a fixed AutomationTest commit (`git show 2ba244c:...`, `491996d`,
  `5c3aa7e`), a pilot task file (`tasks/<id>/...`, a pilot decision file) or asserts what one past task's branch
  changed. It can't pass in a repo with a fresh history.
- **User-facing text:** anything a script or workflow prints (`echo`, `bad`/`fail`/`skip` messages, `::error::`
  lines, fix hints) and every Markdown file outside `tasks/` and `specs/`. Comments in scripts, workflows and tests are
  not user-facing (see Q6).

## Inventory (AutomationTest at `df7e6f1`, 256 tracked files)

Built by listing `git ls-files` and reading or grepping each file (owner values, task and spec citations, pilot file
references, fixed commit shas in tests). Counts: **F 45, G 22, P 189.**

### Framework, exported unchanged (F, 45)

| Path | Note |
|------|------|
| `.env.example`, `.gitattributes`, `.gitignore`, `.npmrc`, `.nvmrc`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.ts` | Generic. `vitest.config.ts` holds the 4g lock guard. |
| `AGENTS.md` | Next.js agent block; goes with the placeholder app (Q4). P if Q4 is "no app". |
| `.github/workflows/ci.yml`, `.github/workflows/drift.yml` | No project values; secret names only (`SUPABASE_DRIFT_DB_URL`). Comments cite tasks (Q6). |
| `roles/README.md`, `roles/backend-dev.md`, `roles/code-reviewer.md`, `roles/db-builder.md`, `roles/frontend-dev.md`, `roles/git-release.md`, `roles/product-spec.md` | Generic; ownership map uses the default Next.js layout (`app/`, `lib/`). Lesson ids like `(L14)` are tags, not paths. |
| `rules/AGENT_RULES.md`, `rules/database-and-deploy.md`, `rules/security-baseline.md` | Generic. |
| `scripts/board.sh`, `scripts/lessons.sh`, `scripts/db-lock.sh`, `scripts/gate-check.sh`, `scripts/gate-report.sh`, `scripts/prod-auth.mjs`, `scripts/ci/drift-judge.sh`, `scripts/ci/drift-url-check.sh`, `scripts/ci/install-gitleaks.sh` | No owner values in output. Headers cite pilot tasks (Q6); `gate-check.sh`'s header is pinned by tests (e.g. the 4ea decision path, "step P6b of tasks/4cb/TASK_BRIEF.md"), so it is exported as is. `board.sh`/`lessons.sh` exit 2 without a `tasks/` dir (AC-B6). |
| `supabase/.gitignore`, `supabase/production/drift-role.sql` | Generic; the person runs `drift-role.sql` once in their own project. |
| `supabase/migrations/20261125104017_init.sql`, `..._default_privileges_baseline.sql`, `..._function_privileges.sql` | Security baseline (least privilege on future objects). Comments cite the pilot incident; content is generic. Merged migrations are never edited (AGENT_RULES 19). |
| `supabase/templates/magic_link.html`, `supabase/templates/confirmation.html` | Generic "Enter this code to sign in" emails used by `config.toml`. |
| `supabase/tests/00_bootstrap_test.sql`, `01_default_privileges_test.sql`, `02_function_privileges_test.sql` | Test the baseline migrations and RLS-on-every-table (row 14). |
| `templates/TASK_BRIEF.md` | Generic. |
| `tests/integration/auth-config.test.ts`, `drift-workflow.test.ts`, `gate-check.test.ts`, `gate-yml.ts` | Read exported files only, fixtures in temp dirs, no fixed commit. |

### Framework, needs genericising (G, 22)

| Path | What is pilot-specific | Made generic how (default) |
|------|------------------------|----------------------------|
| `ORCHESTRATOR.md` | 3a names `automationtest-merge-gate` and app id `6043332` (twice); points to `tasks/lessons.md` L11, `tasks/4r/lessons.md`, `specs/4ca/`, `specs/4cb/`. | In place: "your merge-gate App (its id is the `merge-gate` environment variable `GATE_APP_ID`)"; history pointers moved to a note that names the source repo's history without owner values, or dropped (Q6). |
| `templates/PROJECT_CONTEXT.md` | Behind the pilot's filled file: no `db-lock.sh` command forms (4r), no test runner / lint rows, no `SUPABASE_DRIFT_DB_URL` or `MAILPIT_URL` rows, no "Done gate (CI only)" / "Phase 0 gate" rows; placeholders are blanks, not machine-fillable. | In place: same structure as the pilot's `PROJECT_CONTEXT.md` with every project value a named placeholder the bootstrap fills (AC-C3); the template's root `PROJECT_CONTEXT.md` is this file. |
| `.github/workflows/gate.yml` | `::error::` texts say "step P3" (a step of `tasks/4ca/TASK_BRIEF.md`). The PR-head fetch has no credentials and "works because the repo is public": in a **private** repo (the template and most customer repos) the gate stays red forever. | Slice 4ic (security design first). Messages point to the README Phase 0 checklist. |
| `.github/pull_request_template.md` | Example title "feat: add todo list"; "Paste the last line of `bash scripts/verify.sh`" (since 4r: CI's `verify` run). | In place. |
| `scripts/bootstrap-check.sh` | Fix hints name the App `automationtest-merge-gate` and "step P3/P5 in tasks/4ca/TASK_BRIEF.md"; the S19 accepted-risk block reads the pilot decision `2026-11-25-4d-...` (absent in the template: then plain FAIL, which is correct). | In place: hints point to the README checklist steps; S19 code may stay (fails closed without the file). |
| `scripts/verify.sh` | Three fix hints cite `tasks/lessons.md L5` (the archive isn't exported). | In place: hints say what to do without the archive path (or cite `rules/`/`roles/qa-test.md`). |
| `roles/db-architect.md` | Example `supabase/tests/03_todos_test.sql` (pilot file). | In place: describe the example, or point to a framework test. |
| `roles/devops-cicd.md` | Rule 6 names pilot tests `tests/e2e/csp.spec.ts`, `tests/e2e/abuse/row1-...spec.ts` and "task 3: sections 6, 3.5, 3.7". | In place: "the project's CSP e2e tests and proxy-bypass suite (listed in `PROJECT_CONTEXT.md`)". `drift-workflow.test.ts` pins only item 5 (`drift.yml`), not rule 6. |
| `roles/qa-test.md` | "tasks/lessons.md L5". "Done when" text is pinned by `verify-fixes.test.ts` AC24. | In place, keeping AC24's pinned text or moving the pin with it. |
| `roles/security.md` | "task 3 example: `specs/3/threat-model.md` section 4". | In place. |
| `package.json`, `package-lock.json` | `"name": "automation-test"`; app dependencies of the pilot (`@supabase/ssr`, `zod`, ...). | Export substitution of `name` to a placeholder the bootstrap fills; dependency set per Q4 (devops-cicd lists it; any removal regenerates the lockfile with the pinned npm). |
| `next.config.ts` | Baseline security headers (row 11, framework) plus pilot comments and `cacheComponents: false` that exists only for the pilot's nonce CSP in `proxy.ts`. | Template version keeps the headers; CSP stays the project's job (security, per project). |
| `playwright.config.ts` | Lock guard (framework, 4g) plus the pilot's e2e setup (`MAILPIT_URL` required, comments on task 3 suites). | Keep the guard and the generic web-server setup; `MAILPIT_URL` only if a test needs it. |
| `supabase/config.toml` | `project_id = "AutomationTest"`; the rest is the baseline auth config (row 9, tested by `auth-config.test.ts`) and the 554xx port block. | Export substitution of `project_id` to a placeholder the bootstrap fills (slug of the project name). |
| `supabase/production/auth.json` | `expected` values are what the pilot's production held after the 2b checklist runs; `source` fields cite pilot runs. A new project's production starts at Supabase defaults, so `prod-auth.mjs` would refuse. | devops-cicd with security: template `expected` = the hosted defaults of a new project, each with its source and the date read; `target` = the baseline values. |
| `tests/integration/db-lock.test.ts` | Runs the pilot test `tests/integration/cookie-options.test.ts` to prove the Vitest guard (AC23). | In place: use a framework test file or a fixture. |
| `tests/integration/gate-app.test.ts` | History-pinned: `git show 2ba244c:...` and `git diff 2ba244c -- ...`. | Split: history-pinned parts move to a pilot-only test file (not exported); the rest exported. |
| `tests/integration/gate-spoof.test.ts` | History-pinned: `491996d`, `2ba244c`. | Same split. |
| `tests/integration/verify-fixes.test.ts` | Reads the pilot decision `tasks/decisions/2026-11-25-4d-supabase-secrets-accepted-until-step4.md`; history-pinned `491996d`, `2ba244c`; pins `bootstrap-check.sh` hint text naming `tasks/4ca/TASK_BRIEF.md`. | Decision text as an inline fixture; history-pinned parts split out; pinned hint moves with the new text. |
| `tests/integration/task-scripts.test.ts` | AC5 and AC9 run `board.sh`/`lessons.sh` on the pilot's own `tasks/`; AC10 diffs the archives against `5c3aa7e` (skips without it). | AC5/AC9/AC10 move to the pilot-only file; the fixture tests are exported. |
| `tests/integration/prod-auth.test.ts` | AC2 pins the pilot's 16 `expected` values; AC1's branch check fails on **any** later branch that adds a migration, DB test or `config.toml` change (also a latent bug in AutomationTest itself, e.g. for step 5 work). | Value pins follow the template's `auth.json`; the branch-diff check moves to the pilot-only file (or is fixed for both). |

### Pilot, stays out (P, 189)

| Path | Count |
|------|-------|
| `tasks/**` (briefs, lessons, decisions, `tasks/lessons.md` and `tasks/decisions.md` archives, incidents, `tasks/4/PLAN.md`) | 53 |
| `specs/**` (threat models, schemas, gate reports, post-deploy) | 67 |
| App code: `app/**` (9), `components/**` (5), `lib/**` (20, incl. colocated unit tests), `public/**` (5), `types/database.ts`, `proxy.ts` | 41 |
| `tests/e2e/**` (journeys, abuse tests, support helpers incl. Mailpit/auth helpers) | 20 |
| `tests/integration/app-code-static.test.ts`, `cookie-options.test.ts`, `csp.test.ts`, `security-headers.test.ts` | 4 |
| `supabase/migrations/20261125165117_create_todos.sql`, `supabase/tests/03_todos_test.sql` | 2 |
| `PROJECT_CONTEXT.md` (filled), `CHANGELOG.md` (pilot release history, links to the pilot repo) | 2 |

### Tricky files (why they need care)

- **`gate.yml` on private repos:** the PR-head fetch is unauthenticated. The template is private and customers may keep
  their repos private, so as is the gate can never pass there. Slice 4ic.
- **History-pinned tests** (`gate-app`, `gate-spoof`, `verify-fixes`, `task-scripts`, `prod-auth` AC1/AC2): fail or
  throw in a fresh history. They stay valid in AutomationTest, so they are split, not deleted (AGENT_RULES 21).
- **`db-lock.test.ts`** depends on a pilot test file.
- **`verify.sh` with no app:** it requires `typecheck`, `lint`, `test`, `build` scripts and FAILs when the build writes
  no client bundle (L27 fix). With the pilot app stripped and nothing in its place, CI's `verify` is red (Q4).
- **`verify.sh` scope check and the template repo's own PRs:** CI needs `tasks/<id>/TASK_BRIEF.md` for the branch, and
  the template has no task history (Q5).
- **`board.sh` / `lessons.sh`** exit 2 when there is no `tasks/` dir: the template needs a `tasks/` skeleton.
- **`supabase/production/auth.json`** values are the pilot's production state, not a new project's.
- **Owner values in history:** AutomationTest's git history holds owner names and pilot work; the template must start
  from a fresh history.

## How the template is produced (behaviour, not design)

1. **One source of truth.** Framework changes are made, reviewed and gated in AutomationTest only. The template repo is
   never edited by hand, except the person's settings.
2. **Classified, fail closed.** Every tracked file of AutomationTest is listed in exactly one class (F, G with its
   substitution, P, or the source of a T file). An export of a commit with an unlisted tracked file stops with the
   list of unlisted files and writes nothing, so every new file must be classified in the PR that adds it.
3. **Repeatable.** Export of the same AutomationTest commit twice gives byte-identical trees. The exported tree has a
   version file naming the template version and the AutomationTest commit sha it came from (no repo or owner name).
4. **Fresh history.** The template repo gets new commits made from exported trees; it never receives AutomationTest's
   history or objects.
5. **Checked before it leaves.** After writing the tree, the export checks it: deny list 0 hits (all files, file
   names included), gitleaks clean, no `tasks/**` except the skeleton, no `specs/**`, no P path, no unfilled
   substitution marker. Any failure: non-zero exit, tree marked unusable (or removed).
6. **Proven in AutomationTest's CI.** A CI job in AutomationTest exports the PR head into a temp dir and runs, in that
   tree: the export checks, the framework tests (Vitest, the exported `tests/integration/**`), the DB tests, and a
   non-interactive bootstrap dry run. A red job means the framework change breaks the template.
7. **Published by a person-approved PR in the template repo** (4id; Q5).

## Acceptance criteria

Given/When/Then; each names an observable result. Sections A-E are the slices (one PR each; section "Slices").

### A. Template-ready in place (slice 4ia; AutomationTest stays green)

- [ ] **AC-A1 (owner values in user-facing text):** Given the F and G files at the 4ia head, When `git grep -i` runs
  for each deny-list value over them (excluding comments in scripts, workflows and tests per Q6), Then there are 0 hits
  in user-facing text. Except `package.json`, `package-lock.json`, `supabase/config.toml`, whose values are replaced at
  export (AC-B4).
- [ ] **AC-A2 (no dangling pointers in user-facing text):** Given the F and G files, When every repo-relative path
  cited in user-facing text is listed, Then each one is a framework or template-only path, or a pattern
  (`tasks/<id>/...`); none is a P path (e.g. no `tasks/4ca/TASK_BRIEF.md`, `tasks/lessons.md L5`,
  `supabase/tests/03_todos_test.sql`, `tests/e2e/csp.spec.ts`).
- [ ] **AC-A3 (bootstrap-check hints):** Given branch protection pins `merge-gate` to GitHub Actions (15368), any
  source, or no `merge-gate`, or the `merge-gate` environment is missing, When `bootstrap-check.sh` runs with a stub
  `gh`, Then the FAIL line's fix names the README's Phase 0 checklist step and "your merge-gate App", and no App name,
  app id or pilot task path.
- [ ] **AC-A4 (tests split, nothing weakened):** Given AutomationTest, When CI runs, Then every test that ran before
  4ia still runs and passes in AutomationTest (same count or more; history-pinned tests live in pilot-only files), and
  the framework test files list (AC-B9) contains no history-pinned test.
- [ ] **AC-A5 (no pilot file needed by framework tests):** Given a checkout with every P path deleted (and `tasks/`
  reduced to the skeleton), When the framework test files run, Then none fails because a P file or a fixed pilot commit
  is missing.
- [ ] **AC-A6 (PROJECT_CONTEXT template):** Given `templates/PROJECT_CONTEXT.md`, Then it has every section and row of
  the pilot's filled `PROJECT_CONTEXT.md` (Commands in the `db-lock.sh run` form from 4r, "Done gate (GitHub CI only)",
  "Phase 0 gate", Environment variables incl. `SUPABASE_DRIFT_DB_URL`), and every project value is a named placeholder
  from one documented list; it contains no deny-list value and no value of the pilot.
- [ ] **AC-A7 (prod-auth latent bug):** Given a branch that adds a migration (fixture or real), When
  `prod-auth.test.ts` runs, Then it doesn't fail for that reason.

### B. Export (slice 4ib)

- [ ] **AC-B1 (fail closed on unlisted files):** Given an AutomationTest commit with one tracked file that is in no
  class, When the export runs, Then it exits non-zero, names that file, and writes no tree.
- [ ] **AC-B2 (only F, G, T):** Given a fully classified commit, When the export runs, Then the exported tree's file
  list equals F + G + T exactly (compared with the classification), and contains no `.git` of AutomationTest.
- [ ] **AC-B3 (protected):** Given the export script, its classification list, the deny list and every T source file,
  Then each sits under a path `scripts/gate-check.sh` treats as protected (today's list, or the list extended in this
  slice), so a change to any of them needs the person's `framework-change-approved` label.
- [ ] **AC-B4 (substitutions):** Given the exported tree, Then `package.json`/`package-lock.json` `name` and
  `supabase/config.toml` `project_id` hold the bootstrap placeholders, the root `PROJECT_CONTEXT.md` is
  `templates/PROJECT_CONTEXT.md`, and no other G file differs from AutomationTest except by a substitution listed in
  the classification.
- [ ] **AC-B5 (deny list and secrets):** Given the exported tree, When the export's checks run, Then the deny list has
  0 hits (contents and file names, case-insensitive) and `gitleaks` over the tree finds nothing. Negative control: a
  planted `AutomationTest` in a comment, and a planted fake key, each make the export exit non-zero.
- [ ] **AC-B6 (tasks skeleton):** Given the exported tree, Then `tasks/` exists with only the skeleton (e.g. a short
  README, an empty `decisions/`), there is no `specs/` content, and `bash scripts/board.sh` and
  `bash scripts/lessons.sh` exit 0 there.
- [ ] **AC-B7 (repeatable):** Given the same AutomationTest commit, When the export runs twice into two dirs, Then the
  trees are byte-identical (`diff -r` empty), and the version file names the template version and the source commit
  sha (and nothing else identifying).
- [ ] **AC-B8 (README):** Given the exported tree, Then `README.md` exists with: what the framework is, the stack it
  assumes, the "Phase 0 checklist" (AC-D1), "Running tests" (CI only, `db-lock.sh` locally, per ORCHESTRATOR 3b), and
  the open points of Q1-Q3 written for a customer ("visibility, plan, license: see your agreement").
- [ ] **AC-B9 (framework tests in the template):** Given the exported tree after `npm ci`, When the framework test
  files run through `bash scripts/db-lock.sh run -- npx vitest run <files>` and `npx supabase test db`, Then all pass
  with 0 failures; the files are exactly the exported `tests/integration/**` plus `supabase/tests/**`.
- [ ] **AC-B10 (CI job in AutomationTest):** Given a PR in AutomationTest, When CI runs, Then a job (name chosen by
  devops-cicd, not one of `verify`, `db-check`, `secrets`, `merge-gate`, `gate-run`, `gate-open`, `gate-report`) runs
  the export of the PR head and AC-B2, B5, B6, B9 and a non-interactive bootstrap dry run (AC-C) in the exported tree,
  and is red if any fails. It gets no secret and `contents: read` only.
- [ ] **AC-B11 (verify.sh green in the template):** Given the exported tree pushed to a throwaway repo (or the CI job
  of AC-B10 running `verify.sh` there on a task branch with a brief), Then `verify.sh` ends `PASS` with the placeholder
  app of Q4 (build writes a client bundle; the bundle scan runs and passes).

### C. `scripts/bootstrap-new-project.sh` (slice 4ib)

- [ ] **AC-C1 (asks, never for secrets):** Given a repo made from the template, When the owner runs
  `bash scripts/bootstrap-new-project.sh`, Then it asks only for: project name; what it does (2 sentences); GitHub repo
  `owner/name` (default from `git remote get-url origin`); hosting type (Supabase-hosted / self-hosted Supabase / plain
  Postgres); production URL or "not decided"; deploy path (Supabase GitHub integration / CI job); optional Supabase
  project display name and region. It never asks for a key, token, password, connection string, project ref, App id or
  private key, and its prompt text says so.
- [ ] **AC-C2 (refuses secret-shaped answers):** Given an answer that looks like a secret (patterns at least those of
  `verify.sh`'s basic scan: `sk_live_`, `sk-ant-`, `AKIA...`, `-----BEGIN`, `postgres://user:pass@`, a JWT `eyJ...`,
  `sbp_...`, a 20-lowercase-letter Supabase project ref), When it is entered, Then the script refuses it with a message
  that names the kind (never echoes the value) and asks again (or exits 1 in non-interactive mode); nothing is written.
- [ ] **AC-C3 (fills placeholders):** Given valid answers, When the script finishes, Then `PROJECT_CONTEXT.md` has no
  placeholder left, `package.json`/`package-lock.json` `name` and `supabase/config.toml` `project_id` hold the slug of
  the project name, and no other file changed (`git status` lists only these, plus removed template-only files of Q5).
- [ ] **AC-C4 (stores nothing secret, touches nothing remote):** Given any run, Then the script writes no `.env*`
  file, reads no `.env*` file, makes no network call (no `gh`, `curl`, `supabase` remote command), and doesn't commit
  or push. Test: run with a `PATH` whose `gh`, `curl`, `git push` stubs record calls: 0 calls.
- [ ] **AC-C5 (no overwrite):** Given a `PROJECT_CONTEXT.md` with no placeholders left, When the script runs again,
  Then it exits 1 with "already bootstrapped" and changes nothing.
- [ ] **AC-C6 (non-interactive):** Given every answer as flags or env vars, When run with no TTY, Then it behaves as
  AC-C3 (used by AC-B10); a missing required answer exits 2 with usage.
- [ ] **AC-C7 (bad input):** Given an empty name, a name with a newline or a control character, an `owner/name` not
  matching GitHub's format, or a value over 200 characters, Then it is refused as in AC-C2. Values are written as
  literal text (no shell or sed interpretation: a name like `$(touch x)` or `a/b&c` ends up verbatim and creates no
  file).
- [ ] **AC-C8 (next steps):** Given a successful run, Then the last lines print the README Phase 0 checklist heading
  and the next command (`bash scripts/bootstrap-check.sh`).

### D. README Phase 0 checklist (slice 4ib; content checked by reading)

- [ ] **AC-D1:** The checklist lists, in order, each step marked **(you)** when only the owner can do it, with where in
  GitHub/Supabase it is done and how to check it:
  1. Make the repo from the template (owner's account or org); visibility; the plan note of Q2.
  2. Local tools: pinned Node/npm, Docker, `npm ci`; Git Bash on Windows.
  3. Run `bash scripts/bootstrap-new-project.sh`; review; commit; push `main`.
  4. **(you)** Create your own merge-gate GitHub App (the 4ca P1 settings, generic: Checks read/write, Metadata read,
     webhook off, no events, installable only on your account), install it on this repo only.
  5. **(you)** Environment `merge-gate`: deployment branches exactly `main`; variable `GATE_APP_ID`; secret
     `GATE_APP_PRIVATE_KEY` from the key file (non-synced folder, delete the file afterwards, exactly one key).
  6. **(you)** Your Supabase project; deploy path (GitHub integration or CI job); Environment `production` (main only)
     with `SUPABASE_DRIFT_DB_URL`; run `supabase/production/drift-role.sql` once in your SQL editor; production auth
     settings with `node scripts/prod-auth.mjs` (check, then apply).
  7. **(you)** Branch protection on `main`: PR required, 0 approvals, required checks `verify`, `db-check`, `secrets`
     (GitHub Actions) and `merge-gate` pinned to **your App by name** (never "Any source"), "Do not allow bypassing"
     on. Note: the App appears in the source list only after it posted a check, so open one throwaway PR first.
  8. **(you)** Labels: `framework-change-approved`, `destructive-approved`, `drift`.
  9. **(you)** Give your Claude account or Claude Code (GitHub App) access to this repo; your own Claude account or API
     key is configured in Claude, never in a repo file.
  10. `bash scripts/bootstrap-check.sh` ends `PASS`; then the first task.
  Plus the key-compromise runbook (4ca P8, generic) and the merge rule (4ca P9, generic).
- [ ] **AC-D2:** The README holds no deny-list value, no secret value, and no step that asks to paste a secret into a
  file, chat, issue or brief.

### E. gate.yml in private repos (slice 4ic; security design note first)

- [ ] **AC-E1:** Given a private repo with the gate set up, When a PR is opened, Then `gate-run` fetches the PR head and
  judges it (PASS or FAIL by `gate-check.sh`), instead of failing at the fetch.
- [ ] **AC-E2:** The credential used for the fetch is read-only (`contents: read`), is used only by the fetch step, is
  not persisted in the checkout (`persist-credentials: false` stays), and no PR code is checked out or run (the
  existing 4b/4c/4ca static tests still pass, updated only where the fetch step changes).
- [ ] **AC-E3:** In a public repo the behaviour is unchanged (fixture or static test).
- [ ] **AC-E4:** The `::error::` texts name the README Phase 0 checklist step instead of "step P3".

### F. Plugin, skills, self-checks, gate limits (slice 4ie; the person's 2026-11-26 additions)

- [ ] **AC-F1 (plugin):** Given the template repo, When a user adds it as a Claude Code plugin marketplace and installs
  the plugin with one command (documented in the README), Then the roles are available.
- [ ] **AC-F2 (roles as skills):** Given each `roles/*.md` (except `README.md`), Then it starts with frontmatter `name`
  (the role name) and `description` (one line: when to use it), and `/backend-dev` (etc.) loads that role in Claude
  Code. The existing tests that read role files still pass.
- [ ] **AC-F3 (self-checks):** Given db-architect's self-check (at least the RLS checker), When run against a migration
  that creates a table in an exposed schema without RLS or without explicit grants, Then it exits non-zero and names
  the table; on the framework's own migrations it exits 0. Other self-checks: listed in the 4ie sub-brief.
- [ ] **AC-F4 (gate limits):** Given each gate (verify.sh secret scan, client-bundle scan, destructive scan, SQL lint,
  gate-check spoof rules, the App check, drift check, bootstrap-check), Then a "What this can't catch" note exists
  (README section or next to the gate) naming at least one concrete limit each.

### G. Publish and dry run (slice 4id; git-release with the person; needs the Claude GitHub App access)

- [ ] **AC-G1:** Given the person granted access, When the first export is published, Then the template repo's `main`
  holds the exported tree of a named AutomationTest commit (version file), with a history that contains no
  AutomationTest commit (`git log` of the template shows only template commits; deny list 0 hits over all commits).
- [ ] **AC-G2:** Given the template repo, Then its CI (`verify`, `db-check`, `secrets`) is green on the publish PR.
- [ ] **AC-G3:** Given a throwaway repo made from the template by the person (private), When the README checklist is
  followed, Then `bootstrap-check.sh` ends `PASS` and a throwaway PR gets the App `merge-gate` check (proves AC-E1 live).
  Results recorded in `tasks/4id/live-checks.md`.

### H. Bookkeeping

- [ ] **AC-H1:** Each slice PR names its sub-brief (`tasks/4ia/TASK_BRIEF.md` ...), whose ACs are copied from this
  brief; this brief's State becomes `DONE` only when 4ia-4ie are `DONE`.
- [ ] **AC-H2:** No file outside the slice's allowed paths changes (verify.sh scope check).

## Security rows that apply

From `rules/security-baseline.md` (security confirms in the design note):

- [ ] **Row 13 (`.env` in Git / secrets):** the template ships no secret and no `.env`; the bootstrap never asks for or
  writes a secret (AC-C1, C2, C4); the export runs gitleaks and the deny list (AC-B5); the template has a fresh history
  (AC-G1). Abuse tests: planted key and owner value (AC-B5), secret-shaped answers (AC-C2), stubs record network calls
  (AC-C4).
- [ ] **Row 3 (API key in the browser):** the client-bundle scan still runs and passes in the template (AC-B11).
- [ ] **Row 14 (query your database):** the baseline migrations and RLS-on-every-table test ship (AC-B9).
- [ ] **Row 9 (guess the login code):** the auth baseline in `config.toml` ships and `auth-config.test.ts` passes;
  `auth.json` starts from a new project's real state (G table).
- [ ] **Gate integrity (S14 family, 4ca/4cb):** private-repo fetch credential (AC-E1-E4); the export and its lists are
  protected paths (AC-B3); the AutomationTest CI job holds no secret (AC-B10); each new owner pins their own App (AC-D1).
- [ ] **Supply chain to customers:** what the template ships is decided only by reviewed, labelled AutomationTest
  changes; the template repo isn't edited by hand.
- Rows 1, 2, 4-8, 10-12: N/A (no app feature). Security confirms.

## Slices (one PR each, in this order; each under ~400 changed lines where possible)

| Slice | What | Owner roles | Needs |
|-------|------|-------------|-------|
| **4ia** template-ready in place | Section A | devops-cicd (scripts, workflows text), qa-test (test split), the orchestrator drafts `ORCHESTRATOR.md` / `roles/*.md` text (the person's files) | label |
| **4ib** export + bootstrap + README | Sections B, C, D | devops-cicd, qa-test | label; security design note |
| **4ic** gate.yml in private repos | Section E | devops-cicd, qa-test | label; security design note first |
| **4id** first publish + dry run | Section G | git-release with the person | the person grants the Claude GitHub App access to `agent-team-framework`; the person's settings there (Q5) |
| **4ie** plugin, skills, self-checks, gate limits | Section F | devops-cicd, qa-test, the orchestrator (role frontmatter text) | label; then a re-export (4id procedure) |

## Scope

**Allowed paths** (umbrella; each sub-brief narrows to its slice). `tasks/**` is always allowed.

```
# 4ia: in place
ORCHESTRATOR.md
roles/**
templates/**
scripts/bootstrap-check.sh
scripts/verify.sh
.github/pull_request_template.md
tests/integration/**
# 4ib: export, bootstrap, template-only sources, CI job
scripts/**
packaging/**                 # template-only sources (README, CHANGELOG, tasks skeleton, placeholder page); name final in 4ib
.github/workflows/ci.yml     # or a new workflow file for the AC-B10 job
.github/workflows/*.yml
next.config.ts
playwright.config.ts
package.json
package-lock.json
# 4ic
.github/workflows/gate.yml
# 4ie
.claude-plugin/**
# security (Design), every slice
specs/4i*/threat-model.md
```

**Out of scope:**

- Step 5 (the second app from the template, the ERP-style dashboard): it starts after 4id.
- Step 10 (the desktop app / control panel, subscriptions, Stripe or Paddle).
- Any change to the pilot app (`app/**`, `lib/**`, `components/**`, `proxy.ts`, `tests/e2e/**`), its migrations or its
  production.
- Exporting the pilot's history, lessons or decisions (`tasks/**`, `specs/**`) into the template.
- `rules/AGENT_RULES.md` rule 20 wording (4r out of scope; still the person's call).
- Labels, branch protection, environments, secrets, App creation, repo visibility and settings: the person's.
- A license, pricing, or a public release (Q1-Q3).
- Making AutomationTest consume the template (it stays the source).

## Inputs

- `tasks/4/PLAN.md` (row 4i, "4i additions"); `tasks/decisions/2026-12-03-4i-framework-own-repo.md`.
- The inventory above (`git ls-files` at `df7e6f1`).
- `tasks/4ca/TASK_BRIEF.md` "The person's steps" P1-P9 (source of the README checklist, made generic);
  `specs/4ca/threat-model.md`, `specs/4cb/` (App check, R1-R6).
- `ORCHESTRATOR.md` 2 (Phase 0), 3a, 3b; `scripts/bootstrap-check.sh` (what Phase 0 checks); `scripts/verify.sh`
  (scope check, project checks, bundle scan); `.github/workflows/gate.yml` (fetch step comment on public repos).
- `PROJECT_CONTEXT.md` (structure for the template version), `templates/PROJECT_CONTEXT.md`.
- `tests/integration/*` (history pins listed in the G table).

## Destructive change?

- [x] No. Nothing in AutomationTest is deleted; pilot files stay. The template repo starts empty.
- [ ] Yes

## Open questions (defaults apply unless the person says otherwise)

- **Q1 (public or private):** **Default: private** until the person decides before any sale. Customers' own repos can
  be either; the README says what private needs (Q2) and 4ic makes the gate work in private repos.
- **Q2 (GitHub plan):** branch protection rules and environment deployment-branch rules on **private** repos need a
  paid GitHub plan (Pro for a personal account, Team for an organization; devops-cicd confirms against GitHub's docs at
  build time and cites them with the date read). **Default:** the README states the requirement; `bootstrap-check.sh`
  already FAILs when protection can't be read or is missing, so an unpaid private repo can't pass Phase 0 silently.
- **Q3 (license):** **Default: no license file** while private (all rights reserved). The person picks one before any
  sale or public release.
- **Q4 (app in the template):** (a) a minimal placeholder Next.js page (one layout and one page, no auth, no DB calls),
  so `verify.sh`'s build and client-bundle scan run unchanged; or (b) no app at all and a `verify.sh` "framework only"
  mode. **Default: (a).** (b) adds a switch that turns off the L27 bundle-scan FAIL, which a PR could misuse.
- **Q5 (how the template repo's `main` is updated):** **Default:** each export is pushed to a branch
  `release/template-<version>` in the template repo and opened as a PR; required checks there are `verify`, `db-check`,
  `secrets` only (the merge gate already ran on the source change in AutomationTest); the person merges. For
  `verify.sh`'s scope check, the template carries one maintenance brief (`tasks/template/TASK_BRIEF.md`, allowed paths
  = the framework paths) that `bootstrap-new-project.sh` removes in a new project. The person disables the `gate`
  workflow in the template repo's Actions settings (no App there). Alternative: install a second merge-gate App on
  the template repo and gate exports there too.
- **Q6 (task-history citations in comments):** **Default:** comments in scripts, workflows and tests keep their task
  citations (some are pinned by tests); the README says they refer to the framework's development history, which isn't
  included. User-facing text has none (AC-A2). Alternative: rewrite every comment (large diff, re-pins many tests).
- **Q7 (bootstrap: in place or copy):** **Default: in place**, in a repo made with GitHub's "Use this template" (GitHub
  does the copy). Alternative: also a `--target <dir>` mode that copies the template into an empty folder.
- **Q8 (slicing):** **Default:** five PRs 4ia-4ie in the order above, each with its own sub-brief from this one.
  Alternative: one large PR (hard to review, against product-spec rule 2).
- **Q9 (template version numbering):** **Default:** SemVer starting `0.1.0`, a tag per publish in the template repo,
  and a template CHANGELOG that lists framework changes only (no pilot task ids).
- **Q10 (AutomationTest CI job required):** **Default:** the AC-B10 job runs on every AutomationTest PR; the person
  adds it to `main`'s required checks after its first green run (a settings change, the person's).

## Handoff notes for others

- **security (design note before the build of 4ib and 4ic):** `specs/4ib/threat-model.md` and
  `specs/4ic/threat-model.md` (or one `specs/4i/threat-model.md` covering both). Cover: what can leak into the template
  (owner values, pilot history, secrets in history, generated files like `.next/`); the deny list and gitleaks as the
  only automatic stops and their limits; the bootstrap's input handling (secret-shaped answers, injection into
  `sed`/JSON/TOML writes); the private-repo fetch credential in a `pull_request_target` workflow (scope, which step
  holds it, fork PRs, what a PR can make the fetch do); the AC-B10 CI job (no secret, runs PR code in AutomationTest
  like `verify` does); the template repo with no merge gate (Q5) and who can push there; `auth.json` starting values.
  Add ACs to section E/B if needed.
- **devops-cicd:** before the build, write a "contract for qa-test" Handoff entry per slice: the export's command
  line, exit codes and output lines, where the classification and deny list live, the substitution markers, the
  bootstrap's prompts, flags and env names, messages and exit codes. Confirm Q2 against GitHub's docs (date read). Keep
  `verify.sh`, `gate-check.sh`, `gate-report.sh` behaviour unchanged apart from the hint texts (4ia) and the fetch step
  (4ic). The template repo may not be reachable yet: everything in 4ia-4ic works without it.
- **qa-test:** split history-pinned tests into pilot-only files without dropping any assertion (AC-A4); fixture tests
  for the export (temp git repos, as `gate-check.test.ts`) and the bootstrap (stubs on `PATH` recording `gh`, `curl`,
  `git push`, `supabase`); run only touched tests locally through `bash scripts/db-lock.sh run -- npx vitest run
  <files>`, one job at a time; the full suite is CI's (ORCHESTRATOR 3b).
- **Orchestrator:** create the sub-briefs 4ia-4ie (or ask product-spec) when each slice starts; ask the person for the
  Claude GitHub App access to `agent-team-framework` before 4id, and for Q5's Actions setting there.

### The person's steps (plain words)

1. Before 4id: give the Claude GitHub App access to `masterege96/agent-team-framework` (GitHub > Settings >
   Applications > Claude > Configure > Repository access > add it). Tell the orchestrator "access given".
2. In 4id: merge the publish PR in `agent-team-framework`; in that repo, Actions > the `gate` workflow > Disable (Q5).
3. Before any sale: decide Q1-Q3.

---

## Handoff (each role appends; never delete earlier entries)

### product-spec, 2026-12-04

- **Changed:** `tasks/4i/TASK_BRIEF.md` (new); `tasks/decisions/2026-12-03-4i-framework-own-repo.md` (new, the
  person's decision); `tasks/4r/TASK_BRIEF.md` (State `DONE (PR #36, df7e6f1)`, orchestrator Handoff entry, as asked).
- **Verified:** inventory from `git ls-files` at `df7e6f1` (256 files: F 45, G 22, P 189), with `git grep` for the
  deny-list values, task/spec citations, pilot file references and fixed commit shas in `tests/integration/**`; read
  `ORCHESTRATOR.md`, `roles/product-spec.md`, `templates/*`, `scripts/verify.sh`, `scripts/bootstrap-check.sh`,
  `.github/workflows/{ci,gate}.yml`, `supabase/config.toml`, `supabase/production/auth.json`, `package.json`,
  `tasks/4ca/TASK_BRIEF.md` P1-P9. `board.sh`/`lessons.sh` in an empty dir: exit 2. Read-only
  `gh api repos/masterege96/agent-team-framework`: private, template, empty. Tests (the only one reading the real
  `tasks/` tree): `bash scripts/db-lock.sh run -- npx vitest run tests/integration/task-scripts.test.ts`: 39/39 pass.
- **Left to do:** security design notes (4ib, 4ic); sub-briefs; builds; the person's access grant before 4id.
- **Next role must know:** the private-repo fetch in `gate.yml` blocks every private customer repo (4ic);
  `prod-auth.test.ts` AC1 fails on any future branch that adds a migration (AC-A7, also hits step 5 in AutomationTest);
  `verify.sh` needs an app to build (Q4).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
