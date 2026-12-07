# Agent team framework

A way of building a web app with a team of Claude agents, each in a fixed role (product-spec, db-architect,
backend-dev, frontend-dev, qa-test, security, devops-cicd, code-reviewer, git-release), coordinated by an orchestrator
(`ORCHESTRATOR.md`), held to written rules (`rules/`) and checked by scripts and CI gates (`scripts/`,
`.github/workflows/`). You, the person, decide; agents never touch production, secrets or repository settings.

**Stack it assumes:** Next.js (App Router, TypeScript) on Node and npm at the versions pinned in `.nvmrc` and
`package.json`; Supabase (hosted or self-hosted) or plain Postgres, with migrations and pgTAP tests in `supabase/`;
Vitest and Playwright; GitHub with Actions. Your own Claude account or API key is configured in Claude, never in a
file of this repo.

**Where to copy from:** only from the canonical template repository, the one this README was published in. Check its
owner before you click "Use this template": look-alike copies can exist. `TEMPLATE_VERSION` names the template version
and the framework commit it was exported from, so your copy can be compared with its source.

## Phase 0 checklist

**Fast path: one command.** After steps 1 and 2 below (make the repo, install the tools, `gh auth login`), run this
from your repo folder (on Windows in Git Bash):

```
bash scripts/setup-repo.sh
```

It does steps 3, 4, 5, 7, 8 and 10 for you with your own `gh` login: it runs the bootstrap and pushes it, creates the
labels, the `merge-gate` and `production` environments (main only), the Actions settings and, for a public repo, the
`allow-gate` Actions policy; it makes your merge-gate App from a manifest (you click **Create GitHub App**, then
**Install** on this repo only) and stores the App's key straight from GitHub's answer into the `merge-gate` secret,
never in a file or on screen; then it protects `main` and runs `bootstrap-check.sh`. Run it again any time: it changes
only what is still missing or wrong. `--dry-run` shows what it would do and changes nothing. Step 6 (Supabase) and
step 9 stay by hand. A repo made from a template older than 0.2.0 has no `scripts/setup-repo.sh`: run the script from
a clone of the template instead (`bash <path to the template clone>/scripts/setup-repo.sh`, still from your repo
folder). The steps below are what it does, for doing it by hand or checking.


Do the steps in order. **(you)** marks a step only you can do (agents have no access to settings or secrets). Never
paste a key, token, password or connection string into a file, a chat, an issue or a task brief: secrets go only into
the GitHub or Supabase settings page named in the step.

1. **Make your repository.** "Use this template" > Create a new repository, owned by your **personal account**:
   merge-gate label approval needs a personal-account repo. In a repo owned by an organization no label approval
   counts, so every protected change fails, and `bootstrap-check.sh` FAILs ("owner is an organization"). Don't tick
   "Include all branches". Public or private: see "Your copy" below (a private repo needs a paid GitHub plan for
   steps 5-7).
   Check: the new repo has one commit on `main`.
2. **Local tools.** Node and npm at the versions in `.nvmrc` and `package.json` (`packageManager`), Docker (for the
   local Supabase stack), then `npm ci`. The GitHub CLI `gh`, signed in with `gh auth login`: the `[github]` and
   `[settings]` lines of `bash scripts/bootstrap-check.sh` (the checks of steps 5, 6, 7 and 10) read your repo's
   settings through it and FAIL with "gh CLI missing or not signed in" without it. On Windows use Git Bash for the
   `bash scripts/...` commands (not for `prod-auth.mjs`, see step 6).
   Check: `node --version` matches `.nvmrc`; `npm ci` ends without errors; `gh auth status` shows you signed in.
3. **Bootstrap.** `bash scripts/bootstrap-new-project.sh`. It asks for the project name, what it does, the GitHub
   `owner/name`, hosting type, production URL (or "not decided"), deploy path and, optionally, the Supabase project's
   display name and region. It never asks for a secret and refuses anything that looks like one. Review the changes
   (`git diff`), commit, push `main`.
   Check: `PROJECT_CONTEXT.md` holds no double curly brace.
4. **(you) Your merge-gate GitHub App.** GitHub > profile picture > Settings > Developer settings > GitHub Apps > New
   GitHub App: any free name (e.g. `<project>-merge-gate`); webhook "Active" off; no callback or setup URL; repository
   permissions **Checks: Read and write** and **Metadata: Read-only**, nothing else; no events; "Only on this
   account". Note its **App ID** (a number). Install it: Install App > Only select repositories > this repo only.
   The App is used for nothing else: not the Claude GitHub App, not any App an agent or another tool holds a key for.
   If GitHub ever asks you to accept new permissions for it, refuse unless a task asked for them.
   Check: the installation lists only this repo.
5. **(you) Environment `merge-gate`.** Repo > Settings > Environments > New environment `merge-gate`. First set
   Deployment branches and tags to **Selected branches and tags** with one Branch rule, exactly `main`; turn off
   "Allow administrators to bypass" if offered. Then: Environment variables > `GATE_APP_ID` = the App ID; Environment
   secrets > `GATE_APP_PRIVATE_KEY` = the whole content of a private key made on the App's page (save the `.pem` to a
   folder that is **not** synced to a cloud drive, delete the file and empty the recycle bin afterwards; the App page
   must list exactly one key). GitHub creates an environment automatically, with all branches allowed, the first time a
   workflow names it: if `merge-gate` or `production` already exists, fix its branches first. Never store
   `GATE_APP_PRIVATE_KEY` or any `SUPABASE_*` value as a repository or organization secret. On a free plan with a
   private repo there are no environments: stop here (see "Your copy").
   Check: `bash scripts/bootstrap-check.sh` lists the `merge-gate` lines as PASS.
6. **(you) Supabase and production.** Create your Supabase project (dashboard; note nothing from it in files). Choose
   the deploy path you gave in step 3: the Supabase GitHub integration (dashboard > Project Settings > Integrations),
   or a CI job running `supabase db push` on `main`. Environment `production`, deployment branches exactly `main`,
   with the secret `SUPABASE_DRIFT_DB_URL`; run `supabase/production/drift-role.sql` once in your project's SQL editor
   (it makes the read-only role that URL uses). The role's password step and the URL's form (Session pooler URL, user
   `drift_reader.<project ref>`) are in that file's header comments; type the password, never save it in a file.
   Production auth settings: `node scripts/prod-auth.mjs --project-ref <ref>` on your own computer (check first, then
   `--apply`; how to run it: "Production auth settings" below).
   Check: the `production` lines of `bash scripts/bootstrap-check.sh` PASS; prod-auth's check ends "all at target".
7. **(you) Branch protection and Actions settings.** Repo > Settings > Branches > Add rule for `main`: require a pull
   request, 0 approvals; require status checks `verify`, `db-check`, `secrets` (source GitHub Actions) and
   `merge-gate` with the source **your App, picked by its name** (never "Any source"); "Do not allow bypassing the
   above settings" on; force pushes and deletion blocked. The App appears in the source list only after it posted a
   check, so open one throwaway PR first. For a public repo, before that PR: Repo > Settings > Actions > Policies >
   new policy `allow-gate`, enforcement Active, target "Include by pattern" `.github/workflows/gate.yml` only,
   "Restrict events" with the one allowed event `pull_request_target`. GitHub blocks that event in public repos
   unless a policy allows it (since 2026-12-02); without the policy the `gate` run ends in "Startup failure" and no
   `merge-gate` check appears. `gate` reads the PR's files as data and never runs them, so allow it for that file
   only. If the policy can't be created, or `gate` still ends in "Startup failure" with it, an organization or
   enterprise Actions policy may forbid the event: ask its owner. Repo > Settings > Actions > General: Workflow
   permissions "Read repository contents"; "Allow GitHub Actions to create and approve pull requests" off; for a
   private repo, "Allow forking" off.
   Check: the `[github]` and `[settings]` lines of `bash scripts/bootstrap-check.sh` PASS.
8. **(you) Labels.** Repo > Issues > Labels: `framework-change-approved`, `destructive-approved`, `drift`.
   Check: the three labels exist.
9. **(you) Claude access.** Give your Claude account or Claude Code (the Claude GitHub App) access to this repo only.
   If Claude or any tool acts with your GitHub identity, it can add `framework-change-approved` as you and the gate
   counts it: only you add that label; never let an agent do it.
10. **Done.** `bash scripts/bootstrap-check.sh` ends `PASS`. Then the first task: tell the orchestrator what you want
    built (`ORCHESTRATOR.md` section 2).

### If the App key may be exposed (key-compromise runbook)

This goes before anything else. All agent work stops until it is done. (1) App page > Private keys: delete the exposed
key first (it stops working at once; tokens already made expire within an hour). (2) Make a new key and store it as in
step 5 (non-synced folder, delete the file, exactly one key listed). (3) If the App's settings or installation may be
compromised too, suspend or uninstall it; `main` then stays locked for merges until it is fixed (fail closed).
(4) Have security list the recent `merge-gate` check runs and confirm each names a real `gate.yml` run, and review
everything merged since the possible exposure.

### Merge rule (for whoever merges)

Before merging a PR into `main`, read `gh api
"repos/<owner>/<repo>/actions/workflows/gate.yml/runs?event=pull_request_target&head_sha=<head>"` for the PR's
current head. Merge only if the most recently created run for that head has `status: completed` and `conclusion:
success`, and the head's `merge-gate` check from your App names that run. Otherwise don't merge.

## Production auth settings

`supabase/production/auth.json` lists the auth settings `scripts/prod-auth.mjs` manages. `expected` starts at a new
hosted Supabase project's defaults (each `source` says where the value comes from; some are the pinned CLI's defaults
that your first check run confirms); `target` is what the framework wants. If the check says **REFUSED** (production
holds values nobody expected), don't edit `auth.json` to match: record what production shows in a
`tasks/decisions/` file through a PR, and change `expected` only in that PR. Never loosen a `target` or
`ALLOWED_KEYS` in `scripts/prod-auth.mjs` to make a check pass.

Running `node scripts/prod-auth.mjs --project-ref <ref>` (you, on your own computer):

- **Where:** on Windows in **PowerShell or cmd, not Git Bash**: Git Bash's terminal can't hide what you type, so the
  script refuses there. On macOS or Linux, any terminal.
- **`<ref>`:** your project's ID, from the Supabase Dashboard > Project Settings > General. It is not a secret, but
  keep it out of files, chats and issues anyway.
- **Token:** right before the run, make a Supabase personal access token (Dashboard > your account > Access Tokens),
  with the fewest permissions and the shortest expiry offered. Paste it only at the script's hidden prompt; never as an
  argument, in a file or in a chat.
- **After every run** (check runs too: even a read token can read project secrets): revoke the token on the same
  Access Tokens page, and close the window.

Needs a paid Supabase plan: `password_hibp_enabled: true` (leaked password protection is "available on the Pro Plan
and above", https://supabase.com/docs/guides/auth/password-security, read 2026-12-04). On the Free plan record that in
a decision file instead of changing the target.

## Roles in Claude Code (plugin)

This repository is also a Claude Code plugin marketplace with one plugin, `agent-team`, that holds the roles. Install
it with one command in a Claude Code session, where `<owner>/<repo>` is the canonical template repository:

```
/plugin install agent-team --marketplace <owner>/<repo>
```

(Claude Code before 2.1.275: `/plugin marketplace add <owner>/<repo>`, then
`/plugin install agent-team@agent-team-framework`.)
Then `/agent-team:backend-dev` (and `/agent-team:security`, `/agent-team:qa-test`, ...) loads that role's contract
from `roles/`. The plugin holds only the role files, as prompts: no hooks, no MCP servers, no settings and nothing
that runs a command when it is installed or loaded. A role still expects the project's own `rules/`,
`PROJECT_CONTEXT.md` and task brief, so use it in a repository made from this template. Because the repository
root is the plugin, `tests/integration/plugin.test.ts` fails if you add a file Claude Code would load from a plugin
(for example `.mcp.json`, `hooks/` or `settings.json` at the root): keep such files out of the root (a project's own
Claude Code settings belong in `.claude/`, which the test allows). Changing the test is a protected-path change and
needs the `framework-change-approved` label.

## What the checks can't catch

Every gate below has limits. Each line names at least one thing it lets through; people and the security role cover
the rest.

- **Secret scan** (`verify.sh`: gitleaks, or its pattern scan on changed files): finds only values that match a known
  rule or pattern. A token in a custom format, or a secret split, encoded (base64) or built from parts, passes, and
  anything outside the repository (CI logs, issues, chat) is never scanned.
- **Client-bundle scan** (`verify.sh`): compares the build output (`.next/static`, `dist`, `build`) with the local
  stack's server-only values and known key shapes. A production secret that is none of those values and has no known
  shape passes, and what the server sends at run time is not looked at.
- **Destructive scan** (`verify.sh`): matches `drop table|column|function|view|schema|type|policy|trigger`,
  `rename to|column`, `truncate` and `delete from` in new migrations. Anything else passes: `drop index`,
  `drop sequence`, `drop materialized view`, `drop extension` or `drop constraint`, an `alter column ... type` that
  truncates values, or an `update` that overwrites a column.
- **SQL lint** (`supabase db lint`): reports errors in database functions. It does not judge access rules: a policy
  with `using (true)` or a grant to `anon` lints clean.
- **RLS self-check** (`node scripts/check-rls.mjs`, db-architect and db-builder): reads migration text only. It
  proves that RLS, a policy and an explicit grant or revoke exist, not that the policy is right. Views and functions
  in exposed schemas (which can bypass RLS), materialized views and foreign tables are not checked, and SQL built at
  run time from pieces (`execute 'cre' || 'ate ...'`, `format(...)`) is invisible, and so is `select ... into` inside a
  function body. Where it can't follow a statement it fails rather than passes: a string, DO block or function body
  whose text creates, alters or drops a table or touches row level security (even a harmless one that only mentions
  it), `create schema ... create table`, `explain` or `with` forms that create a table, a `U&"..."` name, and a name
  without a schema while `search_path` points to a schema it doesn't know exists, or after `search_path` or
  `set_config` appears anywhere but a plain `set`/`reset` or a function's own `set search_path` clause (a change left
  at the end of a file counts for the next file too). A statement's strings are also checked joined together. A function body that does none of those is not read at all. `verify.sh`'s own static
  RLS line is weaker: it only looks for the text "enable row level security" for each public table, and text inside a
  comment counts.
- **Merge gate's spoof rules** (`gate-check.sh`): refuse a PR whose head has a workflow that could post the
  `merge-gate` check. They read only the workflows at the PR's head: a check posted from anywhere else (a workflow
  already on another branch, or anyone holding a token that can write checks) is not theirs to see; branch
  protection's "your App only" source is what stops it. The gate files beside them (`Result: PASS`,
  `Result: APPROVE`) are trusted as written: the gate checks that they exist and are newer than the code, not that
  the review was good.
- **The App check** (`merge-gate`, posted with your GitHub App's key): branch protection trusts the App, not the
  content. Anyone who holds the App's private key, or can change the `merge-gate` environment or `gate.yml` on
  `main`, can post a green check (key-compromise runbook above).
- **Drift check** (`drift.yml`): compares production's schema with the migrations nightly and after each deploy. A
  change made between runs is found only at the next run, and it compares only the schemas in `DRIFT_SCHEMAS`
  (`public` by default): a change in another schema, data, auth settings (see `prod-auth.mjs`) and storage settings
  are not compared.
- **bootstrap-check** (`scripts/bootstrap-check.sh`): reads the repository settings at the moment it runs. A setting
  changed later is not noticed until the next run, and it can see that a secret exists, never that its value is
  right.

## Running tests

The full suite (`bash scripts/verify.sh`, `npm test`, `npm run test:e2e` with no files) runs only on GitHub CI. On
your computer, run only the test files a change touches, one test job at a time, each through
`bash scripts/db-lock.sh run -- <command>` (e.g. `bash scripts/db-lock.sh run -- npx vitest run <file>`); plain
`npm test` refuses to run outside it. Never run `npm audit fix` locally. Details: `ORCHESTRATOR.md` section 3b.

## Your copy

- **Visibility:** your choice. The merge gate (`.github/workflows/gate.yml`) fetches the PR head with the gate job's
  own read-only token, used for that one fetch only, so it works in public and private repos. A private repo still
  needs the paid plan below.
- **GitHub plan:** branch protection rules and environments (with their deployment-branch rules) on a **private**
  repository need a paid plan (GitHub Pro for a personal account). On GitHub Free they work only in public
  repositories. Source: GitHub Docs, "About protected branches" and "Managing environments for deployment"
  (docs.github.com; not re-read for this version, check them before you choose). `bootstrap-check.sh` FAILs when
  protection or environments can't be read, so an unpaid private repo can't pass Phase 0 by accident.
- **Placeholder app:** `app/page.tsx` is a single static page. It sends the baseline security headers
  (`next.config.ts`) but **no Content-Security-Policy**: your project's first threat model (security) must design one
  and add it before the first real page ships.
- **License:** none is included: all rights reserved by the framework's author. Ask before using it beyond your own
  project.
- **History:** comments in scripts, workflows and tests cite tasks of the framework's own development (e.g. "task
  4f"); that history isn't included. Where `ORCHESTRATOR.md` mentions the frozen archives
  `tasks/lessons.md` and `tasks/decisions.md` (archive files, "if the project has one"), a new project has none:
  lessons go into `tasks/<id>/lessons.md`, decisions into `tasks/decisions/`.
