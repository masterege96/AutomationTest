# Task 4i: package the framework as the template repository `agent-team-framework`

| Field | Value |
|-------|-------|
| State | DONE (4ia PR #37; 4ib-1 #38, 4ib-2 #39, 4ib-3 #40; 4ic #41; 4id #42-44, template 0.1.0; 4ie #45-47, template 0.1.1) |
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
`is_template: true`, default branch `main`, empty (size 0). The Claude GitHub App has had access to it since
2026-12-04 12:11Z. **Agents push nothing there until the person has set the `main` ruleset and the tag ruleset of Q5
(F13, AC-G5)**. The person decided on 2026-12-04 to make the template repo public (Q1, D6;
`tasks/decisions/2026-12-04-4i-template-public.md`), so its `main` can be protected without a paid plan; the switch
to public happens at the 4id step, together with the rulesets. Slices 4ia-4ic don't need the
new repo.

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
- **Export (security F1):** a command that takes a commit id, resolves it with `git rev-parse --verify <id>^{commit}`,
  and writes a clean tree built **only from git objects of that commit** (`git ls-tree -r -z` and `git cat-file blob`):
  never the working tree, the index, untracked or ignored files, `git archive`, checkout filters or attributes. The
  classification, substitution list, deny list and T sources are read from the same commit. Output contains no `.git`
  of AutomationTest, no timestamp, host name, user name or absolute path. It contains only F, made-generic G and T
  files.
- **Shape scan (F3):** a scan of the exported tree for identifying values by their shape rather than by name (project
  refs, Supabase and Vercel hosts, e-mail addresses, `github.com/<owner>/` paths, Claude session links), with a
  reviewed allowlist. **Hashed deny entries (F3):** SHA-256 of values that must not be written in AutomationTest
  either; the export compares every token of the same shape against them. The allowlists and hashed entries are
  protected files (AC-B3).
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
| `supabase/production/auth.json` | `expected` values are what the pilot's production held after the 2b checklist runs; `source` fields cite pilot runs. A new project's production starts at Supabase defaults, so `prod-auth.mjs` would refuse. | devops-cicd with security (F16): template `expected` = a new hosted project's defaults, each with `source` = a public doc URL or "new project, read <date>" (no pilot run cited); `target` values, `managed` keys and `ALLOWED_KEYS` in `prod-auth.mjs` byte-identical to AutomationTest; each target that needs a paid Supabase plan is named in the README with its source and date. README: on "REFUSED", record what production shows through a PR with a decision file; never loosen a target or `ALLOWED_KEYS` to make it pass. |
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

- **`gate.yml` on private repos:** the PR-head fetch is unauthenticated. Customers may keep their copies private (the
  template repo itself becomes public in 4id), so as is the gate can never pass there. Slice 4ic.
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
   never edited by hand, except the person's settings. Any commit on the template's `main` whose tree doesn't match an
   AutomationTest export (AC-G4) is an incident: stop publishing, treat customers who copied since then as affected
   (D5) (F14). One exception, recorded 2026-12-07 (4id): the person's placeholder commit that creates the empty
   template's `main` (one file `README.md` with the text `placeholder`, authored by the person's GitHub identity) so
   that the first publish can be a PR; the first release commit has it as parent and replaces its tree.
2. **Classified, fail closed.** Every tracked file of AutomationTest is listed in exactly one class (F, G with its
   substitution, P, or the source of a T file). An export of a commit with an unlisted tracked file stops with the
   list of unlisted files and writes nothing, so every new file must be classified in the PR that adds it. The export
   reads git objects of the named commit only, never the checkout (F1), and refuses symlinks, submodules, `..` or
   absolute entries and duplicate output paths (F2).
3. **Repeatable.** Export of the same AutomationTest commit twice gives byte-identical trees. The exported tree has a
   version file naming the template version and the AutomationTest commit sha it came from (no repo or owner name).
   The export prints the git tree id of the exported tree (F5).
4. **Fresh history.** The template repo gets new commits made from exported trees; it never receives AutomationTest's
   history or objects.
5. **Checked before it leaves.** After writing the tree, the export checks it: deny list, shape scan and hashed
   entries 0 hits (all files, file names and binaries included), gitleaks with the export's own config clean, only
   allowlisted binaries, lockfile `resolved` URLs on the npm registry with `integrity`, no `tasks/**` except the
   skeleton, no `specs/**`, no P path, no unfilled substitution marker (F3, F4). Any failure: non-zero exit, the
   output dir is removed.
6. **Proven in AutomationTest's CI.** A CI job in AutomationTest exports the PR head into a temp dir and runs, in that
   tree: the export checks, the framework tests (Vitest, the exported `tests/integration/**`), the DB tests, and a
   non-interactive bootstrap dry run. A red job means the framework change breaks the template.
7. **Published by a person-approved PR in the template repo** (4id; Q5), whose tree id is checked against a fresh
   export of an AutomationTest `main` commit before the person merges (provenance, AC-G4). Nothing used for publishing
   is downloaded from a CI run.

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
- [ ] **AC-A8 (bootstrap-check covers a customer's whole Phase 0; F11):** With a stub `gh`, `bootstrap-check.sh`
  FAILs when (a) branch protection on `main` has `enforce_admins` off, allows force-pushes or deletions, or lacks any of
  `verify`, `db-check`, `secrets` with app id 15368; (b) the repo's default workflow token permission is not `read` or
  Actions may approve pull requests (`GET repos/{o}/{r}/actions/permissions/workflow`); (c) any repository secret or
  any organization secret visible to the repo (`GET repos/{o}/{r}/actions/organization-secrets`) is named `GATE_APP_*`
  or `SUPABASE_*`; (d) in full (non-offline) mode, the `merge-gate` environment, its branch policy, `GATE_APP_ID` or
  the `production` environment can't be read (today these SKIP and the run can still PASS). Each FAIL's fix names the
  README Phase 0 step. The pilot's own settings pass. This changes bootstrap-check's behaviour in AutomationTest too;
  the pilot is set up this way per ORCHESTRATOR 3a, so it should stay green; devops-cicd confirms before merge (the
  S19 accepted-risk handling of the pilot's repo-level `SUPABASE_*` secrets stays as it is while its decision is open).

### B. Export (slice 4ib)

- [ ] **AC-B1 (fail closed on unlisted files):** Given an AutomationTest commit with one tracked file that is in no
  class, When the export runs, Then it exits non-zero, names that file, and writes no tree. The export also exits
  non-zero and writes no tree when the commit has a tree entry with mode other than `100644`/`100755` (symlink,
  submodule), or when a classification, substitution or T entry names an absolute path, a path containing `..`, or an
  output path already produced by another entry. The output directory must not exist or be empty; on any failure it
  is removed. Exit codes and messages are in the devops-cicd contract; messages name the path, never a file's content
  (F2).
- [ ] **AC-B2 (only F, G, T):** Given a fully classified commit, When the export runs, Then the exported tree's file
  list equals F + G + T exactly (compared with the classification), and contains no `.git` of AutomationTest.
  Negative control (F1): an untracked `.env.local`, a file under `supabase/.temp/` and an uncommitted edit to an F file
  in the checkout are all absent from the exported tree, and a file with `$Format:%an$` is exported verbatim.
- [ ] **AC-B3 (protected):** Given the export script, its classification list, the deny list and every T source file,
  Then each sits under a path `scripts/gate-check.sh` treats as protected (today's list, or the list extended in this
  slice), so a change to any of them needs the person's `framework-change-approved` label. The shape-scan allowlist,
  the hashed deny entries, the gitleaks config of the export and the binary allowlist are included. Prefer placing the
  export script and lists under `scripts/` and the T sources under `templates/` (both already protected). If a new root
  such as `packaging/` is used, the same PR adds it to `PROTECTED_SPEC` in `scripts/gate-check.sh` and a test proves a
  change there without the label FAILs (F15).
- [ ] **AC-B4 (substitutions):** Given the exported tree, Then `package.json`/`package-lock.json` `name` and
  `supabase/config.toml` `project_id` hold the bootstrap placeholders, the root `PROJECT_CONTEXT.md` is
  `templates/PROJECT_CONTEXT.md`, and no other G file differs from AutomationTest except by a substitution listed in
  the classification.
- [ ] **AC-B5 (deny list, shape scan, secrets, binaries, lockfile; F3, F4):** Given the exported tree, When the
  export's checks run, Then (a) the deny list has 0 hits over contents and file names, case-insensitive, binary files
  included; (b) the shape scan has 0 hits: `[a-z]{20}` tokens not on its reviewed allowlist,
  `*.supabase.co`/`*.supabase.com` hosts other than `api.supabase.com` and `<ref>` placeholders, `*.vercel.app`
  hosts, e-mail addresses outside the example/placeholder domains, `github.com/<owner>/` paths outside its allowlist,
  `claude.ai/code/session` links; (c) hashed deny entries (SHA-256 of values that must not be published in
  AutomationTest) match no token of the same shape; (d) `gitleaks` in directory mode over the tree with the export's
  own config (default rules, no allowlist, any `.gitleaks.toml` in the tree ignored) finds nothing; (e) no non-text
  file except those on a reviewed allowlist with their blob hash; (f) every `resolved` in the exported
  `package-lock.json` starts with `https://registry.npmjs.org/` and has an `integrity` field. Negative controls, each
  making the export exit non-zero: a planted `AutomationTest` in a comment, `Master Ege96` in mixed case in a file
  name, a planted fake key, a planted 20-letter ref, a planted `x@gmail.com`, a planted `.gitleaks.toml` with an
  allowlist that would mute the fake key, an unlisted binary, a non-npm `resolved`.
- [ ] **AC-B6 (tasks skeleton):** Given the exported tree, Then `tasks/` exists with only the skeleton (e.g. a short
  README, an empty `decisions/`), there is no `specs/` content, and `bash scripts/board.sh` and
  `bash scripts/lessons.sh` exit 0 there.
- [ ] **AC-B7 (repeatable):** Given the same AutomationTest commit, When the export runs twice into two dirs, Then the
  trees are byte-identical (`diff -r` empty), and the version file names the template version and the source commit
  sha (and nothing else identifying), and the export prints the git tree id of the exported tree, the same on every
  run (F5).
- [ ] **AC-B8 (README):** Given the exported tree, Then `README.md` exists with: what the framework is, the stack it
  assumes, the "Phase 0 checklist" (AC-D1), "Running tests" (CI only, `db-lock.sh` locally, per ORCHESTRATOR 3b), and
  the open points written for a customer: their own copy's visibility, the paid GitHub plan a **private** copy needs
  for branch protection and environments (Q2), and the license (Q3); and a "Where to copy from" line: copy only from
  the canonical template repo; the version file names the source commit, so a copy can be compared with the source
  (R7; G4).
- [ ] **AC-B9 (framework tests in the template):** Given the exported tree after `npm ci`, When the framework test
  files run through `bash scripts/db-lock.sh run -- npx vitest run <files>` and `npx supabase test db`, Then all pass
  with 0 failures; the files are exactly the exported `tests/integration/**` plus `supabase/tests/**`.
- [ ] **AC-B10 (CI job in AutomationTest):** Given a PR in AutomationTest, When CI runs, Then a job (name chosen by
  devops-cicd, within the rules below) runs
  the export of the PR head and AC-B2, B5, B6, B9 and a non-interactive bootstrap dry run (AC-C) in the exported tree,
  and is red if any fails. It is triggered by `pull_request` only (never `pull_request_target`, `workflow_run` or
  `push` of a non-main branch), declares `permissions: contents: read` at the workflow level, declares no
  `environment:`, references no secret, uploads no artifact, writes the exported tree under `$RUNNER_TEMP`, and its job
  id and name are none of `verify`, `db-check`, `secrets`, `merge-gate`, `gate`, `gate-run`, `gate-open`,
  `gate-report` (F6).
- [ ] **AC-B11 (verify.sh green in the template):** Given the exported tree pushed to a throwaway repo (or the CI job
  of AC-B10 running `verify.sh` there on a task branch with a brief), Then `verify.sh` ends `PASS` with the placeholder
  app of Q4 (build writes a client bundle; the bundle scan runs and passes).

### C. `scripts/bootstrap-new-project.sh` (slice 4ib)

- [ ] **AC-C1 (asks, never for secrets):** Given a repo made from the template, When the owner runs
  `bash scripts/bootstrap-new-project.sh`, Then it asks only for: project name; what it does (2 sentences); GitHub repo
  `owner/name` (default from `git remote get-url origin`); hosting type (Supabase-hosted / self-hosted Supabase / plain
  Postgres); production URL or "not decided"; deploy path (Supabase GitHub integration / CI job); optional Supabase
  project display name and region. It never asks for a key, token, password, connection string, project ref, App id or
  private key, and its prompt text says so. The `owner/name` default is parsed from `git remote get-url origin` (local
  only) as GitHub `owner/name`; userinfo is stripped and never printed or written; if the URL holds userinfo the script
  warns "your git remote URL holds a credential: remove it" without the value. A URL answer must be
  `https://<host>[/<path>]` with no userinfo, query or fragment (F10).
- [ ] **AC-C2 (refuses secret-shaped answers):** Given an answer that looks like a secret (patterns at least
  `verify.sh`'s basic scan plus `ghp_`, `gho_`, `ghs_`, `ghu_`, `github_pat_`, `sb_secret_`, `sbp_`, `sk-ant-`,
  `sk_live_`, `sk-`, `AKIA`, `-----BEGIN`, `xox[abpr]-`, `AIza`, a JWT `eyJ...`, a URL with userinfo
  (`scheme://user:pass@`), any `postgres://`/`postgresql://` URL, a 20-lowercase-letter token (Supabase project ref),
  and any run of 32 or more characters with no space from `[A-Za-z0-9+/=_-]`; F10), When it is entered, Then the script refuses it with a message
  that names the kind (never echoes the value) and asks again (or exits 1 in non-interactive mode); nothing is written.
- [ ] **AC-C3 (fills placeholders):** Given valid answers, When the script finishes, Then `PROJECT_CONTEXT.md` has no
  placeholder left, `package.json`/`package-lock.json` `name` and `supabase/config.toml` `project_id` hold the slug of
  the project name, and no other file changed (`git status` lists only these, plus removed template-only files of Q5).
  Free-text answers are written only into `PROJECT_CONTEXT.md`; `package.json`, `package-lock.json` and `config.toml`
  receive only the slug, which matches `^[a-z][a-z0-9-]{0,38}[a-z0-9]$`. Replacement is a single pass; an answer
  containing the placeholder syntax is refused. All files are written all-or-nothing (temp file + rename); a failure
  leaves every file unchanged. A target that is not a regular file inside the repo (symlink, missing) stops the script
  with exit 1 (F10).
- [ ] **AC-C4 (stores nothing secret, touches nothing remote):** Given any run, Then the script writes no `.env*`
  file, reads no `.env*` file, makes no network call (no `gh`, `curl`, `supabase` remote command), and doesn't commit
  or push. Test (F10): run with a `PATH` whose `gh`, `curl`, `wget`, `npm`, `npx`, `supabase`, `ssh`, `nc` stubs and a
  `git` wrapper record calls: 0 calls of the stubs, and `git` called only with `remote get-url`, `rev-parse`, `status`
  or `diff` (no `push`, `fetch`, `pull`, `clone`, `ls-remote`, `commit`). The script sources no repository file and
  uses no `eval`.
- [ ] **AC-C5 (no overwrite):** Given a `PROJECT_CONTEXT.md` with no placeholders left, When the script runs again,
  Then it exits 1 with "already bootstrapped" and changes nothing.
- [ ] **AC-C6 (non-interactive):** Given every answer as flags or env vars, When run with no TTY, Then it behaves as
  AC-C3 (used by AC-B10); a missing required answer exits 2 with usage.
- [ ] **AC-C7 (bad input):** Given an empty name, a name with a newline or a control character, a value with `\r`, a
  NUL, U+2028/U+2029 or a bidi control character, an `owner/name` not matching GitHub's format, or a value over 200
  characters, Then it is refused as in AC-C2. Negative control: an answer `{{PROJECT_SLUG}}` (or whatever placeholder
  syntax is chosen) is refused (F10). Values are written as
  literal text (no shell or sed interpretation: a name like `$(touch x)` or `a/b&c` ends up verbatim and creates no
  file).
- [ ] **AC-C8 (next steps):** Given a successful run, Then the last lines print the README Phase 0 checklist heading
  and the next command (`bash scripts/bootstrap-check.sh`).

### D. README Phase 0 checklist (slice 4ib; content checked by reading)

- [ ] **AC-D1:** The checklist lists, in order, each step marked **(you)** when only the owner can do it, with where in
  GitHub/Supabase it is done and how to check it:
  1. Make the repo from the template under a **personal account** (an organization-owned repo can't approve a
     protected change yet: D2, AC-E7); visibility; the plan note of Q2. Don't tick "Include all branches".
  2. Local tools: pinned Node/npm, Docker, `npm ci`; Git Bash on Windows.
  3. Run `bash scripts/bootstrap-new-project.sh`; review; commit; push `main`.
  4. **(you)** Create your own merge-gate GitHub App (the 4ca P1 settings, generic: Checks read/write, Metadata read,
     webhook off, no events, installable only on your account), install it on this repo only. The App is used for
     nothing else: not the Claude GitHub App, not any App an agent or another tool holds a key for. Its only
     permission is Checks read/write (+ Metadata read).
  5. **(you)** Environment `merge-gate`: deployment branches exactly `main`; variable `GATE_APP_ID`; secret
     `GATE_APP_PRIVATE_KEY` from the key file (non-synced folder, delete the file afterwards, exactly one key).
     Create the environment and set "Selected branches and tags: main" **before** adding the secret. GitHub creates an
     environment automatically the first time a workflow names it, with all branches allowed: if `merge-gate` or
     `production` already exists, fix its branches first. Never store `GATE_APP_PRIVATE_KEY` or any `SUPABASE_*`
     value as a repository or organization secret. On a free plan with a private repo there are no environments: stop
     here (Q2).
  6. **(you)** Your Supabase project; deploy path (GitHub integration or CI job); Environment `production` (main only)
     with `SUPABASE_DRIFT_DB_URL`; run `supabase/production/drift-role.sql` once in your SQL editor; production auth
     settings with `node scripts/prod-auth.mjs` (check, then apply).
  7. **(you)** Branch protection on `main`: PR required, 0 approvals, required checks `verify`, `db-check`, `secrets`
     (GitHub Actions) and `merge-gate` pinned to **your App by name** (never "Any source"), "Do not allow bypassing"
     on, force pushes and deletion blocked. Note: the App appears in the source list only after it posted a check, so
     open one throwaway PR first. And in Settings > Actions > General: Workflow permissions "Read repository
     contents", "Allow GitHub Actions to create and approve pull requests" off; "Allow forking" off for a private repo.
  8. **(you)** Labels: `framework-change-approved`, `destructive-approved`, `drift`.
  9. **(you)** Give your Claude account or Claude Code (GitHub App) access to this repo; your own Claude account or API
     key is configured in Claude, never in a repo file.
     Note: if Claude (or any tool) acts with your GitHub identity, it can add `framework-change-approved` as you, and
     the gate counts it. Only you add that label; don't let an agent do it.
  10. `bash scripts/bootstrap-check.sh` ends `PASS`; then the first task.
  Plus the key-compromise runbook (4ca P8, generic) and the merge rule (4ca P9, generic).
- [ ] **AC-D2:** The README holds no deny-list value, no secret value, and no step that asks to paste a secret into a
  file, chat, issue or brief.

### E. gate.yml in private repos (slice 4ic; security design note first)

- [ ] **AC-E1:** Given a private repo with the gate set up, When a PR is opened, Then `gate-run` fetches the PR head and
  judges it (PASS or FAIL by `gate-check.sh`), instead of failing at the fetch.
- [ ] **AC-E2 (F8):** The fetch uses the `gate-run` job's own `GITHUB_TOKEN` (job permissions unchanged:
  `contents: read`, `pull-requests: read`); no new secret, variable or environment. Only the step "Fetch PR head"
  receives it, through `env:` under a name git and gh don't read by themselves; git gets it from a credential helper
  given with `-c` on that one `git fetch` command, scoped to `$GITHUB_SERVER_URL`, preceded by `-c credential.helper=`;
  the token never appears in a command-line argument, a file, `.git/config`, base64 form or output. The fetch passes
  `--no-tags --no-recurse-submodules`; the step sets `GIT_TERMINAL_PROMPT=0` and no `GIT_TRACE*`/`GIT_CURL_VERBOSE`/
  `set -x`. `persist-credentials: false` stays; no PR code is checked out or run (the existing 4b/4c/4ca/4cb static
  tests still pass, updated only where the fetch step changes).
- [ ] **AC-E3 (F8):** The fetch step has one code path for public and private repos: `gate.yml` contains no
  `repository.private` or `visibility` expression (static test), and a public-repo fixture/static test shows the same
  command.
- [ ] **AC-E4:** The `::error::` texts name the README Phase 0 checklist step instead of "step P3".
- [ ] **AC-E5 (F8):** A step after the fetch, with no token, fails the job if the repo's git config holds any
  `credential.*` or `http.*extraheader` entry, or `remote.origin.url` contains `@`. Static tests: no step other than
  the fetch step has `github.token` or `secrets.*` in its `env:` in `gate-run` except the existing "Read label time and
  push times" step; the `Gate` step has none; `PR` is matched against `^[1-9][0-9]*$` before use. Fixture: a
  private-style remote requiring auth (local `git http-backend` or a stub) fetches with the helper and leaves no
  credential in `.git/config`.
- [ ] **AC-E6 (F8; live, AC-G3 (b)):** In a private throwaway repo, a PR's `gate-run` log shows the fetch succeeding
  and contains no token, and `gate-check.sh` judges the PR.
- [ ] **AC-E7 (F9):** For an organization-owned repo, `bootstrap-check.sh` prints a FAIL line "merge-gate label
  approval needs a personal-account repo (owner is an organization)" until decision D2 is made, and the README's Phase
  0 step 1 says the same.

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
- [ ] **AC-F5 (F15):** The plugin (`.claude-plugin/**`) ships skills only: `plugin.json` / `marketplace.json` declare
  no hooks, MCP servers or commands that run shell code (static test on the keys). Self-check scripts make no network
  call and write no file outside a temp dir (stub test as AC-C4). `.claude-plugin/**` is added to gate-check's
  protected paths in the 4ie PR (with its test) or the files live under an already protected path.

### G. Publish and dry run (slice 4id; git-release with the person; needs the repo public and the rulesets of Q5 first)

- [ ] **AC-G1:** Given the rulesets of AC-G5, When the first export is published, Then the template repo's `main`
  holds the exported tree of a named AutomationTest commit (version file), with a history that contains no
  AutomationTest commit (`git log` of the template shows only template commits); deny list and shape scan 0 hits over
  every commit's tree and message in the template repo; commit messages carry no `Claude-Session` or other session
  link; the author/committer identity is the publisher's GitHub identity (D3) (F7).
- [ ] **AC-G2:** Given the template repo, Then its CI (`verify`, `db-check`, `secrets`) is green on the publish PR.
- [ ] **AC-G3:** (a) Given a **public** throwaway repo made from the template by the person, When the README checklist
  is followed, Then `bootstrap-check.sh` ends `PASS` and a throwaway PR gets the App `merge-gate` check. (b) Given a
  **private** throwaway repo made from the template (a free plan is enough), When a PR is opened, Then the `gate-run`
  job's log shows the PR-head fetch succeeding, contains no token, and shows `gate-check.sh` judging the PR (PASS or
  FAIL); `gate-open`/`gate-report` and bootstrap-check are not part of (b). Results recorded in
  `tasks/4id/live-checks.md`.
- [ ] **AC-G4 (provenance; F5):** Given a release PR in the template repo, Then its head commit's tree id
  (`git rev-parse HEAD^{tree}`) equals the tree id printed by the export of the AutomationTest commit S named in the
  version file, where S passes `git merge-base --is-ancestor S origin/main` in a fresh clone of AutomationTest and the
  export ran from that clone with main's export script. Nothing used for publishing is downloaded from a CI run.
  git-release records S, the tree id and the ancestor check output in the PR body; the person re-runs the documented
  one-line check before merging.
- [ ] **AC-G5 (template repo rulesets; F13):** Given the template repo, Then `gh api repos/<template>/rules/branches/main`
  (read by git-release) shows the update restriction and required checks, and the Claude GitHub App is not a bypass
  actor; the tag ruleset is read back the same way. Recorded in `tasks/4id/live-checks.md` before the first publish
  PR is opened. Before the first publish PR, the repo is shown to be as the person left it: public, no branch other
  than the default `main` holding only the person's placeholder commit (or none), no tags, no environments, no
  Actions secrets or variables, no deploy keys, no webhooks (`gh api` reads of `repos/<template>`, `/branches`,
  `/tags`, `/environments`, `/actions/secrets`, `/actions/variables`, `/keys`, `/hooks`; the person reads those git-release can't). Anything else found stops 4id and
  goes to security (G3).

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
- [ ] **Gate integrity (S14 family, 4ca/4cb):** private-repo fetch credential (AC-E1-E7); the export and its lists are
  protected paths (AC-B3); the AutomationTest CI job holds no secret (AC-B10); each new owner pins their own App (AC-D1).
- [ ] **Supply chain to customers:** what the template ships is decided only by reviewed, labelled AutomationTest
  changes; the template repo isn't edited by hand.
- Rows 1, 2, 4-8, 10-12: N/A (no app feature; confirmed in `specs/4i/threat-model.md` section 2). Applicable: 3, 9,
  13, 14, gate integrity, supply chain (findings F1-F16).
- Row 3 also rests on Q4's default (a): option (b) needs a switch that disables the L27 bundle-scan FAIL, which
  security would block (F17).
- Supply chain additionally: export from git objects only (F1, F2), shape scan and hashes (F3), lockfile registry
  check (F4), provenance (F5, AC-G4), template history check (F7), template rulesets (F13, AC-G5), plugin ships skills
  only (F15). Customer setup: bootstrap-check covers the whole Phase 0 (F11, AC-A8), org-owned repos FAIL (F9).
- **Residuals (accepted unless the person decides otherwise; `specs/4i/threat-model.md` section 7):** R1 identifying
  text in an unexpected form (paraphrase, image, split value) escapes the scans; R2 a label added with the owner's own
  credentials counts; R3 a git packfile parser bug exploited during the fetch; R4 the template's protection rests on
  the person's account (2FA assumed); R5 customers who skip bootstrap-check run without a working gate; R6 comment
  citations point into the public pilot's history; R7 look-alike forks of the public template; R8 private customer
  copies proven only in parts (AC-G3). **R8 in full:** a private customer copy with a paid plan is never proven end to
  end by us: the fetch is proven in a private repo (AC-G3 b), the App check in a public one (AC-G3 a).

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
# template-only sources (README, CHANGELOG, tasks skeleton, placeholder page): preferably under templates/ (protected);
# a new root such as packaging/** only if the same PR adds it to PROTECTED_SPEC (AC-B3, F15)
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
- A license, pricing or a sale (Q3, D4, D5). Switching the template repo to public is the person's step in 4id (Q1).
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

- **Q1 (public or private): Decided, public** (the person, 2026-12-04 12:29 UTC, decision card "How should
  agent-team-framework get branch protection on main?", answer "Make it public";
  `tasks/decisions/2026-12-04-4i-template-public.md`). The repo stays private until the 4id step, where the person
  switches it to public together with the rulesets. Earlier default (superseded): private until a sale decision.
  Customers' own repos can
  be either; the README says what private needs (Q2) and 4ic makes the gate work in private repos.
- **Q2 (GitHub plan, for customers' copies):** branch protection rules and environment deployment-branch rules on **private** repos need a
  paid GitHub plan (Pro for a personal account, Team for an organization; devops-cicd confirms against GitHub's docs at
  build time and cites them with the date read). **Default:** the README states the requirement; `bootstrap-check.sh`
  already FAILs when protection can't be read or is missing, so an unpaid private repo can't pass Phase 0 silently.
- **Q3 (license):** **Default: no license file** (all rights reserved: a public repo without a license may be viewed
  and forked on GitHub but grants no other right). The person picks one before any sale; since the repo goes public
  at 4id, the orchestrator asks again then.
- **Q4 (app in the template; security F17 keeps the default):** (a) a minimal placeholder Next.js page (one layout and one page, no auth, no DB calls),
  so `verify.sh`'s build and client-bundle scan run unchanged; or (b) no app at all and a `verify.sh` "framework only"
  mode. **Default: (a).** (b) adds a switch that turns off the L27 bundle-scan FAIL, which a PR could misuse.
- **Q5 (how the template repo's `main` is updated):** **Default:** each export is pushed to a branch
  `release/template-<version>` in the template repo and opened as a PR; required checks there are `verify`, `db-check`,
  `secrets` only (the merge gate already ran on the source change in AutomationTest); the person merges. For
  `verify.sh`'s scope check, the template carries one maintenance brief (`tasks/template/TASK_BRIEF.md`, allowed paths
  = the framework paths) that `bootstrap-new-project.sh` removes in a new project. The template repo's `main` is
  protected by a ruleset (or branch protection) the person sets before the first publish: restrict updates to the
  repository admin role only (the Claude GitHub App is never admin and never on a bypass list), require a pull
  request, required checks `verify`, `db-check`, `secrets` (GitHub Actions), block force pushes and deletion; a tag
  ruleset restricts creating and updating release tags to the same bypass list. The person merges a release PR only
  after the provenance check of AC-G4. Disabling the `gate` and `drift` workflows there (it stops outsider PRs and the nightly
  run from auto-creating unprotected `merge-gate` / `production` environments) is done right after the first publish
  PR merges, in the same sitting, because the template repo is empty until then (changed 2026-12-07, 4id); the person
  then re-checks Settings > Environments (delete any) and git-release records it in `tasks/4id/live-checks.md`. It is
  hygiene, not the control for `main`. If the account's plan can't protect a private repo's `main`, agents get no write access to the template
  repo and the person pushes the release branch (F13). With D6 decided (public), that fallback isn't expected.
  Alternative: install a second merge-gate App on the
  template repo and gate exports there too.
- **Q6 (task-history citations in comments):** **Default:** comments in scripts, workflows and tests keep their task
  citations (some are pinned by tests); the README says they refer to the framework's development history, which isn't
  included. User-facing text has none (AC-A2). Alternative: rewrite every comment (large diff, re-pins many tests).
- **Q7 (bootstrap: in place or copy):** **Default: in place**, in a repo made with GitHub's "Use this template" (GitHub
  does the copy). A `--target` mode is not added in 4ib: it would write outside the repo (F10).
- **Q8 (slicing):** **Default:** five PRs 4ia-4ie in the order above, each with its own sub-brief from this one.
  Alternative: one large PR (hard to review, against product-spec rule 2).
- **Q9 (template version numbering):** **Default:** SemVer starting `0.1.0`, a tag per publish in the template repo,
  and a template CHANGELOG that lists framework changes only (no pilot task ids).
- **Q10 (AutomationTest CI job required):** **Default:** the AC-B10 job runs on every AutomationTest PR; the person
  adds it to `main`'s required checks after its first green run (a settings change, the person's).

Decisions from security's design note (`specs/4i/threat-model.md` section 6), each with a default:

- **D1 (what a private template hides):** AutomationTest is public, so the framework's source and history are public
  whatever the template's visibility; a private template hides only the packaging and who the customers are.
  **Moot:** the template repo becomes public (Q1, D6, 2026-12-04). (Making AutomationTest
  private would need the 4ic fetch fix first, or its gate goes red.)
- **D2 (org-owned customer repos):** today an org-owned repo can never approve a protected change. **Default: (a)
  0.1.0 is for personal-account repos only** (AC-E7, README step 1). Alternative (b): a later task adds a trusted
  approver list read by `gate-run` from a repository variable only admins can set (needs its own threat model).
- **D3 (identity in the template's history):** the template's commits carry the publisher's identity (login / noreply
  address) and the source sha, which maps to the public pilot. **Default: accept**, with no Claude session links in
  commit messages there (AC-G1). Alternative: publish with a neutral identity.
- **D4 (distribution channel):** with the template public (D6), anyone can copy it; security's concern about
  collaborators seeing PRs, Actions logs and branches applies only if a private channel is used later. **Default:
  decided later, before any sale.**
- **D5 (telling customers about security fixes):** how existing copies learn of a framework security fix (release
  notes with a "security" marker, an e-mail list, a GitHub advisory). **Default: decided later, before any sale**;
  until then a gate fix reaches only new copies.
- **D6 (plan for the template repo):** branch protection/rulesets and environments on private repos need a paid
  GitHub plan (Q2), the template repo included. **Decided (the person, 2026-12-04 12:29 UTC): make the template repo
  public**, so its `main` gets branch protection and rulesets without a paid plan (the other options were GitHub Pro
  or decide later). No publish (4id) until the repo is public and the rulesets of Q5 exist.

## Handoff notes for others

- **security (design note done: `specs/4i/threat-model.md`, findings F1-F18 folded into this brief; at the 4ic gate,
  re-read the diff against section 4 T8). Original request:** `specs/4ib/threat-model.md` and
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
- **Orchestrator:** create the sub-briefs 4ia-4ie (or ask product-spec) when each slice starts; before 4id, ask the person
  for the private-repo settings, the switch to public and the rulesets of "The person's steps" 1 (the Claude GitHub App
  already has access to `agent-team-framework`, since 2026-12-04 12:11Z), and for the two throwaway repos of AC-G3.

### The person's steps (plain words)

1. The Claude GitHub App already has access to `masterege96/agent-team-framework` (since 2026-12-04 12:11Z); nothing
   to grant. At the 4id step, before any agent pushes there (order changed 2026-12-07: the repo is empty, so there are
   no workflows to disable yet): first, while it is still private: create `main` with one placeholder commit
   (`README.md` = `placeholder`; see "How the template is produced" 1); Settings > Actions > General: Workflow
   permissions "Read repository contents", "Allow GitHub Actions to create and approve pull requests" off; Settings >
   Environments: none exist (delete any). Then switch the repo to **public**, then set fork pull request workflows
   "Require approval for all external contributors" (shown for public repos only)
   (Q1/D6, decided 2026-12-04), then set the `main` ruleset and the tag ruleset of Q5 (updates restricted to the admin role; the
   Claude GitHub App has write only, never admin, never a bypass actor). Until the rulesets exist, agents push nothing
   there. Tell the orchestrator "public, rulesets set"; git-release then reads them back (AC-G5).
2. In 4id: run the provenance check (AC-G4), then merge the publish PR in `agent-team-framework`; in the same sitting,
   Actions > disable the `gate` and `drift` workflows, then Settings > Environments: delete any that appeared.
3. Before any sale: decide Q3 (license), D4 (distribution channel) and D5 (security-fix notices).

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

### product-spec, 2026-12-04 (security fold-in, Q1/D6 decided)

- **Changed:** this brief only, plus `tasks/decisions/2026-12-04-4i-template-public.md` (new, as the coordinator asked).
- **Folded from `specs/4i/threat-model.md`:** F1 Export definition, "How produced" 2, AC-B2 negative control; F2 AC-B1;
  F3 Shape scan / hashed entries definitions, AC-B5 (a)-(e); F4 AC-B5 (f); F5 AC-B7 tree id, new AC-G4, "How produced"
  7; F6 AC-B10 trigger/permissions/names (`gate` added); F7 AC-G1 history check; F8 AC-E2, AC-E3 replaced, new AC-E5,
  AC-E6; F9 new AC-E7, README step 1; F10 AC-C1, C2, C3, C4, C7, Q7; F11 new AC-A8; F12 README steps 1, 4, 5, 7 and the
  label note; F13 Q5 rulesets, person's step 1, new AC-G5; F14 "How produced" 1; F15 new AC-F5, AC-B3, allowed paths;
  F16 G table `auth.json` row; F17 Q4 and Security rows; F18 Security rows, plus residuals R1-R6. D1-D6 added after Q10.
- **Decided:** Q1 and D6: the template repo becomes public (the person, 2026-12-04 12:29 UTC); D1 moot. The person
  switches it at 4id with the rulesets; agents push nothing there until the rulesets exist.
- **Verified:** read `specs/4i/threat-model.md` sections 5-9. No test reads this brief's content beyond
  `task-scripts.test.ts` (State row format unchanged).

### product-spec, 2026-12-04 (security re-read, section 10)

- **Changed:** this brief only. G1 AC-G3 split into (a) public and (b) private throwaway repos, AC-E6 points to (b),
  R8; G2 private-repo settings first in the person's step 1, Q5 wording, step 2's housekeeping sentence dropped; G3
  AC-G5 empty-repo check; G4 AC-B8 "Where to copy from" line (R7); G5 R7 and R8 in the residuals, Gate integrity
  "(AC-E1-E7)". Orchestrator handoff line about the Claude GitHub App access updated (access exists since 12:11Z).

### devops-cicd, 2026-12-04 (slice 4ia: build, and contract for qa-test)

- **Changed (branch `ci/4ia-genericise`, from `docs/4i-template-packaging` at 2e494c1):**
  `scripts/bootstrap-check.sh` (AC-A3, AC-A8), `scripts/verify.sh` (3 hint lines, AC-A2), `scripts/prod-auth.mjs`
  (one `--help` line, AC-A2; outside the umbrella's 4ia list, added to the sub-brief's allowed paths: orchestrator to
  confirm), `ORCHESTRATOR.md` 3a/3b/7/8, `roles/{db-architect,devops-cicd,git-release,qa-test,security}.md`,
  `templates/PROJECT_CONTEXT.md` (AC-A6), `.github/pull_request_template.md`; tests: see "Test split" below;
  `tasks/4ia/TASK_BRIEF.md` (new sub-brief, drafted so CI's scope check finds a brief for the branch: product-spec /
  the orchestrator confirm it). The `ORCHESTRATOR.md` and `roles/*.md` text is a draft for the orchestrator and the
  person (protected files; the PR needs the label).
- **Contract for qa-test (4ia):**
  - Fix lines name `README, Phase 0 checklist step <n>` with the step numbers of AC-D1: 5 = the `merge-gate`
    environment, `GATE_APP_ID`, where secrets live; 7 = branch protection and Actions settings. The pin's fix:
    `Settings > Branches > main > Require status checks: merge-gate, source your merge-gate App by name, never 'Any
    source' (README, Phase 0 checklist step 7)`; the 15368 case appends `. No workflow job posts a merge-gate check, so
    with this source no PR can merge`. No App name, app id of the pilot, `tasks/...` path or `step P<n>` is printed.
  - New section `[settings]` right after `[merge-gate]`, read-only `gh api --method GET` calls only:
    `repos/{owner}/{repo}/branches/main/protection`, `.../actions/permissions/workflow`,
    `--paginate .../actions/secrets?per_page=100`, `--paginate .../actions/organization-secrets?per_page=100`, and,
    only after a 404 on the last one, `repos/{owner}/{repo}` (owner type). Lines (PASS names):
    `main: admins can't bypass the protection`; `main: force pushes and deletion blocked` (FAIL suffix
    `(now allowed: force pushes[, deletion])`); `main requires verify, db-check, secrets from GitHub Actions` (FAIL
    suffix `(missing or another source: <list>)`, each needs `app_id` 15368); `Actions: default workflow token is
    read-only` (`default_workflow_permissions` = `read`); `Actions can't approve pull requests`
    (`can_approve_pull_request_reviews` = false); `no repository-level GATE_APP_* secrets` (FAIL suffix `(found:
    <names>)`); `no organization secrets named GATE_APP_* or SUPABASE_*` (PASS suffix `(personal account: none)` on
    a 404 when the owner type is `User`). Any unreadable answer: FAIL with `(could not read: HTTP <code>)` or `(could
    not read: gh api failed)`. Offline: one line `SKIP  repository settings (offline mode: CI must run the full
    check)`; gh missing or not signed in: `SKIP  repository settings (can't read them)` (the [github] FAILs keep the
    run red). Secret names are printed, never values. Repository-level `SUPABASE_*` stays the [github] S19 line with
    its accepted-risk handling, unchanged.
  - AC-A8 (d): in `[merge-gate]`, an unreadable pin (non-404) is `FAIL  required check merge-gate comes from a GitHub
    App (could not read: ...)`; `GATE_APP_ID` 404 is `... (app id <id>) (GATE_APP_ID missing)` and unreadable is
    `... (app id <id>) (GATE_APP_ID (could not read: ...))`, fix `Settings > Environments > merge-gate > Environment
    variables: GATE_APP_ID = your merge-gate App's id (README, Phase 0 checklist step 5)`; an unreadable environment
    or branch-policy listing FAILs (`... deploys only from main (could not read: ...)` / `(deployment branches (could
    not read: ...))`). The old `(App id not compared)` PASS and the two SKIPs are gone. Exit codes unchanged (0/1).
  - Fixture: `tests/integration/bootstrap-fixture.ts` (stub `gh`, new keys `wfPerms`, `orgSecrets`, `repo`; `GOOD` is
    the README's settings). Tests: `tests/integration/bootstrap-check.test.ts`.
- **Test split (AC-A4, AC-A5), no assertion dropped; pilot-only files are `tests/integration/pilot-history-*.test.ts`
  (P class for 4ib):** `verify-fixes.test.ts` -> bootstrap tests to `bootstrap-check.test.ts` (+ fixture module), the
  491996d/2ba244c comparisons to `pilot-history-bootstrap.test.ts` (they map the old fix texts to 4ia's with an
  explicit list and drop `[settings]`; summary compared with the section's counts added); the S19 decision text is an
  inline fixture, the real file checked in the pilot file. `gate-spoof.test.ts` -> fixture to
  `gate-spoof-fixture.ts`, 4ca AC14 / 4cb AC4 blocks to `pilot-history-gate.test.ts`; two 4c AC14 tests now use this
  gate.yml with its judge job renamed `merge-gate` (the 4c file itself is tested in the pilot file).
  `gate-app.test.ts` -> TM2, TM3, AC1 diff, AC13/AC19 and the two "at 2ba244c" lines to `pilot-history-gate.test.ts`.
  `task-scripts.test.ts` -> AC5, AC9, AC10 to `pilot-history-tasks.test.ts`. `prod-auth.test.ts` -> the branch checks
  (AC1 second half, AC27, AC28) to `pilot-history-prod-auth.test.ts`, now on task 4f's own change (5e60e33..2fe2656),
  which fixes AC-A7; a static AC-A7 test guards the file. `db-lock.test.ts` runs `auth-config.test.ts` instead of the
  pilot's `cookie-options.test.ts`. Test definitions (`vitest list`): before 128+119+86+23+90 = 446, after
  138+208+23+96 = 465.
- **Verified (local, one job at a time through `db-lock.sh run`):** bootstrap-check 122/122, pilot-history-bootstrap
  15/15, verify-fixes 123/123, gate-app 281/281, gate-spoof 299/299, pilot-history-gate 29/29, task-scripts 35/35,
  pilot-history-tasks 4/4, prod-auth 245/245, pilot-history-prod-auth 4/4, drift-workflow 127/127, db-lock (the one
  changed test) 1/1. `tsc --noEmit` and eslint on the touched tests clean. Read-only `gh api` of the pilot's
  `branches/main/protection`: `enforce_admins` on, force pushes and deletion off, verify/db-check/secrets from 15368,
  so AC-A8 (a) passes on the pilot. The agent's proxy refuses the Actions and environment endpoints, so (b), (c) and
  the org-secrets answer could not be read: the person confirms (below). CI's verify line: pending the draft PR.
- **The person must check before merge (bootstrap-check on the PC must stay PASS):** Settings > Actions > General >
  Workflow permissions "Read repository contents" and "Allow GitHub Actions to create and approve pull requests" off
  (else 1-2 new FAILs); no repository secret named `GATE_APP_*` (the App key must be only in the `merge-gate`
  environment); `gh` signed in with a token that can read `actions/permissions/workflow` and
  `actions/organization-secrets` (a 403 is now a FAIL). The S19 decision says it closes "at the latest before task 4i
  starts": that is still open (bootstrap-check keeps the RISK lines while it is).
- **Left to do / not in 4ia:** `rules/AGENT_RULES.md` rule 26 cites `tasks/lessons.md` (P path, AC-A2; `rules/` is
  the person's); `ORCHESTRATOR.md` section 7 and `roles/db-builder.md` name `tasks/incidents/` (the 4ib skeleton should
  hold it); gate.yml's "step P3" texts (AC-E4, 4ic); `supabase/production/auth.json` (F16) and `package.json` /
  `config.toml` values (4ib substitutions); bootstrap-check's S19 block still names the pilot decision path (prints
  only when that file exists, fails closed without it, as the G table allows). Q2 not confirmed: docs.github.com is
  not reachable from the agent machine (4ib, README).

### devops-cicd, 2026-12-04 (slice 4ia: qa-test's two bugs fixed)

- **Fixed in `scripts/bootstrap-check.sh`:** (1) T12 fail-open: "personal account" now reads only the repository's
  own top-level `owner.type` (the `repos/{owner}/{repo}` answer parsed as JSON by node; a `parent`, `source` or
  `template_repository` owner never counts; no node or bad JSON is "can't read", FAIL). (2) Every unreadable-case
  FAIL names its README step: production environment, branch policy, `SUPABASE_*` repo-secret lines step 6
  (`ENV_FIX`, `POL_FIX`, new `SEC_FIX` constant, the S19 secrets listing), `GATE_APP_*` and organization secret
  listings step 5. Test constants `POL_FIX`, `SEC_FIX` and the AC26 environment fix updated; the pilot-history
  mapping `TEXT_4IA` lists the new texts.
- **Verified:** bootstrap-check.test.ts 155/155, pilot-history-bootstrap.test.ts 15/15 (through `db-lock.sh run`).

### devops-cicd, 2026-12-04 (slice 4ia: code review round 1, `specs/4ia/review.md` at 3def58f)

- **Finding 2 (AC-A5):** `verify-fixes.test.ts` AC34 adds `pilot-history-bootstrap.test.ts` to its list only where it
  exists; checked with the file moved away (AC34 2/2) and present (123/123).
- **Finding 3 (AC-A3):** the merge-gate environment-missing fix now reads `Settings > Environments > New environment
  merge-gate (it holds your merge-gate App's id and key); ... (README, Phase 0 checklist step 5) (now: missing)`; the
  A3 test asserts "your merge-gate App" for every case, and `TEXT_4IA` carries the new text.
- **Finding 4 and nit 6 (AC-A6):** `templates/PROJECT_CONTEXT.md` Conventions rows and the baseline N/A table are
  placeholders (`FOLDER_LAYOUT`, `NAMING`, `API_STYLE`, `VALIDATION_LIBRARY`, `ERROR_FORMAT`, `EXAMPLE_FILES`,
  `BASELINE_NA_ROWS`), in the list; the list names placeholders without braces, so a filled-in file holds no `{{`
  (23 placeholders used = 23 listed).
- **Nit 7:** ORCHESTRATOR 3b no longer names task 4h. The "if the project has one" archive clauses stay (task-scripts
  AC13 needs the "frozen archive" wording); 4ib's README note may drop them.
- **Nit 8:** the `[github]` branch-protection fix lines name README step 7 (the gh-missing lines name no step: no
  checklist step installs gh).
- **Finding 5:** left to the person (the orchestrator collects the full-mode run on the PC).
- **Verified (through `db-lock.sh run`, one at a time):** bootstrap-check 155/155, pilot-history-bootstrap 15/15,
  verify-fixes 123/123.

### orchestrator, 2026-12-04 (slice 4ia: finding 5, the pilot's real settings in full mode)

- **Run 1, head f184a59:** `bash scripts/bootstrap-check.sh` on the person's PC (Git Bash, gh signed in, temporary
  detached worktree of `origin/ci/4ia-genericise`): FAIL 41/42. The only FAIL was `no organization secrets named
  GATE_APP_* or SUPABASE_* (could not read: HTTP 422)`: GitHub answers the organization-secrets read with 422, not 404,
  for a personal-account owner. A script bug, not a setting.
- **Fix:** b7353e9 (devops-cicd): 422 goes through the same owner.type == User check as 404, fail closed otherwise;
  5 new tests (bootstrap-check 160/160). Review round 3 APPROVE (5c34579), security re-gate PASS (cf6c115).
- **Run 2, head b7353e9:** same command on the person's PC: `bootstrap-check: PASS 42/42 (0 skipped)`, exit 0;
  `[settings]` 7/7 PASS, including `no organization secrets ... (personal account: none)`. Finding 5 is closed.

### devops-cicd, 2026-12-04 (slice 4ib-1: export, and contract for qa-test)

- **Split:** 4ib is over ~400 lines, so 4ib-1 = AC-B1 to B7 (this branch `feat/4ib-template-export`, sub-brief
  `tasks/4ib/TASK_BRIEF.md`); 4ib-2 = section C, section D + AC-B8, F16; 4ib-3 = AC-B9 to B11. Details in the sub-brief.
- **Contract for qa-test (4ib-1):**
  - Command: `node scripts/export-template.mjs <commit> <out-dir>`, run anywhere inside the repo. `<commit>` is
    resolved with `git rev-parse --verify <commit>^{commit}`; one starting with `-` is refused. `<out-dir>` must not
    exist or be an empty directory (not a symlink). The export writes only into `<out-dir>` (plus one temp dir for
    the gitleaks run, removed afterwards). Helper: `node scripts/export-template.mjs --hash` reads one value on stdin
    and prints `hash <sha256 of the folded value>` (for the hashed deny entries; the value is not echoed). Fold: NFKD,
    upper then lower case (full case folding, `ß` is `ss`), combining marks dropped, NFC; the tree's text is folded
    the same way, so `İlker`, `ilker` and NFD forms match and accents are ignored. A value that is wholly one e-mail,
    one host name or one word is hashed as it is; anything else is split on non-letters and non-digits into 1-3 words
    joined by one space (`Jean-Luc` is `jean luc`). A URL or path, a broken e-mail, more than 3 words or no letters
    exits 2 with a hint (for a URL: hash its host name).
  - Exit codes: 0 PASS; 1 a classification or check failed; 2 usage (wrong arguments, not a git repo, not a commit,
    `<out-dir>` not empty or not a directory); 3 gitleaks not on `PATH` or it failed to run (any exit but 0 or its leak code 99). On 1 and 3 `<out-dir>`
    does not exist afterwards; on 2 it is left as it was.
  - Output lines: problems are `export: FAIL <kind>: <path>[ <detail>]`, all of them, then `export: FAIL (<n>
    problems); nothing written` (classification stage) or `export: FAIL (<n> problems); <out-dir> removed` (checks
    stage). Kinds: `unlisted`, `classified twice`, `listed but missing`, `mode <mode>` (any mode but 100644/100755),
    `unsafe path` (absolute, `..`, `.`, empty segment, `.git` segment, backslash or control character; tree entries
    and manifest entries), `duplicate output`, `output not allowed` (`specs/**`, `tasks/**` not from a T entry,
    `.gitleaksignore`; all in any case), `manifest line <n>` (also a second `version` line), `not exportable`,
    `substitution` (`expected <n>, found <m>`), `cannot write: <path>`, `checks line <n>`, `deny-list`,
    `deny-list in file name`, `shape ref|supabase host|vercel host|e-mail|github owner|session link: <path>:<line>`
    (line `0` is the file name, which is scanned too), `hashed value`, `binary not allowlisted`, `lockfile`
    (`<package key>` or `not JSON`), `gitleaks: <path>:<line> <rule id>`, and `internal error` (any unexpected
    failure in the write or checks stage: exit 1, `<out-dir>` removed, no stack trace or error text). A message names a path, line and kind, never the matched value or file content. Success prints
    `export: <n> files written to <out-dir>`, `export: source commit <sha>`, `export: tree <git tree id>`,
    `export: PASS`.
  - Classification: `scripts/template/manifest.txt`, read from `<commit>` (not the checkout). Lines: `version <x.y.z>`;
    `F <path>` (exported as is); `G <path>` plus one or more `S <path> <count> <from> => <to>` (literal replacement,
    `<from>` must occur exactly `<count>` times); `T <source> <output>` (template-only file or a second output of a
    source); `P <glob>` (never exported; `*` within a segment, `**` across, `**/` zero or more directories so `a/**/b` matches `a/b`). F, G and T name exact paths; globs only in
    P. A tracked file must match exactly one of F, G, P, or be a T source (a T source may also be F, e.g.
    `templates/PROJECT_CONTEXT.md`). The export adds `TEMPLATE_VERSION` (`template-version <x.y.z>`, `source-commit
    <sha>`).
  - Substitution markers: `{{PROJECT_SLUG}}` in `package.json` and `package-lock.json` `name` (1 and 2 times) and
    `supabase/config.toml` `project_id`; the root `PROJECT_CONTEXT.md` is `templates/PROJECT_CONTEXT.md` with its
    `{{NAME}}` placeholders. The bootstrap (4ib-2) fills them.
  - Checks list: `scripts/template/checks.txt`, read from `<commit>`: `deny <value>` (matched case-insensitively
    after removing every character but `a-z0-9`, over contents of every file, binaries included, and file paths),
    `word <token>` (20-letter tokens the shape scan allows), `owner <name>` (allowed `github.com/<owner>`),
    `host <name>` (an allowed `supabase host` or `vercel host`), `hash <sha256>` (compared with every folded word,
    2- and 3-word run, e-mail, host name and parent domain of a host name of the tree, paths included),
    `binary <blob id> <path>`. Gitleaks config: `scripts/template/gitleaks.toml`, a pinned copy of gitleaks 8.30.1's
    default rules without its global allowlist (no `[extend]`, no top-level `[allowlist]`/`[[allowlists]]`; per-rule
    allowlists kept), run as `gitleaks dir` with `--exit-code 99`, `--config` set, `--ignore-gitleaks-allow`, an empty ignore path and a temp working dir, `GITLEAKS_CONFIG*` unset.
    The export script, `scripts/template/**` and the T sources `templates/template-repo/**` are P (never exported)
    and under protected paths (AC-B3).
  - Shapes: `ref` = exactly 20 lowercase letters between non-alphanumerics; `supabase host` = any
    `<label>.supabase.co|com` except `api.supabase.com`; `vercel host` = any `<label>.vercel.app`; `e-mail` outside
    `example.com`, `example.test`, `example.invalid`, `test.local`, `email.com` and `noreply@anthropic.com`;
    `github owner` = `github.com/<owner>`, `github.com:<owner>` or `api.github.com/repos|users|orgs/<owner>` not on
    the `owner` list; `session link` =
    `claude.ai/code/session`. A file is binary when it holds a NUL byte or is not valid UTF-8; shapes run on text.
  - Lockfile: every `packages` entry but the root has `resolved` starting `https://registry.npmjs.org/` and an
    `integrity` (entries `inBundle` skipped; `link` entries fail).
  - Fixtures: a temp git repo with the manifest, checks and gitleaks config committed (as `gate-check.test.ts` builds
    repos), and a stub `gitleaks` on `PATH` where the real one isn't installed (CI's `secrets` job installs 8.30.1 with
    `scripts/ci/install-gitleaks.sh`).
- **Built (4ib-1):** `scripts/export-template.mjs`, `scripts/template/{manifest.txt,checks.txt,gitleaks.toml}`,
  T sources `templates/template-repo/{CHANGELOG.md,tasks/README.md,tasks/decisions/README.md,tasks/incidents/README.md}`
  (root `PROJECT_CONTEXT.md` from `templates/PROJECT_CONTEXT.md`). Leftovers: `prod-auth.mjs` header comments cite
  the README instead of the 4f brief (AC26's pinned words kept); `bootstrap-check.test.ts` `PILOT_TEXT` no longer
  holds the owner values split in two (the deny list ignores punctuation, so `"auto" + "mation"` was a hit). Not
  changed: bootstrap-check's S19 block (in the template the pilot decision file is absent, so the RISK path never runs
  and nothing prints its path; G table: may stay). Shape-scan allowlist entries added after review of every hit at
  this head: `word finalizationregistry` (an npm package name), owners `chalk`, `gitleaks`, `owner` (a test
  placeholder), `privatenumber`, `sponsors`, `vitejs` (npm funding links), hosts `api.supabase.com` and the two
  regional pooler hosts `aws-{0,1}-eu-west-1.pooler.supabase.com` of `drift-workflow.test.ts` (no project in them).
- **Verified:** export of the branch head: PASS, 76 files; a second run gives `diff -r` empty and the same tree id,
  equal to `git write-tree` of the output; `{{PROJECT_SLUG}}` in the 4 places; `board.sh` and `lessons.sh` exit 0
  in the tree. Manual negative controls (scratch clone, real gitleaks 8.30.1): unlisted file, symlink, `..`,
  absolute and duplicate entries, `specs/` and `.gitleaksignore` outputs, classified twice, listed but missing,
  substitution count, deny value in a comment and `Master Ege96` in a file name, 20-letter ref, `x@gmail.com`,
  supabase/vercel hosts, github owner, session link, fake key, fake key with `gitleaks:allow` and with a muting
  `.gitleaks.toml`, binary, non-npm `resolved`, hashed value, gitleaks missing (exit 3), non-empty out dir and bad
  commit (exit 2): each fails as the contract says; untracked `.env.local`, `supabase/.temp/` and an uncommitted F
  edit are absent from the tree. Tests (through `db-lock.sh run`): bootstrap-check 160/160, prod-auth 245/245.
- **Needs the person / orchestrator:** (1) the `hash` lines: values that must not appear in this public repo either
  (the pilot's Supabase project ref, its production host, the person's real name and e-mail), each made with
  `printf '%s' '<value>' | node scripts/export-template.mjs --hash` on the person's machine and added to
  `scripts/template/checks.txt` by PR; the file has none yet. (2) "The export never writes outside the repo" is read
  as: it writes only into the one named, empty out dir (AC-B7 needs two dirs, AC-B10 `$RUNNER_TEMP`); F10's "no
  `--target`" is the bootstrap's rule (4ib-2).

### devops-cicd, 2026-12-04 (slice 4ib-2: bootstrap, README, F16; contract for qa-test)

- **Branch** `feat/4ib2-bootstrap-readme` from c1cb95a (4ib-1); sub-brief `tasks/4ib2/TASK_BRIEF.md`.
- **Contract for qa-test (4ib-2), `scripts/bootstrap-new-project.sh`:**
  - Run from anywhere inside the repo (it goes to `git rev-parse --show-toplevel`); needs bash 4+ (else exit 2).
  - Flags (`--x value` or `--x=value`) and env vars, flag wins: `--name` / `BOOTSTRAP_NAME`, `--description` /
    `BOOTSTRAP_DESCRIPTION`, `--repo` / `BOOTSTRAP_REPO` (`owner/name`), `--hosting` / `BOOTSTRAP_HOSTING`
    (`supabase-hosted`, `self-hosted`, `postgres`), `--production-url` / `BOOTSTRAP_PRODUCTION_URL`
    (`https://<host>[:port][/<path>]` or `not-decided`), `--deploy-path` / `BOOTSTRAP_DEPLOY_PATH`
    (`github-integration`, `ci-job`), optional `--supabase-name` / `BOOTSTRAP_SUPABASE_NAME` and `--supabase-region` /
    `BOOTSTRAP_SUPABASE_REGION` (`^[a-z]{2}-[a-z]+-[0-9]$`); `--interactive`, `--non-interactive`, `--help`.
  - Mode: interactive when stdin is a terminal or `--interactive` is given (prompts read stdin, one line each; an
    answer given as a flag or env var is not asked again); `--non-interactive` wins. Interactive: a refused answer
    prints the refusal and asks again; Enter takes a shown default (repo from the remote; optional answers skipped).
    Non-interactive: a missing required answer (repo counts as given when the remote yields one) exits 2 with
    `missing: <what>` and the usage text; a refused answer exits 1. A flag or set env var with an empty value is
    refused as `empty` (exit 1), not treated as missing; for the two optional answers (Supabase name and region) an
    empty value is skipped, as Enter is in interactive mode. Interactive at a terminal reads whole lines (`read -r`), so the
    terminal's line editing (Backspace, Ctrl-U) works; with piped stdin it reads one byte at a time with NUL as the
    delimiter, so a NUL byte is seen and refused; at the end of piped input a refused answer exits 1.
  - Prompts start with the line `This script never asks for a key, token, password, connection string, project ref,
    App id or private key. Don't type one.` Prompt texts: `Project name: `, `What it does (2 sentences): `, `GitHub
    repo owner/name [<default>]: `, `Hosting (1 Supabase-hosted, 2 self-hosted Supabase, 3 plain Postgres): `,
    `Production URL (https://...) or 'not decided': `, `Deploy path (1 Supabase GitHub integration, 2 CI job): `,
    `Supabase project display name (optional, Enter to skip): `, `Supabase region, e.g. eu-central-1 (optional, Enter
    to skip): `. Choice answers also take the flag words.
  - Refusals: `refused: <what>: <kind>. Nothing was written.` (the value is never printed). Secret kinds, checked
    first, in order: `a private key`, `a GitHub token`, `a Supabase key or token`, `an API key`, `a JWT`, `a URL with a
    user name or password`, `a database connection string`, `a word of 20 lowercase letters, the shape of a Supabase project ref (reword it)` (a word of exactly 20 lowercase
    letters),
    `a long key-shaped string` (32+ characters from `[A-Za-z0-9+/=_-]`). Then input kinds: `empty`, `a control
    character (newline, CR, tab, NUL ...)` (C0, DEL and C1 U+0080-U+009F, in any locale), `a line or paragraph separator or a bidi control character`, `over 200
    characters`, `placeholder syntax ({{ or }})`, `not one of the choices`, `not GitHub's owner/name format`, `not
    https://<host>[/<path>] without user name, query or fragment`, `not a region like eu-central-1`, `gives no usable
    slug (must start with a letter)`. `<what>` is the answer's name (`project name`, `description`, `repo`,
    `hosting`, `production URL`, `deploy path`, `Supabase project name`, `Supabase region`).
  - Remote: `git remote get-url origin`, GitHub https, `ssh://` or `git@github.com:` forms; userinfo is stripped. A
    remote with userinfo prints `warning: your git remote URL holds a credential: remove it` (no value): any userinfo
    in an http(s) URL, and in any other form anything but the plain user name `git` (`ssh://git@github.com/...` and
    `git@github.com:...` don't warn; `ssh://user:pw@...` and `user@github.com:...` do).
  - Slug: the name lowercased, every run of other characters turned into `-`, trimmed of `-`, cut to 40, trailing `-`
    trimmed; it must match `^[a-z][a-z0-9-]{0,38}[a-z0-9]$`.
  - Writes: `PROJECT_CONTEXT.md` (all 23 placeholders, one left-to-right pass; versions read from `.nvmrc`,
    `package.json`, `supabase/config.toml`; the hand-filled ones get `not decided yet (fill in by hand before the first
    task)`; an unknown `{{...}}` there stops it), and the exact marker `{{PROJECT_SLUG}}` in `package.json`,
    `package-lock.json` (both), `supabase/config.toml` (a file without it stops it; other `{{ }}` there, such as
    `config.toml`'s SMS template, stay). Also deletes `tasks/template/TASK_BRIEF.md` if it exists (Q5). Each target
    must be a regular file whose real path is inside the repo, with no symlink in any part of its path; else `refused: <file> is not a regular
    file inside this repo. Nothing was written.`, exit 1. Temp files `.bootstrap.XXXXXX` next to each target, then a
    backup link `.bootstrap-orig.<pid>.<n>` of each original, then renames; any failure before or during the renames
    puts back every file already replaced, removes temps and backups, and exits 1 with `... Nothing was written.`. If
    putting a file back fails too, the message says `can't replace <file>, and could not put back: <file> (original
    kept as <backup>). Restore them by hand (git checkout -- <file>).` and the backup stays. The Q5 removal of
    `tasks/template/TASK_BRIEF.md` uses the same rule as the targets (no symlinked `tasks` or `tasks/template`).
  - `PROJECT_CONTEXT.md` without `{{`: `bootstrap-new-project: already bootstrapped (PROJECT_CONTEXT.md has no
    placeholder left). Nothing changed.`, exit 1. A missing `PROJECT_CONTEXT.md` is a missing target (`refused:
    PROJECT_CONTEXT.md is not a regular file inside this repo. Nothing was written.`).
  - INT, TERM or HUP from the temp files to the last rename: the same put-back as a failed rename, then
    `bootstrap-new-project: interrupted. Nothing was written.`, exit 1. A Q5 removal that fails is reported in the
    `wrote:` line (`could not remove tasks/template/TASK_BRIEF.md: remove it by hand`); the run still exits 0.
    Needs bash 4.3 or newer (exit 2 otherwise).
  - Success: `wrote: <files>`, then the last two lines `Next: README.md, "Phase 0 checklist" (from step 3: review,
    commit, push main)` and `Then run: bash scripts/bootstrap-check.sh`; exit 0. Exit codes: 0 done, 1 refused /
    already bootstrapped / unsafe target / write failed / not a git repo, 2 usage.
  - Commands it runs: `git rev-parse`, `git remote get-url`, `git status --short` (final listing); no `eval`, no
    `source`, no network tool, no `.env*` read or written.
- **Template files (T, read by the export):** `templates/template-repo/README.md` -> `README.md`,
  `templates/template-repo/supabase/production/auth.json` -> `supabase/production/auth.json` (AutomationTest's own
  `auth.json` becomes P). The README's Phase 0 checklist steps are numbered 1-10 as AC-D1 (bootstrap-check's fix
  lines cite steps 5, 6, 7).
- **Built (4ib-2):** `scripts/bootstrap-new-project.sh` (F, exported), `templates/template-repo/README.md` (T ->
  `README.md`), `templates/template-repo/supabase/production/auth.json` (T -> `supabase/production/auth.json`;
  AutomationTest's own `auth.json` is now P); manifest entries for the three.
- **F16 values:** targets, units, CLI paths and descriptions are AutomationTest's (checked: equal except `expected` and
  `source`; `validateAuthFile` accepts the file). `expected` = rate limits 30/30/150/30/30/30 (`sms_sent`,
  `anonymous_users`, `token_refresh`, `otp`, `verify`, `web3`), `password_min_length` 6, no required characters, HIBP
  off, autoconfirm off, reauthentication off, OTP expiry 3600, OTP length 6, anonymous / manual linking / phone off.
  Sources: Supabase docs (read 2026-12-04 through the Supabase docs search: rate limits, going into prod, anonymous
  sign-ins, password security) for 6 keys; the pinned CLI 3.2.0's `config.toml` defaults for the rest, marked "not yet
  read from a new hosted project: the first check run confirms". `not_managed` entries lost their pilot checklist
  references. Paid target named in the README: `password_hibp_enabled` (Pro plan and above, docs read 2026-12-04).
- **Q2:** docs.github.com is still unreachable from the agent machine (proxy 403), so the README states the plan
  requirement from GitHub's docs by title and says it was not re-read; the person or git-release confirms before 4id.
- **Verified (scratch export of the head, real gitleaks 8.30.1):** export PASS with the README, script and template
  `auth.json` (78 files). Bootstrap in that tree with a stub `PATH` recorder (`gh`, `curl`, `wget`, `npm`, `npx`,
  `supabase`, `ssh`, `nc`, and a `git` wrapper): 0 stub calls; git only `rev-parse --show-toplevel`, `remote get-url
  origin`, `status --short`. Filled all 23 placeholders; versions from `.nvmrc` / `package.json` / `config.toml`;
  slug in the 4 places, config.toml's `{{ .Code }}` left; trailing newlines kept; `$(touch x) a/b&c` and `"` written
  verbatim, no file made; second run "already bootstrapped" exit 1. Each secret pattern, CR, a byte-1 control, NUL
  (interactive), U+202E, U+2028, `{{PROJECT_SLUG}}`, 201 characters, empty (flag and env), `123` (no slug), bad
  `owner/name`, URL with query or `http:`, bad region: refused, files unchanged. Remote with userinfo: the warning,
  no value. Symlinked `PROJECT_CONTEXT.md`: refused. Interactive: refused answer asked again; Enter takes the remote
  default. Not exercised: a failure between temp write and rename (needs a non-root fixture; qa-test).
- **No test file changed in 4ib-2**, so no local test run; the qa-test tests for the bootstrap come next.

### devops-cicd, 2026-12-04 (slice 4ib-3: template CI job, placeholder app; contract for qa-test)

- **Branch** `feat/4ib3-template-ci` from d7065f4 (4ib-2); sub-brief `tasks/4ib3/TASK_BRIEF.md`.
- **Contract for qa-test (4ib-3):**
  - Workflow `.github/workflows/template.yml` (pilot-only, P in the manifest): `on: pull_request` (opened,
    synchronize, reopened), workflow `permissions: contents: read`, one job id and name `template-export`, no
    `environment:`, no `secrets.`, no artifact step, checkout of the PR head sha with `persist-credentials: false`.
    Steps: export into `$RUNNER_TEMP/template` (and a second export, `diff -r`); `specs/` absent, `tasks/` holds only
    the 3 skeleton files, `board.sh` and `lessons.sh` exit 0; `git init` (main) and a commit; bootstrap
    `--non-interactive` (name "Template check"), no `{{` left, `git status` exactly the 4 targets; branch
    `chore/tmplchk-verify` with brief `tasks/tmplchk/TASK_BRIEF.md` (allowed path `README.md`); pinned npm, `npm ci`,
    Chromium, `supabase start`, masked `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY`; `verify.sh --brief
    tasks/tmplchk/TASK_BRIEF.md` with `CI=true`. verify.sh covers AC-B9 (`npm run test` = Vitest over the exported
    `tests/integration/**`, `supabase test db`) and AC-B11 (build, bundle scan, `test:e2e`).
  - Template-only files (T): `app/layout.tsx`, `app/page.tsx` (heading "New project", no auth, no DB, no fonts),
    `next.config.ts` (the baseline headers of this repo's file, no `cacheComponents`, no pilot comments),
    `playwright.config.ts` (the lock guard byte-identical to this repo's, no required env vars, same web server),
    `tests/e2e/home.spec.ts` (source `templates/template-repo/tests/e2e/home-spec.ts`, so this repo's Vitest doesn't
    collect it): page 200, an `h1`, `X-Frame-Options DENY`, `nosniff`, referrer policy, HSTS. This repo's
    `next.config.ts` and `playwright.config.ts` become P.
  - Dependency set: unchanged (`@supabase/ssr`, `@supabase/supabase-js`, `next`, `react`, `react-dom`, `zod`; dev
    `@playwright/test`, `@types/*`, `eslint`, `eslint-config-next`, `supabase`, `typescript`, `vitest`). Reason: one
    lockfile for both repos (no second lockfile to keep in step), and a Supabase/Next.js project uses all of them.
  - `prod-auth.test.ts`: `IN_TEMPLATE` = `TEMPLATE_VERSION` exists. `FILE_TEXT` is the committed `auth.json`;
    `AUTH_TEXT` (injected into behaviour ACs) is that file with every `expected` set to its `target` in the template,
    the file itself here. AC2 in the template checks `TEMPLATE_EXPECTED`, targets/units/paths as AC2, sources citing
    `supabase.com/docs/` or `Supabase CLI 3.2.0` and no checklist run; AC6 skips the pilot checklist pins there;
    AC39/AC40 hash `FILE_TEXT` (the spawned script reads the file). New test "F16 (task 4i)" checks the T source here.
    The template `auth.json` sources hold no `https://` (AC1 forbids URLs in the file) and its `not_managed` entries
    keep a `checklist` key ("README: Production auth settings").
  - `gate-app.test.ts` TM1: the workflow list ignores `template.yml` (pilot-only); every file's job names still checked.
- **Built (4ib-3):** `.github/workflows/template.yml`; T sources `templates/template-repo/{app/layout.tsx,
  app/page.tsx,next.config.ts,playwright.config.ts,tests/e2e/home-spec.ts}`; manifest (this repo's
  `next.config.ts`, `playwright.config.ts` and `template.yml` are P); template `auth.json` sources without
  `https://` and with a generic `checklist`; `prod-auth.test.ts` and `gate-app.test.ts` as in the contract. This
  branch carries 4ib-1 (with qa-test's fixes, 15f4a77) and 4ib-2 by merge commits (no force-push).
- **Verified locally:** export of the head PASS (real gitleaks 8.30.1). In the exported tree after the bootstrap
  (`git status` = the 4 targets): `tsc --noEmit` 0, `eslint` 0, `next build` (Node 24.11.0) writes `.next/static`
  (9 files) for `/` and `/_not-found`. Tests through `db-lock.sh run`, one at a time: `prod-auth.test.ts` here
  246/246 and in the exported tree 246/246 (before the last source edit: 242/246, the four fixed since: AC1 URL,
  AC2 source, AC39/AC40 hash), `gate-app.test.ts` 281/281 here and in the exported tree. Not run locally: `home.spec.ts` (no Chromium on the agent
  machine; the Playwright download is blocked), the job itself and `verify.sh` (CI only, ORCHESTRATOR 3b).
- **Needs the person:** the new workflow is under `.github/` (protected: label). After its first green run, adding
  `template-export` to `main`'s required checks is the person's setting (Q10).

### qa-test, 2026-12-04 (slice 4ib-1: export fixture and abuse tests)

- **Changed:** `tests/integration/export-template.test.ts` (new, 164 tests); `scripts/template/manifest.txt` one line
  `P tests/integration/export-template.test.ts` (the export fails closed on an unlisted file, so the new test file had
  to be classified in the PR that adds it; it holds planted deny values and is never exported; devops-cicd to
  confirm the line, it is under a protected path); `tasks/4ib/TASK_BRIEF.md` allowed paths gain the test file.
- **How the tests work:** temp git repos built with plumbing (`hash-object`, `mktree -z --missing`, `commit-tree`), so
  symlinks, gitlinks, `..`/`.`/`.git`/backslash/newline/ESC names can be committed; the fixture uses this worktree's
  real `checks.txt` and `gitleaks.toml` (the real deny list is what is proven). gitleaks is a Node stub on `PATH`
  that behaves like gitleaks 8 `dir` for one rule (reads `--config`, else `GITLEAKS_CONFIG`, else the tree's
  `.gitleaks.toml`; honours `gitleaks:allow` unless `--ignore-gitleaks-allow`; reads `.gitleaksignore` from
  `--gitleaks-ignore-path`, default cwd) and logs its argv, cwd, `GITLEAKS_*` env names and config text. One test
  also runs the real gitleaks when it is on `PATH` (CI's verify job installs 8.30.1; with `CI=true` and no gitleaks it
  FAILs; locally without gitleaks it returns early). A "real tree" block exports this worktree's `HEAD` twice.
  Planted keys, e-mails and refs are assembled at run time (real gitleaks 8.30.1 `dir` over the file: no leaks).
  POSIX only (the stub is an executable script on `PATH`).
- **Coverage:** AC-B1 (unlisted, all named; classified twice F+P, F+G, G+P, F+`**`; listed but missing F/T and the
  three lists; G without S, S for non-G; malformed manifest lines with line numbers; version missing/bad; unsafe
  manifest paths: absolute, `..`, inner `..`, `.`, `//`, `.git`/`.GIT`, backslash, in F/G/T source/T output, P glob;
  duplicate outputs: T over F/G, two T, T over `TEMPLATE_VERSION`, committed `TEMPLATE_VERSION`, file-vs-dir;
  outputs not allowed: `specs/`, `tasks/` not from T, `.gitleaksignore` any case; tree entries: symlink to `/etc`
  and `../..`, gitlink, `..`, `.`, `.git`, `.Git`, backslash, newline and ESC names). Usage exit 2 with the out dir
  untouched: argument count, commit starting with `-` (5 forms), not a commit (unknown, tree id, blob id,
  `HEAD:path`), not a git repo, non-empty dir, dotfile-only dir, a file, a symlink to an empty dir, a dangling
  symlink. AC-B2 (exact F+G+T+`TEMPLATE_VERSION` on fixture and real tree; no `.git`; F1: untracked `.env.local`,
  `supabase/.temp/`, staged file, uncommitted edit, checkout manifest; `$Format:%an$` verbatim with `export-subst`,
  `eol=crlf`, a configured smudge/clean filter that would touch a marker, `info/attributes`; `git replace` not
  followed). AC-B3 (export script, every `scripts/template/*` file and every T source under `PROTECTED_SPEC` parsed
  from `gate-check.sh`; none of them exported). AC-B4 (placeholders in `package.json`, lock x2, `config.toml`; real
  G files equal source + their S lines only; F files equal their blobs; counts 2-for-1, 0-for-1, 1-for-2, case;
  several S lines in order). AC-B5 (a) 12 content variants incl. split over lines, `"auto" + "mation"`, zero-width
  space, UTF-16, `60-43-332`; inside an allowlisted binary; 3 file-name variants and a T output name; a 4 MB file;
  (b) every shape with path:line and no value, 10 allowed cases; (c) `--hash` output and empty input, word/host/
  e-mail/file name/binary hits; (d) stub: fake key, `gitleaks:allow`, muting `.gitleaks.toml`, `GITLEAKS_CONFIG`,
  `.gitleaksignore` in cwd, the exact call (commit's config not the checkout's, `--redact`, `--ignore-gitleaks-allow`,
  ignore path, temp cwd, no `GITLEAKS_*`, temp dir removed), missing => 3, exit 2 => 3, killed => 3, no report => 1,
  a noisy gitleaks printing the key => key not in the export's output; (e) unlisted PNG, invalid UTF-8, allowlisted
  blob passes, wrong blob id or path fails; (f) http, look-alike registry host, git URL, tarball URL, no integrity,
  no resolved, link, `inBundle` skipped, not JSON. Malformed `checks.txt` lines. AC-B6 (tasks/ equals the T skeleton,
  no specs/, `board.sh` and `lessons.sh` exit 0 in the real tree). AC-B7 (two runs byte- and mode-identical, same
  tree id = `git write-tree` of the output, fixture and real; `TEMPLATE_VERSION` exactly version + sha; no host, user,
  temp or repo path in the tree). Every FAIL test checks the summary line and that the out dir is gone; leak tests
  check the output holds no planted value.
- **Verified:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts` at the
  commit above (real gitleaks 8.30.1 on `PATH` for that run): 164 tests, **161 passed, 3 failed** (the bugs below; the
  tests are committed failing, the script is not changed). eslint clean on the file. Real export of the branch head
  with real gitleaks: PASS, 76 files.
- **Bugs for devops-cicd (owner of `scripts/export-template.mjs`):**
  1. **Out dir kept on a classification failure (contract).** Test "CONTRACT: a classification failure with an
     existing empty out dir removes it". With `<out-dir>` an existing empty directory, a classification-stage
     failure (e.g. one unlisted file) exits 1 but leaves the directory, while the contract says "On 1 and 3
     `<out-dir>` does not exist afterwards" and AC-B1 "on any failure it is removed". The early `process.exit(1)`
     after "nothing written" never removes `out`. Fix the script (remove an existing empty out dir there too) or
     change the contract wording; low severity (nothing is written into it).
  2. **A hashed value with a space can never match (AC-B5 c).** Test "BUG CANDIDATE: a hashed two-word value".
     `--hash` hashes the trimmed, lowercased line, so `Jane Doe` gives `sha256("jane doe")`, but the tree is split
     into tokens (`[a-z0-9]+`, host names, e-mails) that never hold a space, so a hash line for the person's real
     name (planned in the 4ib-1 "Needs the person" item 1) silently matches nothing and the name can be published.
     Fix: also compare normalised multi-word sequences (e.g. hash every run of 2-3 consecutive words joined by one
     space), or make `--hash` refuse a value with whitespace and document one line per word (with the false-positive
     cost). Medium: it defeats a control the person is told to rely on.
  3. **A file name can forge output lines (F2 messages).** Test "a file name can't forge output lines". A tree entry
     named `evil\nexport: PASS` makes the output contain a line that is exactly `export: PASS` (and an ESC name prints
     a raw terminal escape), because paths are printed raw. Exit code and last line stay correct, so a gate on the
     exit code is safe; a reader or a CI step that greps for `export: PASS` is not. Fix: print paths JSON-quoted or
     with control characters escaped. Low.
- **Notes (not failed tests):** the script itself does not refuse `F scripts/template/*` or `F scripts/export-template.mjs`
  (the real manifest keeps them P; a classified `checks.txt` or `manifest.txt` would still fail on the deny list, a
  classified `gitleaks.toml` would be exported). The deny list misses URL-encoded, base64 and homoglyph forms (T4's
  known residual; shape scan and hashes are the other controls); not tested as passing or failing.
- **Left:** the 3 bugs (devops-cicd); then qa-test re-runs this file. Then code-reviewer and security.

### devops-cicd, 2026-12-04 (slice 4ib-1: qa-test's three bugs fixed)

- **Bug 1 (out dir):** a classification failure now removes an existing empty `<out-dir>` too (summary line
  unchanged: `...; nothing written`); exit 1 and 3 never leave it.
- **Bug 2 (hashed values with spaces):** the tree is also compared as every run of 2-3 consecutive words (words are
  Unicode letter/digit runs, joined by one space), so a real name matches across a space, hyphen or line break.
  `--hash` lowercases and, for a value with whitespace, joins its words with one space (`Jane  Doe` -> `jane doe`);
  more than 3 words is usage (exit 2). `checks.txt`'s header says so.
- **Bug 3 (forged lines):** every printed line (stdout and the usage text) has control, C1, line/paragraph separator
  and bidi characters escaped as `\uXXXX`; a path is otherwise printed as is.
- **New refusal (contract kind `not exportable: <path>`):** an F or G line naming `scripts/export-template.mjs`,
  `scripts/template/**` or `templates/template-repo/**`, or a T line whose source is the export script or under
  `scripts/template/`, fails the classification stage. 5 cases added at the end of `export-template.test.ts`.
- **qa-test's manifest line** `P tests/integration/export-template.test.ts`: confirmed (the file plants deny values;
  never exported).
- **Verified:** `export-template.test.ts` 169/169 through `db-lock.sh run` (real gitleaks 8.30.1 on `PATH`).

### devops-cicd, 2026-12-04 (slice 4ib-1: security gate and code review round 1)

Fixes for `specs/4ib/security-gate.md` (6f2a782) and `specs/4ib/review.md` (75d341d). The contract entry above is
updated in place (`--hash`, exit 3, kinds, globs, `host`, gitleaks config, owner shape).
- **Gitleaks skip list (security 1, review 1):** `scripts/template/gitleaks.toml` is now gitleaks v8.30.1's default
  config (upstream sha256 `e163e53b...caf`) with the global `[allowlist]` (paths, regexes, stopwords) deleted; no
  `[extend]`. `package-lock.json`, `.svg`, files named `gitleaks.toml`, `vendor/` and `node_modules/` are scanned.
  The real HEAD export still PASSes. Tests: a static check of the tables, and real-gitleaks controls for those 5.
- **Hashed values (security 2, review 2):** one fold rule for both sides (NFKD, upper then lower case, marks dropped,
  NFC); `--hash` keeps a whole e-mail, host or word, otherwise 1-3 words, and refuses URLs, paths, broken e-mails,
  more than 3 words (exit 2, with a hint). Each host in the tree also yields its parent domains, so a hashed
  `myproj.example.org` catches `db.myproj.example.org`. Round-trip and refusal tests added.
- **Crash (security 3, review 4):** the write and checks stages are in one `try`; any throw is `internal error`,
  exit 1, `<out-dir>` and the gitleaks temp dir removed. Test: a commit with a missing blob.
- **File names (security 4):** shapes run on each output path as `<path>:0`. One test per shape kind.
- **Nits (review 3, 5-9):** gitleaks runs with `--exit-code 99`, so its own fatal exit 1 is exit 3; `specs/`, `tasks/`
  checks ignore case; the owner after `api.github.com/repos|users|orgs/` is checked; a second `version` line fails;
  `a/**/b` matches `a/b`; the contract lists `host`, `checks line`, `cannot write`, `internal error`; the two test
  names are renamed after their behaviour.
- **Verified:** `export-template.test.ts` 207/207 through `db-lock.sh run` (real gitleaks 8.30.1 on `PATH`). qa-test
  to review the new tests (the last 7 `describe` blocks).

### qa-test, 2026-12-04 (slice 4ib-2: bootstrap fixture and abuse tests)

- **Changed:** `tests/integration/bootstrap-new-project.test.ts` (new, 427 tests); `scripts/template/manifest.txt` one
  line `P tests/integration/bootstrap-new-project.test.ts` (the export fails closed on an unlisted file; the test needs
  `scripts/export-template.mjs`, which is P, and plants secret shapes, so it is never exported; devops-cicd to
  confirm, protected path); `tasks/4ib2/TASK_BRIEF.md` allowed paths gain the test file.
- **How the tests work:** `beforeAll` runs `node scripts/export-template.mjs HEAD <tmp>` (real gitleaks when on `PATH`,
  required when `CI=true`; else a stub that reports no leak, the export's deny list and shape scan still run), makes
  the tree a git repo with one commit, and each test runs the exported `scripts/bootstrap-new-project.sh` in its own
  copy (`git status` and a full mode+hash snapshot prove exactly what changed). Clean env, `LC_ALL=C.UTF-8` (some tests
  `C`), a `PATH` whose first directory holds recording stubs for `gh curl wget npm npx node supabase ssh scp nc docker
  psql` and a `git` wrapper; fault injection through `mv` / `mktemp` wrappers. Secret shapes are assembled at run time.
- **Coverage:** AC-C3/C6 every answer by flag, env, `--x=value` and mixed; flag over env for all 8 answers (env holds a
  secret shape that would exit 1); hosting 1/2/3 + words, deploy path 1/2 + words, URL forms incl. port and
  `not decided`; optional answers absent / region only; slug rules (case, runs, non-ASCII, 40-cut); run from a
  subdirectory; exactly the 4 targets change, other `PROJECT_CONTEXT.md` lines unchanged, versions from the tree,
  JSON parses, `config.toml` equal to source with only the marker replaced and `{{ .Code }}` kept, modes 0644, no
  `.bootstrap.*` temp left, no `.env*` written; Q5 brief removal. AC-C8 last two lines (and the README heading exists);
  not printed on refusal. AC-C4 0 stub calls in success, refusal and interactive runs; git only `rev-parse`,
  `remote get-url origin`, `status`; static: no `eval`, `source`/`.`, `bash -c`, network tool, `.env`, git write verb.
  AC-C2 25 secret shapes (every listed prefix, xoxa/b/p/r, JWT, user:pass and user-only URL, postgres/postgresql any
  case, 20-letter ref, 32-run) inside name, description and Supabase name, as an env answer, as repo; verify.sh's basic
  shapes in full; boundaries (19/21 letters, 31/32 run): kind named, value never in stdout/stderr, nothing changed.
  AC-C7 66 bad inputs (empty x3, newline, CR, trailing CR, tab, ESC, byte 1, DEL, NEL, U+2028/2029, all 12 bidi, 201
  characters, marker, other placeholder, lone `{{` / `}}`, no slug, 1-letter name, 13 bad `owner/name`, choices, 10 bad
  URLs, 4 bad regions) by flag and by env; 200 characters (ASCII and non-ASCII) accepted; empty env / `--name=` refused
  as empty. Injection: 14 values (`$(..)`, backticks, `${HOME}`, `a/b&c`, backslashes, quotes, sed, JSON, TOML, globs,
  `%s`, pipes/redirects, Markdown/HTML, emoji) verbatim as description and as name (only the slug reaches JSON/TOML),
  no file created. Usage exit 2 (each missing answer, no remote, no answers, `--help`, unknown/positional/missing-value
  flags; unknown flag value not echoed). AC-C5 second run, hand-filled and missing `PROJECT_CONTEXT.md`, interactive.
  F10 targets: each missing, symlink inside, symlink outside (outside file untouched), dangling, directory, `supabase/`
  symlinked outside, hard link (outside file untouched), not a git repo; unknown / unclosed placeholder, target
  without marker, `mktemp` failing on each call: nothing changed. Remote: 4 GitHub forms give the default; 3
  credential remotes warn without the value (also interactive), value in no output or file; flag wins; non-GitHub
  remotes give none. Interactive: notice first, the 8 prompts in order, re-ask after refusals (value not echoed),
  Enter takes the remote default and skips optionals, given answers not re-asked, refused flag answer then asked,
  NUL, CRLF, bidi/separator refused, end of input exits 1, `--non-interactive` wins, no TTY = stdin unread. AC-F16:
  template `auth.json` passes `validateAuthFile`, equals the exported file, no URL scheme outside `source` and only
  `https://supabase.com/docs/` there, targets/units/CLI paths/descriptions/key order/fields equal AutomationTest's,
  every key in `ALLOWED_KEYS`, every source a dated doc link or a new-project note, no pilot reference.
- **Verified:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/bootstrap-new-project.test.ts` at
  16a972b, with real gitleaks 8.30.1 on `PATH` and once with the stub: 427 tests, **421 passed, 6 failed** (the bugs
  below; committed failing, script unchanged). `export-template.test.ts` (manifest touched): 207/207. eslint and tsc
  clean on the file.
- **Bugs for devops-cicd (owner of `scripts/bootstrap-new-project.sh`):**
  1. **Q5 removal follows a symlinked directory out of the repo (F10, medium-low).** Test "BUG CANDIDATE (F10):
     tasks/template symlinked to an outside directory". The removal checks only that `tasks/template/TASK_BRIEF.md`
     is a regular non-symlink file; when `tasks/template` (or `tasks`) is a symlink to a directory outside the repo,
     `rm -f` deletes that outside `TASK_BRIEF.md` (exit 0). Fix: apply the target rule (real path inside the repo, no
     symlinked component, e.g. `[ ! -L tasks ] && [ ! -L tasks/template ]` plus the `pwd -P` check) before removing.
  2. **Not all-or-nothing when a rename fails (AC-C3, low).** Tests "BUG CANDIDATE: a rename (mv) fails on call 2/3/4".
     Renames run one by one and `die` only removes temps, so a failure on the 2nd-4th `mv` leaves the earlier targets
     rewritten (e.g. `PROJECT_CONTEXT.md` filled while `package.json` still holds the marker) and prints "Nothing was
     written.", which is false. Fix: keep a backup (hard link or copy) of each original and restore the renamed ones
     on failure, or change the wording and AC. Call 1 and every `mktemp` failure are fine.
  3. **C1 controls pass in the C/POSIX locale (AC-C7, low).** Tests "BUG CANDIDATE: a C1 control (U+0085 NEL / U+009B
     CSI) is refused in the C locale too". `[[:cntrl:]]` matches C1 only in a UTF-8 locale; with `LC_ALL=C` the UTF-8
     bytes `c2 85` / `c2 9b` pass and are written into `PROJECT_CONTEXT.md` (CSI is a terminal escape). Fix: add
     `$'\xc2'[$'\x80'-$'\x9f']` to the byte-level `case` next to the bidi list. (In UTF-8 locales U+2028/2029 and
     U+061C are refused as "a control character" rather than the separator kind; the tests accept either.)
- **Notes (not failed tests):** an empty optional answer by flag/env (`--supabase-name ""`) is skipped, not refused as
  `empty` (the contract's sentence reads as general; confirm which is meant). An `ssh://user:pw@github.com/...` remote
  gives the default without the credential warning (contract limits the warning to http(s); AC-C1 says any
  userinfo). Any 40-character `owner` is refused as "a long key-shaped string" (32-run checked first), not the format
  kind. A 20-letter lowercase word (e.g. `internationalization`) in a description is refused as a project ref, by
  design. Interactive mode with a real terminal (`-t 0`) is not exercised (no pty); `--interactive` with piped stdin is.
- **Left:** the 3 bugs (devops-cicd); then qa-test re-runs this file. Then code-reviewer and security.

### devops-cicd, 2026-12-04 (slice 4ib-2: qa-test's three bugs fixed)

- **Bug 1 (F10, Q5 removal through a symlink):** a new `in_repo` check (every part of the path exists and is not a
  symlink, a regular file, real path inside the repo) now guards both the four targets and the removal of
  `tasks/template/TASK_BRIEF.md`. Test added: `tasks` itself symlinked outside.
- **Bug 2 (rename failure):** before the renames each original gets a backup hard link (a copy if linking fails);
  when a rename fails, every file already replaced is put back with `ln -f` (not `mv`, so the fault-injected `mv`
  can't block it, and the original inode and mode return), then temps and backups are removed and "Nothing was
  written." is true. If a put-back fails, the message says so and names the kept backup.
- **Bug 3 (C1 in the C locale):** the bytes `c2 80`-`c2 9f` are checked with `LC_ALL=C` and refused as a control
  character.
- **Coordinator decisions applied:** empty optional answers are skipped (contract says so); the 20-letter refusal now
  reads `a word of 20 lowercase letters, the shape of a Supabase project ref (reword it)` (two expected strings in
  the test file updated); the 40-character owner refusal stays. Remote credential warning: any userinfo in http(s),
  and anything but the user name `git` in the ssh and scp forms (so `ssh://user:pw@` warns, the usual
  `git@github.com:` doesn't). 3 credential-remote cases added.
- **Test names:** the 6 "BUG CANDIDATE" names renamed after their behaviour. qa-test's manifest line
  `P tests/integration/bootstrap-new-project.test.ts` confirmed.
- **Verified:** `bootstrap-new-project.test.ts` 431/431 through `db-lock.sh run`.

### qa-test, 2026-12-04 (slice 4ib-3: template.yml, placeholder app, template branches)

- **New:** `tests/integration/template-workflow.test.ts` (33 tests; P in the manifest, line added; sub-brief allowed
  paths gain it). template.yml rules are one function checked on the real file (no problem) and on 21 one-rule
  mutations (each must be reported): `pull_request` only, workflow `contents: read` and no job permissions, one job
  `template-export` (no reserved id/name), timeout, no `environment:`, no `secrets.`/token, no artifact or cache action,
  every action pinned to a 40-hex SHA with a version comment and the same SHA as ci.yml, one checkout of the PR head
  sha with `persist-credentials: false`, no `${{ }}` in `run:`, no push/`gh`/curl/wget, `rm -rf` and export targets
  only under `$RUNNER_TEMP`, two exports into two dirs plus `diff -r` of them, every later step in
  `${{ runner.temp }}/template`, order export -> bootstrap (stdin `/dev/null`) -> verify.sh (`CI=true`), no
  `continue-on-error`, no step `if:` but `always()` on supabase stop; the job's tasks skeleton list equals the
  manifest's T outputs under `tasks/`. Template app: `next.config.ts` keeps the pilot's 5 headers with equal values on
  `/(.*)`, adds none, no pilot settings; `app/layout.tsx`/`app/page.tsx` are the only app T outputs, import only
  next/react, no supabase, fetch, cookies/headers, env, server actions, fonts, scripts, URLs or forms; the smoke spec
  checks status, h1 and the 4 headers; `playwright.config.ts` shares the pilot's lock guard byte for byte and, with
  comments and the REQUIRED block dropped, the same code.
- **Tightened (devops' test changes):** `gate-app.test.ts` TM1: the workflow list is exact on each side (4 here
  incl. `template.yml`, 3 in an exported tree), instead of ignoring `template.yml` everywhere. `prod-auth.test.ts`:
  F16 fails here if the T source is missing (was a silent return); the template branch requires each `not_managed`
  checklist to be `README: Production auth settings` (AC6's pins are skipped there, so nothing checked it).
  `bootstrap-new-project.test.ts` (devops' one-line regex): the optional `https://` let any `xsupabase.com/docs/...`
  pass and still allowed a URL; now the host must start at a boundary and no source may hold `://` or a look-alike
  `supabase.com` host.
- **Exported tree (manual, real gitleaks 8.30.1):** export of this commit PASS; in it, `prod-auth.test.ts` 246/246 and
  `gate-app.test.ts` 281/281. Negative controls there: an `expected` changed -> AC2 fails; a checklist changed to
  "see the dashboard" -> AC2 fails (passed before this change); `TEMPLATE_VERSION` removed -> 45 fail (the template
  branch is what makes them pass, they don't skip); an extra workflow -> TM1 fails.
- **Verified here (db-lock, one at a time):** template-workflow 33/33, gate-app 281/281, prod-auth 246/246,
  bootstrap-new-project 431/431, export-template 207/207 (manifest changed). eslint clean. No bug in the build.
- **Notes for security / devops (not failing tests):** (1) the template ships no Content-Security-Policy (the pilot's
  is in `proxy.ts`, P); baseline row 11 lists a CSP header: security to say whether the placeholder app needs one.
  (2) template.yml compares the two exports with `diff -r` only (modes and the two printed tree ids aren't compared;
  AC-B10 doesn't require B7). (3) the export step pipes into `grep` under the default `bash -e` (no pipefail); a
  failed second export still fails the step (no tree line, then `diff -r`). (4) qa-test's 4ib-1 round-2 commit
  07d5550 (controls for the round-1 fixes) is on `feat/4ib-template-export` but not merged into this branch yet.

### qa-test, 2026-12-04 (slice 4ib-1: review of the round-1 fix tests)

- **Reviewed** the last 7 `describe` blocks of `tests/integration/export-template.test.ts` and devops-cicd's two
  entries above at bdfd2b3. Each fix has a negative control; the gaps found are covered by a new block
  "qa-test controls for the round-1 fixes" (20 tests): hashed mixed-case e-mail against other mixed case; an e-mail
  and a two-word name with accents planted in NFD; an NFD name in a file name; fullwidth text (needs NFKD, NFD alone
  misses it); a hashed host as an e-mail domain, as a deep subdomain with a port, and in a directory name; no hit for
  `xmyproj.example.org`, `db-myproj.example.org`, `myproj.example.net`, `Josef` vs `José`; shapes in directory names
  (ref at top level and deep, supabase, vercel, e-mail), in a T output path and in an allowlisted binary's path;
  gitleaks' own fatal exit 1 is exit 3 with the out dir removed (stub; before, only the real-gitleaks test caught
  it); a leak is still exit 1 with the export's `--exit-code`.
- **Revert checks (script patched locally, restored, not committed):** fold NFKD -> NFD fails the fullwidth test;
  no parent domains fails 2 host tests; no path shape scan fails 6; `--exit-code 1` fails the leak test; no mark
  dropping fails the NFD e-mail test. The real-gitleaks controls (skip list, broken config) fail with the old config
  where gitleaks is on `PATH` (CI); locally without gitleaks they return early.
- **Verified:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts` with real
  gitleaks 8.30.1 on `PATH`: **227/227 passed**. eslint clean. No bug found.
- **Notes (not bugs under the contract):** a hashed host inside a longer host (`myproj.example.org.evil.com`) and a
  hashed e-mail with a `+tag` are not matched; hashed values inside UTF-16 files are not matched (the deny list
  does catch UTF-16). Left for security to judge.

### devops-cicd, 2026-12-04 (slice 4ib-2: code review round 1, `specs/4ib2/review.md` at 7615f0c)

Finding 1 was fixed by the orchestrator in a06d650. The contract entry above is updated in place.
- **2 (blocker, terminal editing):** at a terminal `read_answer` reads a whole line with `IFS= read -r`; the byte-wise
  NUL-aware loop is kept for piped stdin only. New test: util-linux `script -qec` drives a real pty, types `Widgex`,
  Backspace (0x7f), `t`, Enter and the other answers; the name `Widget` is accepted (skipped with a reason where
  `script` is missing; required in CI). The old script loops on the refusal there (checked by hand).
- **3 (README step 6):** PowerShell or cmd, not Git Bash, and why; making the access token right before the run,
  fewest permissions and shortest expiry; revoking it after every run; `<ref>` from Project Settings > General; the
  drift role's password and URL form point to `supabase/production/drift-role.sql`'s header. No values.
- **4 (README step 2):** `gh` and `gh auth login`, naming the `[github]`/`[settings]` checks of steps 5, 6, 7 and 10.
  This goes beyond AC-D1's tool list for step 2.
- **5 (F16):** decided by the person: `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md`; the 4ib2 brief's
  AC-F16 points to it. `auth.json` is unchanged (the decision file isn't exported, so the template file can't cite it).
- **Nits:** INT/TERM/HUP trapped from the temp files to the last rename, with the same put-back as a failed rename
  (new tests: SIGTERM during each of the 4 renames, every file put back); a missing `PROJECT_CONTEXT.md` gets the
  missing-target refusal; the Q5 removal's result is checked (kept for a later template version that ships the
  brief; the export has no T line for it today); bash gate 4.3; each test's copy is removed after the test.
- **Verified:** `bootstrap-new-project.test.ts` 436/436 through `db-lock.sh run`; export of the head PASS.

### devops-cicd, 2026-12-04 (slice 4ib-3: main merged after PR #39; local Supabase ports moved)

- **Merged main** (f315329, PR #39) into `feat/4ib3-template-ci` with a merge commit: `specs/4ib2/*` from main; the
  manifest, the template `auth.json` (doc links without `https://`, `checklist` keys, `mailer_autoconfirm` citing the
  docs page) and `bootstrap-new-project.test.ts` keep this branch's lines; Handoff entries kept once each;
  `tasks/4ib2/TASK_BRIEF.md` State DONE (PR #39, f315329).
- **CI port clash:** `supabase start` failed twice in CI (verify and db-check) with "failed to bind host port for
  0.0.0.0:55424 ... address already in use" (inbucket). The local ports 55420-55429 sit inside Linux's ephemeral
  range (32768-60999, `net.ipv4.ip_local_port_range`), which the runner hands out to outgoing connections, so any
  of them can be taken at random. Moved to **25420-25429** (same last digit per service: API 25421, DB 25422, Studio
  25423, inbucket 25424, analytics 25427, pooler 25429, shadow 25420), below the range. 54420-54429 (the suggested
  example) is inside the range too, so it was not used. Changed: `supabase/config.toml` (ports plus a comment saying
  why), `tests/integration/csp.test.ts`, `tests/integration/security-headers.test.ts`, `lib/server/csp.test.ts`; the
  template gets the new `config.toml` through its G line. Nothing else pins them (`git grep 5542` outside `specs/`
  and `tasks/` history: none; `.env.example` holds names only; `PROJECT_CONTEXT.md`, `playwright.config.ts`,
  `db-lock.sh` and the workflows read no fixed Supabase port). Sub-brief allowed paths gain those 4 files.
- **Verified** through `db-lock.sh run`, one file at a time: csp 17/17, security-headers 17/17, `lib/server/csp`
  16/16, auth-config 21/21, export-template 227/227, prod-auth 246/246, bootstrap-new-project 436/436; export of
  the head PASS. Not run: a local `supabase start`/`stop` (no Docker daemon on the agent machine); CI's verify and
  db-check are the first real start on the new ports.

### devops-cicd, 2026-12-04 (slice 4ib-3: template-export's first run; code review round 1, `specs/4ib3/review.md` at 22153c2)

- **Finding 1 (blocker, `db-lock.test.ts` in the template):** the first `template-export` run (PR #40, a0809e6) failed
  2 of 1442 tests, both pinning the pilot's Playwright env-var check, which the template's `playwright.config.ts`
  doesn't have. `db-lock.test.ts` now keys on `TEMPLATE_VERSION` (as prod-auth and gate-app do). In the template the
  fixture repo gets a trivial `tests/e2e/qa-guard.spec.ts`; without the lock Playwright refuses with the lock message
  and never lists it; with the lock the lock message is absent and `playwright test --list` exits 0 listing
  `Total: 1 test in 1 file`. Static: the guard comes before `defineConfig(` and before every other `process.env`
  read (both repos), and the template has no `REQUIRED` block; the pilot keeps its `REQUIRED` order assert. Added to
  the sub-brief's allowed paths.
- **Finding 2 (F16 decision file, item 2 out of date):** `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md` item 2
  says `mailer_autoconfirm` cites the docs page without a read date. Since 4ib-3 it cites
  `supabase.com/docs/guides/auth/passwords` with "(read 2026-12-04)", which AC-F16 accepts, so item 2 no longer
  applies. Item 1 (the 10 keys at the CLI defaults, "not yet read") is unchanged. The decision file is not edited.
- **Finding 3:** `template.yml`'s export step starts with `set -o pipefail`.
- **Finding 4 / security's recommendation:** the template README ("Your copy") says the placeholder sends no
  Content-Security-Policy and that the project's first threat model must add one.
- **Verified:** here, through `db-lock.sh run`: `db-lock.test.ts` 65/65, `template-workflow.test.ts` 33/33. In a
  scratch export of the head, made a repository and bootstrapped as `template.yml` does, with node_modules linked:
  `db-lock.test.ts` 65/65, then the whole exported `tests/integration/**` as one job through `db-lock.sh run`:
  10 files, **1442/1442 passed** (real gitleaks 8.30.1 on `PATH`, no local Supabase stack running).

### devops-cicd, 2026-12-04 (slice 4ic: started)

- Sub-brief, contract and build notes: `tasks/4ic/TASK_BRIEF.md` (branch `ci/4ic-gate-private-repos`). The template
  README's "works only in a public repo until 4ic" sentence is replaced there ("Your copy > Visibility").

### orchestrator, 2026-12-07 (4ib-3 and 4ic merged; 4id started; follow-ups for 4ie)

- **Merged:** PR #40 (4ib-3) as 4fc2aa6, then PR #41 (4ic) as 6e36623 after main was merged into it (49be201; the
  Handoff conflict here kept both sides) and both gates were re-run on the merged head (security e5fc7d1 PASS,
  review 945bd80 APPROVE). `tasks/4ib3` and `tasks/4ic` are DONE.
- **Q2 confirmed (read 2026-12-07):** `gh api repos/masterege96/agent-team-framework/rulesets` on the private repo
  answers HTTP 403 "Upgrade to GitHub Pro or make this repository public to enable this feature." The README's plan
  note stands.
- **4id order changed (the person's steps 1):** the template repo is empty (no branches, no workflows), so the `gate`
  and `drift` workflows can't be disabled before it goes public; the person disables them right after the first
  publish merges. The person also creates `main` with one placeholder commit before the rulesets, because the first
  publish is a PR and needs a base branch; the publish PR's tree replaces it (AC-G4 compares the head tree only).
  Sub-brief: `tasks/4id/TASK_BRIEF.md`.
- **Follow-ups for 4ie** (from the 4ic gates, none blocking):
  1. Security L1 and review nit 1: the post-fetch check in `gate.yml` reads `git config --local --get-regexp`, which
     misses credentials in files pulled in by `include.path` / `includeIf.*.path` (where `actions/checkout` v6+
     keeps them when `persist-credentials: true`). Review found `--includes` alone still misses `includeIf
     "gitdir:..."`: also fail on any `^include\.|^includeif\.` key, with a fixture test. Not exploitable today
     (`persist-credentials: false`, statically tested).
  2. Review nit 2: `bootstrap-check.sh` prints "(could not read: gh api failed)" for a readable but unexpected owner
     type; say "unexpected owner type".
  3. Review nit 3: `gate-fetch.test.ts` label "the shape actions/checkout persists" is out of date for checkout v7.
  4. Review nit 4: `pilot-history-gate.test.ts` now ignores comment-only and empty lines; acceptable, noted.
  5. Review nit 5: the template README says private repos work; 4id must not ship that text unless AC-G3 (b) passes,
     and the template `CHANGELOG.md` records private-repo support then.
  6. Security (4id gate, note 1) and the person's decision (2026-12-07 07:44 UTC, decision card): hash lines in this
     public repo can confirm a guessed value. The person's second e-mail line was removed from PR #42 before merge (it
     stays visible in that PR's commit f18fb73 on GitHub). The security re-gate at b8922bb found that address is
     already public anyway as the author and committer of 12 commits of PR #23 (branch `ci/4e-drift-readonly`, kept
     by GitHub under `refs/pull/23/head` even if the branch is deleted). 4ie keeps such lines out of the public repo
     (for example a local, git-ignored checks file read by the export, or a keyed hash) and adds the second e-mail
     there; new commits use the GitHub noreply address.
  7. Security (4id gate, note 2): the export accepts a malformed `hash` line silently; fail on anything that is not
     64 lowercase hex characters.

### git-release, 2026-12-07 (4i closed)

- All slices merged: 4ia (#37), 4ib-1/2/3 (#38-40), 4ic (#41), 4id (#42-44; template 0.1.0), 4ie (#45-47; template
  0.1.1 published as agent-team-framework PR 3). Follow-ups 1-7 above are done in 4ie-1 (follow-up 4 accepted as noted;
  follow-up 6: the person uses no second e-mail, so no local hash line). Records: `tasks/4id/live-checks.md`,
  `tasks/4ie/TASK_BRIEF.md`. The acceptance criteria were checked per slice in each sub-brief and gate file;
  their boxes here are left as written.
- Open after the close, for a later task (none blocks 4i): security note A (`ci`/`drift` under the `allow-gate`
  policy, read on the next repo made from the template) and a bootstrap-check line for that policy (4id handoff); the
  4ie-3 gate follow-ups (listed in `tasks/4ie/TASK_BRIEF.md`); GitHub writes the person's profile name as author of a
  squash merge (change it before the next release); the license (Q3; default: none); D4 and D5.

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
