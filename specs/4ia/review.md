Result: CHANGES_REQUESTED

# Code review: task 4ia (slice A of 4i), PR #37, head 81644b7 (+ 7527084 security gate)

Reviewed: `git diff origin/main...HEAD` against `tasks/4ia/TASK_BRIEF.md`, `tasks/4i/TASK_BRIEF.md` section A
(AC-A1..AC-A8), its Handoff (devops-cicd contract, both 4ia entries), `specs/4i/threat-model.md` (T12-T14, F11,
sections 8, 10, 11) and `specs/4ia/security-gate.md` (PASS).

Round 1 of 2.

## How it was checked

- CI on 81644b7 (REST check-runs): `secrets`, `db-check`, `gate-open`, `gate-report` success; **`verify` failure**
  (`verify.sh: FAIL 1/20 failed: files changed outside the allowed paths (0 skipped)`; every other line PASS,
  including `npm run test`, `test:e2e`, build, gitleaks); `gate-run` / `merge-gate` failure (waiting for this review,
  the label and a green verify).
- Test inventory (AC-A4): `vitest list` (through `db-lock.sh run`) of the touched files at `origin/main` (df7e6f1) and
  at the head: 502 -> 536 definitions. Every test name missing at the head maps to a moved test
  (`pilot-history-*.test.ts`) or to one of the five merge-gate "unreadable -> SKIP/PASS" tests that AC-A8 (d)
  deliberately turns into FAIL tests (`4ia AC-A8 (d)` names). Read the moved bodies of `pilot-history-bootstrap`,
  `pilot-history-prod-auth` and the `prod-auth` / `task-scripts` / `db-lock` diffs: no assertion dropped; the old-text
  comparisons go through the explicit `TEXT_4IA` map and only strip `[settings]`; the summary line is still compared
  (old counts + `[settings]` counts). The 4f branch checks are now unconditional (were `skipIf(!BASE)`): stronger.
- AC-A5, run for real: a scratch copy of the head with a fresh one-commit history, every P path deleted (`tasks/`,
  `specs/`, app code, `tests/e2e`, the four P integration tests, the todos migration and DB test, `PROJECT_CONTEXT.md`,
  `CHANGELOG.md`, the `pilot-history-*` files), `tasks/decisions/` and `tasks/incidents/` as the skeleton and
  `templates/PROJECT_CONTEXT.md` as `PROJECT_CONTEXT.md`. Each framework integration file run alone via
  `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`: bootstrap-check 155/155, task-scripts
  35/35, prod-auth 245/245, db-lock 65/65, gate-app 281/281, gate-spoof 299/299, gate-check 85/85, drift-workflow
  127/127, auth-config 21/21, **verify-fixes 121/123 (2 fail, finding 2)**.
- AC-A1/AC-A2: `git grep -i` of the deny list over `ORCHESTRATOR.md`, `roles/`, `templates/`, `rules/`, `scripts/`
  (non-comment), `.github/`: 0 hits; over `tests/integration` outside `pilot-history-*`: 0 hits. Path citations in
  the changed Markdown and printed texts read one by one.
- `scripts/bootstrap-check.sh` read in full for the new `[settings]` section and the AC-A8 (d) changes; tests for it
  read (`bootstrap-check.test.ts` lines 500-1031, `bootstrap-fixture.ts`).

## Acceptance criteria

| AC | Verdict | Evidence |
|----|---------|----------|
| AC-A1 | met | 0 deny-list hits in user-facing text (above). `PILOT_TEXT` in the test is built from parts so the test file holds none either. |
| AC-A2 | met (with nit 7) | Printed hints in `verify.sh`, `bootstrap-check.sh`, `prod-auth.mjs` cite `roles/qa-test.md` / the README; `roles/*` examples now framework files or `PROJECT_CONTEXT.md`; the S19 decision path prints only while that file exists (allowed by the G table). |
| AC-A3 | met for the pin cases; env-missing case partly (finding 3) | `bootstrap-check.test.ts` "AC-A3: ..." x4. |
| AC-A4 | **not met while CI is red** (finding 1); split itself is sound | See "How it was checked". |
| AC-A5 | **not met** (finding 2) | `verify-fixes.test.ts` AC34 reads a pilot-only file. |
| AC-A6 | mostly met (finding 4) | Every pilot section and row is present (db-lock command forms, CSP/proxy-bypass rows, "Done gate (GitHub CI only)", "Phase 0 gate", `SUPABASE_DRIFT_DB_URL`, `MAILPIT_URL`, plus `GATE_APP_*`); one documented placeholder list that matches the placeholders used; no deny-list or pilot value. |
| AC-A7 | met | Branch-relative diffs removed from `prod-auth.test.ts`; static guard test "AC-A7 (task 4ia)"; the checks live on as 4f's own commit pair in `pilot-history-prod-auth.test.ts`. |
| AC-A8 | met in code and tests; live pilot confirmation outstanding (finding 5) | (a) three protection lines incl. cross-object and key-order cases; (b) both workflow-permission fields; (c) repo `GATE_APP_*`, org `GATE_APP_*`/`SUPABASE_*` with pagination, look-alikes, names only, T12 owner-type fail-closed (only top-level `owner.type`, parsed as JSON); (d) every unreadable merge-gate / production / settings answer FAILs with a README step. Read-only `--method GET` calls asserted. |

## Findings

1. **blocker** (CI red) - `specs/4i/threat-model.md` (whole file, in this diff because the branch is built on the
   unmerged `docs/4i-template-packaging` commits) is outside `tasks/4ia/TASK_BRIEF.md` "Allowed paths", so CI `verify`
   FAILs `[scope]`. A PR with a red required check can't be approved (roles/code-reviewer.md "Never touches"). Fix
   either way: add `specs/4i/threat-model.md` to the 4ia brief's Allowed paths (the umbrella brief already allows
   `specs/4i*/threat-model.md` for "security (Design), every slice"), or merge the 4i docs first so the file leaves
   this diff. Owner: orchestrator / product-spec (the brief). Security found the same (security-gate.md finding 0).

2. **blocker** (AC-A5) - `tests/integration/verify-fixes.test.ts:1121`: the AC34 file list includes
   `tests/integration/pilot-history-bootstrap.test.ts`, a P file (pilot-only). In a checkout without it both AC34 tests
   fail with `ENOENT ... pilot-history-bootstrap.test.ts` (reproduced above: 121/123). That is exactly what AC-A5
   forbids, and the 4ib export would ship a red test. Fix: add that path only when it exists
   (`...(existsSync(p) ? [p] : [])`), or give `pilot-history-bootstrap.test.ts` its own secret-shape check and drop it
   from the framework file's list. Keep `bootstrap-fixture.ts` and `bootstrap-check.test.ts` in the list. Owner:
   qa-test (or devops-cicd, who moved the tests).

3. **should-fix** (AC-A3 wording) - `scripts/bootstrap-check.sh` merge-gate environment 404 line
   (`bad "$MGE_NAME" "Settings > Environments > New environment merge-gate; $MGE_FIX (now: missing)"`): AC-A3 says the
   fix for "the merge-gate environment is missing" names the README step **and "your merge-gate App"**; this one names
   only the step. The test (`bootstrap-check.test.ts` A3 "merge-gate environment missing") was written to the code,
   not the AC. Add the words, e.g. "New environment merge-gate (it holds your merge-gate App's id and key)", and pin
   them in the A3 regex and in `TEXT_4IA`. Owner: devops-cicd (script), qa-test (test).

4. **should-fix** (AC-A6) - `templates/PROJECT_CONTEXT.md` "Conventions" (6 rows) and the "Security baseline: rows
   that don't apply" table are still bare blanks, while the file says every project value is a `{{NAME}}` placeholder
   from the one list and "a file that still holds a placeholder is not filled in". As written, a copy with empty
   conventions looks filled in. Make them named placeholders in the list (e.g. `{{FOLDER_LAYOUT}}`, `{{NAMING}}`,
   `{{API_STYLE}}`, `{{VALIDATION_LIBRARY}}`, `{{ERROR_FORMAT}}`, `{{EXAMPLE_FILES}}`, `{{BASELINE_NA_ROWS}}`, "fill
   by hand"), or say in the intro that these two sections are filled by hand and are not placeholders. Owner:
   devops-cicd (template text).

5. **should-fix** (pre-merge condition, AC-A8 last sentence) - "The pilot's own settings pass" is proven only for
   `branches/main/protection` (devops-cicd's read-only `gh api`). The workflow-permissions and org-secrets endpoints
   could not be read from the agent machine, and a 403 is now a FAIL. Record the person's full-mode
   `bash scripts/bootstrap-check.sh` result on the PC (PASS, RISK lines for S19 allowed) in the 4ia Handoff before
   merge. Owner: devops-cicd with the person.

6. **nit** - `templates/PROJECT_CONTEXT.md` lines 6-27: the placeholder list itself (and "Every `{{NAME}}`") keeps
   literal placeholders after a bootstrap fills the file, so a later "no placeholder left" check (4ib, AC-C3) would
   always trip unless the bootstrap removes the list or the check skips it. Note for 4ib. Owner: devops-cicd.

7. **nit** - `ORCHESTRATOR.md` sections 3a and 8 still name `tasks/decisions.md` / `tasks/lessons.md`, now as "if
   the project has one"; acceptable as a conditional (and `task-scripts` AC13 needs the "frozen archive" wording),
   but the template will never have one, so dropping the clauses in 4ib's README note (Q6) would be cleaner. Also
   3b "The person decided this (task 4h, 2026-11-26)" is a pilot-history reference in user-facing Markdown (not a
   path). Owner: orchestrator.

8. **nit** - `scripts/bootstrap-check.sh` `[github]` lines ("branch protection on main", "main requires PR review",
   "main requires status checks", gh missing) have no README step in their fix; AC-A8 only requires it for its own
   FAILs, and `[settings]` adds a step-7 FAIL next to them, so not blocking. Owner: devops-cicd.

## Scope

All other changed paths are inside the 4ia allowed paths (`tasks/**` always allowed). `scripts/prod-auth.mjs`: one
`--help` text line (no logic), needed for AC-A2, listed in the sub-brief, `prod-auth.test.ts` 245/245: **accepted**;
its header comments citing `tasks/4f/...` are Q6 comments (4ib). No dependency change, no drive-by refactor. The
`gate-spoof-fixture.ts` / `bootstrap-fixture.ts` extractions are pure moves needed for the split.

## Consistency of ORCHESTRATOR / roles wording

3a and the branch-protection paragraph agree with each other and with `templates/PROJECT_CONTEXT.md` (`GATE_APP_ID`
as the `merge-gate` environment variable, `GATE_APP_PRIVATE_KEY` environment-only), with bootstrap-check's
`MGV_FIX`, and with AC-D1 steps 5-7 (the step numbers the hints print). `roles/devops-cicd.md` rule 6 points to the
`PROJECT_CONTEXT.md` Commands rows the template now has. No rule relaxed (security agrees).

## To approve in round 2

Findings 1 and 2 fixed and CI `verify` green on the new head; 3-5 fixed or accepted in writing in the 4ia Handoff.
