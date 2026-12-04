# Task 4ib2: bootstrap script, README, template auth.json (slice 4ib-2 of task 4i)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (devops-cicd building; drafted by devops-cicd for the orchestrator/product-spec to confirm) |
| Owner role | devops-cicd (bootstrap script, README, template `auth.json`, manifest entries); qa-test (bootstrap fixture and abuse tests) |
| Branch | `feat/4ib2-bootstrap-readme` |
| Worktree | `/home/claude/wt-4ib2` (agent machine) |
| Depends on | 4ib-1 (`feat/4ib-template-export` at c1cb95a; this branch starts there, so its diff includes 4ib-1 until that merges) |

## Goal

A new owner runs `bash scripts/bootstrap-new-project.sh` in a repo made from the template, answers a few non-secret
questions, and gets a filled `PROJECT_CONTEXT.md` and the slug in `package.json`, `package-lock.json` and
`supabase/config.toml`; the template's README walks them through Phase 0; the template's `auth.json` starts from a
new hosted project's defaults (F16).

## Split

4ib-1 = AC-B1 to B7 (`tasks/4ib/TASK_BRIEF.md`). **4ib-2 (this brief) = section C, section D, AC-B8, F16.** 4ib-3 =
AC-B9 to B11 (CI job, placeholder page, dependency set, template `next.config.ts` / `playwright.config.ts`, the
template's `prod-auth.test.ts` pins).

## Acceptance criteria

Copied from `tasks/4i/TASK_BRIEF.md` (AC-H1); that brief is the source of truth.

### B. Export (only AC-B8 in this slice)

- [ ] **AC-B8 (README):** Given the exported tree, Then `README.md` exists with: what the framework is, the stack it
  assumes, the "Phase 0 checklist" (AC-D1), "Running tests" (CI only, `db-lock.sh` locally, per ORCHESTRATOR 3b), and
  the open points written for a customer: their own copy's visibility, the paid GitHub plan a **private** copy needs
  for branch protection and environments (Q2), and the license (Q3); and a "Where to copy from" line: copy only from
  the canonical template repo; the version file names the source commit, so a copy can be compared with the source
  (R7; G4).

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

### F16 (from the G table row `supabase/production/auth.json`, threat model F16)

- [ ] **AC-F16:** The template's `supabase/production/auth.json` has `expected` = a new hosted project's defaults,
  each `source` a public doc URL or "new project, read <date>" (no pilot run cited); `target` values, `managed` keys
  and `ALLOWED_KEYS` in `prod-auth.mjs` byte-identical to AutomationTest; each target that needs a paid Supabase plan
  is named in the README with its source and date. README: on "REFUSED", record what production shows through a PR
  with a decision file; never loosen a target or `ALLOWED_KEYS` to make it pass.
  - **Deviation accepted (2026-12-04, the person):** 10 `expected` values stay the Supabase CLI 3.2.0 defaults (not
    read from a new hosted project), and `mailer_autoconfirm` cites the docs page as it is now. Source for those
    keys: `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md`.

## Security rows that apply

`tasks/4i/TASK_BRIEF.md` "Security rows that apply" and `specs/4i/threat-model.md`: F10 (section C), F11/F12 (README
steps 5-7), F16. No design change.

## Scope

**Allowed paths** (`tasks/**` is always allowed; plus the 4ib-1 paths while this branch carries 4ib-1):

```
scripts/bootstrap-new-project.sh
scripts/template/**
templates/template-repo/**
scripts/export-template.mjs
scripts/prod-auth.mjs
tests/integration/bootstrap-check.test.ts
tests/integration/export-template.test.ts
tests/integration/bootstrap-new-project.test.ts
```

**Out of scope:** 4ib-3, 4ic-4ie; `rules/**`; the template repo; AutomationTest's own `auth.json` (stays the pilot's).

## Inputs

`tasks/4i/TASK_BRIEF.md` sections C, D, Q2, Q3, Q5, Q6, Q7; `tasks/4ca/TASK_BRIEF.md` "The person's steps" P1-P9;
`specs/4i/threat-model.md` T10, T11, T16, F10, F16; `templates/PROJECT_CONTEXT.md` (placeholder list).

## Handoff

See `tasks/4i/TASK_BRIEF.md` Handoff (devops-cicd, slice 4ib-2: contract for qa-test).
