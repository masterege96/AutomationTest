Result: APPROVE

# Code review: task 4r (rules and plan), PR #36

Round 1. Reviewed the branch at `c9929bd` (`git diff origin/main...HEAD`, base `0554ada`); the only later commit,
`1c57d8b`, adds `specs/4r/security-gate.md` (PASS). Inputs: `tasks/4r/TASK_BRIEF.md` AC1-AC9, `scripts/db-lock.sh`,
`vitest.config.ts`, `playwright.config.ts`, `package.json`, `.github/workflows/gate.yml`, the `scripts/gate-check.sh`
header, `rules/AGENT_RULES.md`, `tasks/lessons.md` L11, live branch protection (read-only REST).

No blockers, no should-fix. Four nits; none blocks.

## Acceptance criteria

| AC | Result | Evidence |
|----|--------|----------|
| AC1 | met | `ORCHESTRATOR.md` 3b (lines 139-166): full suite on GitHub CI only, touched tests only, one job at a time, each through `db-lock.sh run`, no local `npm audit fix`, GitHub's run must pass before any merge; cites `tasks/decisions/2026-11-26-4h-full-suite-on-ci-only.md` (file exists). |
| AC2 | met | `cmd_run` takes `run -- <command...>` and execs any command, so the vitest, playwright, `supabase test db <files>`, `db reset` and `db lint` forms all work; `status` and `restart-stack` take no arguments, as written. The guard messages in `vitest.config.ts` / `playwright.config.ts` name the same forms. `DB_LOCK_WAIT_SECONDS` default 600 and "database busy" match the script. Plain `npm test` (`vitest run`), `npm run test:e2e` (`playwright test`), `npx vitest`, `npx playwright test` all load the guarded configs, so 3b's "fail outside" claim is true. |
| AC3 | met | `IN_REVIEW` row (line 58): touched tests locally, CI `verify`/`db-check`/`secrets` green on the draft PR, CI's summary line in the Handoff. |
| AC4 | met | backend-dev 11, frontend-dev 8, db-builder 7, devops-cicd 7, qa-test 5, security 6, code-reviewer 4: each points to 3b, gives its `db-lock.sh run` form, forbids local `scripts/verify.sh` and `npm audit fix`. "Done when" of backend-dev, frontend-dev, db-builder now ask for CI's run; qa-test's "Done when" is unchanged (verify-fixes AC24) and rule 5 maps it to CI. devops-cicd, security and code-reviewer had no `verify.sh` "Done when". |
| AC5 | met | `PROJECT_CONTEXT.md` Commands: no plain `npm test` / `npm run test:e2e`; full suite is CI's (lines 52-57). |
| AC6 | met | 3a (lines 68-86): App `automationtest-merge-gate`, app id 6043332, pinned; posted by main's gate.yml (`gate-open`/`gate-report` hold the App token, `gate-run` runs gate-check.sh; no job named `merge-gate` in gate.yml); Actions app 15368 and other sources don't count; R1-R6 pointer. Branch protection read back 2026-12-04: `verify`/`db-check`/`secrets` app 15368, `merge-gate` app 6043332, 0 approvals, `enforce_admins` true; matches the branch-protection paragraph (lines 116-119). |
| AC7 | met | `tasks/4r/lessons.md`: S14 and its second variant to 4ca/4cb with `specs/4ca/`, `specs/4cb/` pointers; S5/S15/S16 to 4b (PR #17, brief title), S19 to `tasks/4d/lessons.md` line 7, S20/S21 to `tasks/4h/lessons.md` line 11, S26/S27 to `tasks/4e/lessons.md` L4e.4; 4ca AC28 pin is in `tasks/4ca/live-checks.md`. All checked. `Closes: L11` is accepted by `scripts/lessons.sh` (rc 0, L11 no longer listed open). `tasks/lessons.md` unchanged. |
| AC8 | met | `d48fa81` is in the branch; PLAN steps 5 and 10 carry the 2026-12-03 text. |
| AC9 | met | Changed paths: `ORCHESTRATOR.md`, `PROJECT_CONTEXT.md`, `roles/**`, `tasks/**`, plus `specs/4r/` gate files. |

No contradiction with `rules/AGENT_RULES.md`: rule 20 ("`verify.sh` passes on your branch") is read by 3b as CI's
`verify` run, and the brief puts changing rule 20 out of scope (noted in the Handoff). Rules 8 and 18a are cited
correctly.

## Tests

Text-pinning tests that read these files: `task-scripts.test.ts`, `verify-fixes.test.ts`, `drift-workflow.test.ts`
(`gate-check.test.ts` only uses the names as fixture paths). Re-run one at a time, each through
`bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>` at `c9929bd`: 39/39, 231/231, 127/127 pass.

CI: on `c9929bd`, `secrets` success; `verify` and `db-check` were cancelled by the security push (`1c57d8b`), whose
`ci` run was still in progress when this review was written. `merge-gate` (app 6043332) is red as expected (gate files
and the person's label missing). CI's `verify`, `db-check` and `secrets` must be green on the final head before the
label (3b).

## Findings

1. `ORCHESTRATOR.md:83-85`, nit, orchestrator. "The remaining risks are listed as R1-R6 in the header" understates
   the header: its "Residuals" list before R1-R6 still has open items (pull_request merge-ref, a stored secret other than
   GITHUB_TOKEN, actions through the person's own account), and R4' lives in `specs/4cb/threat-model.md`. Suggest
   "listed in the Residuals part of the `scripts/gate-check.sh` header (the open 4c items and R1-R6)". Same phrase in
   `tasks/4r/lessons.md:13`.
2. `PROJECT_CONTEXT.md:41`, nit, orchestrator. "Start local DB | `npx supabase start`" is a raw stack start outside the
   lock, which `db-lock.sh` names as something it can't catch; a stack started that way has no origin record, so every
   locked run prints "WARN local stack was started from an unknown place; restart it with: bash scripts/db-lock.sh
   restart-stack". `restart-stack` also works when the stack is down (stop's failure is ignored). Suggest
   `bash scripts/db-lock.sh restart-stack` there, matching 3b.
3. `roles/backend-dev.md:25`, nit, orchestrator. Required input "Migrations applied locally (`supabase db reset`)" is
   the plain form; rule 11 and db-builder 4 use `bash scripts/db-lock.sh run -- npx supabase db reset`.
4. `ORCHESTRATOR.md:154` vs `PROJECT_CONTEXT.md:43`, nit. DB tests: `<files>` in 3b, `[<files>]` in PROJECT_CONTEXT.
   Both work; pick one. Also `ORCHESTRATOR.md:77-79` summarises S14-A and B1-B4 as "reserved name or could use the
   App's token"; B2/B3 (write scopes, missing permissions) are broader. Accurate enough with the header pointer.
