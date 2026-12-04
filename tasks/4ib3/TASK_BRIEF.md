# Task 4ib3: template CI job, placeholder app, template configs (slice 4ib-3 of task 4i)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (devops-cicd building; drafted by devops-cicd for the orchestrator/product-spec to confirm) |
| Owner role | devops-cicd (workflow, template app and configs, manifest); qa-test (test changes: `prod-auth.test.ts` template pins, `gate-app.test.ts` workflow list) |
| Branch | `feat/4ib3-template-ci` |
| Worktree | `/home/claude/wt-4ib3` (agent machine) |
| Depends on | 4ib-2 (`feat/4ib2-bootstrap-readme` at d7065f4; this branch starts there, so its diff includes 4ib-1 and 4ib-2 until they merge) |

## Goal

Every AutomationTest PR exports its head and proves the template in CI: export checks, tasks skeleton, a
non-interactive bootstrap, and `verify.sh` green on a task branch in the exported tree (framework tests, DB tests,
placeholder app build and bundle scan).

## Acceptance criteria

Copied from `tasks/4i/TASK_BRIEF.md` section B (AC-H1); that brief is the source of truth.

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

- [ ] **Dependency set (G table, `package.json`):** the template keeps AutomationTest's dependency set and lockfile
  (one lockfile, no regeneration); the list and the reason are in the Handoff.

## Security rows that apply

Row 3 (bundle scan runs in the template, AC-B11), row 14 (DB tests, AC-B9), F6 (AC-B10 job rules), F17 (Q4 default
(a): no switch that turns the bundle scan off). No design change.

## Scope

**Allowed paths** (`tasks/**` is always allowed; plus the 4ib-1 and 4ib-2 paths while this branch carries them):

```
.github/workflows/template.yml
templates/template-repo/**
scripts/template/**
scripts/export-template.mjs
scripts/bootstrap-new-project.sh
scripts/prod-auth.mjs
tests/integration/prod-auth.test.ts
tests/integration/gate-app.test.ts
tests/integration/bootstrap-check.test.ts
tests/integration/export-template.test.ts
tests/integration/bootstrap-new-project.test.ts
tests/integration/template-workflow.test.ts   # qa-test: template.yml and placeholder app checks (P in the manifest)
supabase/config.toml   # local ports below the ephemeral range (CI port clash, orchestrator 2026-12-04)
tests/integration/csp.test.ts
tests/integration/security-headers.test.ts
lib/server/csp.test.ts
tests/integration/db-lock.test.ts   # template branch for the Playwright guard (code review 4ib-3 finding 1)
```

**Out of scope:** 4ic-4ie; AutomationTest's own app, `next.config.ts`, `playwright.config.ts`, `package.json`
(unchanged); `rules/**`.

## Handoff

See `tasks/4i/TASK_BRIEF.md` Handoff (devops-cicd, slice 4ib-3: contract for qa-test).
