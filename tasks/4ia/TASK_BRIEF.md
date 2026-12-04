# Task 4ia: template-ready in place (slice A of task 4i)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (devops-cicd building; drafted by devops-cicd for the orchestrator/product-spec to confirm) |
| Owner role | devops-cicd (scripts, workflow text; also the test moves, as the orchestrator asked); qa-test (review of the moved tests, AC-A3/AC-A8 abuse tests); the orchestrator (the `ORCHESTRATOR.md` / `roles/*.md` text, the person's files) |
| Branch | `ci/4ia-genericise` |
| Worktree | `/home/claude/automationtest` (agent machine) |
| Depends on | 4i brief and threat model (`docs/4i-template-packaging` at 2e494c1) |

## Goal

The framework files in AutomationTest hold no owner value and no pointer into the pilot's history in user-facing
text, the framework tests need no pilot file or fixed pilot commit, and `bootstrap-check.sh` checks a new owner's
whole Phase 0, so slice 4ib's export can copy them byte-identical.

## Acceptance criteria

Copied from `tasks/4i/TASK_BRIEF.md` section A (AC-H1); that brief is the source of truth.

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


## Security rows that apply

See `tasks/4i/TASK_BRIEF.md` "Security rows that apply" and `specs/4i/threat-model.md` (sections 5, 10, 11):
F11 (AC-A8) and T13 (AC-A3) are this slice's.

## Scope

**Allowed paths** (the 4ia list of `tasks/4i/TASK_BRIEF.md`, plus `scripts/prod-auth.mjs` for one `--help` line
that cited a pilot task file, AC-A2).

```
ORCHESTRATOR.md
roles/**
templates/**
scripts/bootstrap-check.sh
scripts/verify.sh
scripts/prod-auth.mjs      # one --help line (AC-A2); orchestrator: confirm or move to 4ib
.github/pull_request_template.md
tests/integration/**
specs/4i/threat-model.md   # 4i design note (security), carried from the 4i docs commits this slice builds on; unchanged here
```

**Out of scope:** everything of 4ib-4ie (export, bootstrap-new-project.sh, README, gate.yml private fetch, publish,
plugin); `supabase/production/auth.json` (F16: 4ib, not in this slice's paths); `rules/**` (the person's).

## Inputs

`tasks/4i/TASK_BRIEF.md` (Definitions, G table, section A); `specs/4i/threat-model.md` sections 5, 10, 11.

## Handoff

See `tasks/4i/TASK_BRIEF.md` Handoff (devops-cicd, 4ia build and contract for qa-test).
