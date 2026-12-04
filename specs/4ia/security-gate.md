Result: PASS

# Security gate: task 4ia (slice A of 4i), PR #37, head 81644b7

Reviewed: `git diff origin/main...81644b7` against `tasks/4ia/TASK_BRIEF.md`, `tasks/4i/TASK_BRIEF.md` section A,
`specs/4i/threat-model.md` (binding; sections 4 T12-T14, 5 F11, 8, 10, 11) and `rules/security-baseline.md`.
Security owns no row's code here; this slice's rows are F11 (AC-A8) and T13 (AC-A3), baseline rows 13 and 14
(indirectly, via the customer's Phase 0 gate).

## F11 / AC-A8: bootstrap-check covers a customer's whole Phase 0 (`scripts/bootstrap-check.sh`)

Control present: new `[settings]` block (`scripts/bootstrap-check.sh` lines ~260-334) and the `[merge-gate]`
unreadable branches (lines ~231-256).

- **(a) branch protection:** `enforce_admins.enabled:true`, `allow_force_pushes.enabled:false`,
  `allow_deletions.enabled:false` are each required by a positive match inside one flat object (`[^{}]*`), so a
  missing key, `true`/`false` swapped or a match across objects FAILs. `verify`, `db-check`, `secrets` must each be an
  exact `{"context":...,"app_id":15368}` object (both key orders); any other source, `null`, `-1` or a missing check
  FAILs. Unreadable protection FAILs all three lines. Fails closed.
- **(b) workflow permissions:** PASS only on the literal `"default_workflow_permissions":"read"` and
  `"can_approve_pull_request_reviews":false`; missing keys or unreadable answer FAIL.
- **(c) secrets:** repository `GATE_APP_*` and organization `GATE_APP_*|SUPABASE_*` names (anchored at the name start,
  paginated) FAIL; look-alikes pass. Only names are extracted (`"name":"..."`); the listing endpoints carry no values,
  and the test "a secret entry that carried a value would never be printed" proves a value field is ignored.
  Repository-level `SUPABASE_*` stays the existing S19 line (unchanged accepted-risk handling, as the brief requires).
- **owner.type parsing (personal-account 404 case):** only a 404 on `actions/organization-secrets` triggers the owner
  lookup; `node` parses the raw JSON of `repos/{o}/{r}` and reads only the top-level `owner.type` (null/array/non-object
  guarded, non-string -> ""). Only the exact value `User` PASSes; `Organization`, missing node, bad JSON, a failed
  lookup or any other code FAILs `(could not read: HTTP 404)` with the original code restored. A fork/template copy
  owned by an organization whose `parent`/`source`/`template_repository` owner is a User FAILs regardless of key order
  (T12). Correct and fail closed.
- **(d) unreadable in full mode:** `merge-gate` environment, its branch policy, `GATE_APP_ID` (404 and other codes) and
  the production environment now FAIL (were SKIP/PASS "App id not compared"). gh missing / not signed in still SKIPs in
  `[merge-gate]` and `[settings]`, but the `[github]` lines FAIL in that case, so the run cannot exit 0. `--offline`
  only SKIPs (never PASS), unchanged.
- **Nothing secret printed:** printed values are secret names, the pinned app id and the numeric `GATE_APP_ID`
  variable (pre-existing; a public id, not a secret; non-numeric values are never printed). `gh` stderr is only grepped
  for `HTTP nnn`. All calls are `gh api --method GET`. Temp files are removed.

Abuse tests present (`tests/integration/bootstrap-check.test.ts`, the threat model section 8 row F9/F11): enforce_admins
off (incl. cross-object), force push / deletion allowed, missing or wrong-source checks, key order, workflow token
write and Actions approving PRs, repo secret `GATE_APP_PRIVATE_KEY`, org secret on page 2, look-alikes, value never
printed, org-owned repo, fork/template T12 cases, unreadable cases (403, 404, no HTTP code) for every new read, gh
missing / not signed in, offline, and "the README's settings with the S19 decision open -> PASS". Result: re-run here
one file at a time via `bash scripts/db-lock.sh run -- npx vitest run tests/integration/bootstrap-check.test.ts`:
155 passed.

Not proven here: "the pilot's own settings pass" live. `gh auth status` fails on this agent machine, so a full-mode run
only shows the gh-missing FAIL/SKIP lines. The brief assigns that confirmation to devops-cicd before merge; it does not
block this gate, but the merge should wait for it (a red bootstrap-check on main is fail closed, not a security risk).

## T13 / AC-A3: fix hints

Every merge-gate FAIL fix now names "your merge-gate App" and "README, Phase 0 checklist step N"; the App name
`automationtest-merge-gate`, app id `6043332` and `tasks/4ca/...` pointers are gone. Tests: "AC-A3: <case> -> fix names
the README Phase 0 step, no App name, app id or pilot task path" (passed in the run above). 15368 still appears only
as the GitHub Actions id it is checked against (not an owner value).

## No weakening of gate tests in the move (AC-A4)

Compared every `it(`/`test(` title in `tests/integration/*.ts` at `origin/main` and at the head (589 -> 622). Titles
missing at the head are only: (1) five tests whose expectation changed from SKIP/PASS to FAIL (AC-A8 (d): stricter,
replaced by the `4ia AC-A8 (d)` tests), and (2) the 4cb AC6 / TM2 / TM3 / AC1 (F8) / AC13-AC19 / TM33 / TM34 checks
against `2ba244c`, moved into `pilot-history-bootstrap.test.ts` and `pilot-history-gate.test.ts` with the same bodies
(spot-diffed the gate-app block: identical apart from indentation and the enclosing describe). The 4ca/4cb spoof cases
moved from `gate-spoof.test.ts` into `pilot-history-gate.test.ts` / `gate-spoof-fixture.ts`; board/lessons/frozen
archive checks into `pilot-history-tasks.test.ts`; the prod-auth branch-diff checks (AC1 second half, AC27, AC28) now
check task 4f's own squash merge (`2fe2656` vs `5e60e33`) instead of being `skipIf(!BASE)`, so they no longer skip
silently (stronger) and a new AC-A7 test keeps branch-relative diffs out of `prod-auth.test.ts`. Total `expect(` calls
2236 -> 2315. `db-lock.test.ts` only swaps the pilot file used to prove the runner guard refuses (it refuses before any
file). No gate test was dropped or loosened.

## Owner values and pointers in framework text (AC-A1, AC-A2)

`git grep -i` for `masterege96|automationtest|automation-test|6043332` over `ORCHESTRATOR.md`, `roles/**`,
`templates/**`, `scripts/**`, `.github/**`, `rules/**`: 0 hits; over `tests/**` outside `pilot-history-*`: 0 hits.
Non-comment `tasks/`/`specs/` pointers in `bootstrap-check.sh`/`verify.sh` are only patterns (`tasks/$TASK_ID/...`) and
the S19 decision path, which is printed only while that decision file exists (never in a fresh template; the brief
keeps S19 as is). `templates/PROJECT_CONTEXT.md` holds placeholders only and states the project ref, keys and
passwords are never written in files; `GATE_APP_PRIVATE_KEY` documented as `merge-gate` Environment secret only.
Note (not this slice): `scripts/prod-auth.mjs` header comments (lines 2, 6) still cite `tasks/4f/...`; comments are
excluded by Q6, so it is 4ib's export to handle.

## `scripts/verify.sh`, `scripts/prod-auth.mjs`

Text-only: three `--passWithNoTests` fix messages cite `roles/qa-test.md` instead of `tasks/lessons.md L5`; one
`--help` line points at the README's Phase 0 checklist. No logic, exit code, scope or secret handling changed.

## ORCHESTRATOR.md, roles/**, PR template

Wording only. The merge-gate rule still says only the App's check counts and it is pinned in branch protection (now
"the project's own merge-gate App", app id in `GATE_APP_ID`); required checks, "Do not allow bypassing" on, protected
paths (`tasks/decisions/**` counts as code) and the full-suite-on-CI rule keep their meaning. Role changes replace pilot
file examples with framework files or `PROJECT_CONTEXT.md` entries; no rule removed or relaxed. The PR template now
asks for CI's verify line (matches ORCHESTRATOR 3b).

## Automated results

- Secret scan: CI `secrets` (gitleaks) on 81644b7: success.
- `npm audit --audit-level=high`: found 0 vulnerabilities.
- Supabase advisors / RLS check: no migration, policy or DB change in this diff; not applicable.
- CI on 81644b7: `secrets`, `db-check`, `gate-open`, `gate-report` success. `verify` FAIL 1/20, only `[scope]`:
  `specs/4i/threat-model.md` is outside the 4ia allowed paths. Every other verify line passed (gitleaks, RLS static
  check, migrations, DB tests, typecheck, lint, `npm run test`, e2e, build, client bundle has no server secrets).
  The file is byte-identical to `specs/4i/threat-model.md` at 2e494c1 and at the tip of
  `docs/4i-template-packaging` (the 4i docs commits this branch depends on, not a 4ia edit), so it is not a security
  finding: the binding threat model is unaltered. It still blocks the merge until it is resolved (merge the docs
  branch first so the file leaves this diff, or the orchestrator's call); owner: orchestrator / devops-cicd.
- `merge-gate` FAIL at review time is the gate waiting for verify, this file, the review and the label.

## Manual diff review

No new route, env var, client-trusted value, raw SQL, `dangerouslySetInnerHTML`, LLM output or upload. New shell code
uses fixed API paths (`{owner}/{repo}` placeholders filled by gh), quoted variables and a fixed `node -e` program fed by
stdin (no interpolation of API data into code).

## Findings

None blocking for security. Observations for the owning roles:
0. orchestrator / devops-cicd: CI `verify` is red on `[scope]` (`specs/4i/threat-model.md`, unchanged copy of the
   docs branch); it must be green before merge. Security PASS does not override it.
1. devops-cicd: confirm the full-mode bootstrap-check on AutomationTest's real settings before merge (AC-A8 last
   sentence); not verifiable from this machine.
2. 4ib: `scripts/prod-auth.mjs` header comments still cite pilot task files (comments, Q6).

## Re-gate at 8e7b53a (code changed after the PASS at 81644b7)

Reviewed `git diff 7527084 8e7b53a`. The result is still PASS.
- `scripts/bootstrap-check.sh`: text only. The three `[github]` branch-protection fix lines now name README step 7,
  and the merge-gate-environment-missing fix now says the environment holds "your merge-gate App's id and key". No
  condition, exit code or API call changed, and still no value is printed.
- `templates/PROJECT_CONTEXT.md`: the placeholder list now gives names without braces, and the Conventions and
  baseline N/A rows are new placeholders. It holds no owner value, secret or project ref; `SUPABASE_PROJECT` still
  says "never its ref, keys or passwords".
- `ORCHESTRATOR.md` 3b: only "(task 4h, 2026-11-26)" removed; the full-suite-on-CI rule is unchanged.
- Tests: the AC-A3 regex follows the new fix wording and adds an assertion (every case contains "your merge-gate
  App"), which makes the test stricter. In `verify-fixes.test.ts`, AC34 skips `pilot-history-bootstrap.test.ts`
  only when that file is absent (a template copy, AC-A5). In this repo the file exists, so it is still scanned.
- `tasks/4ia/TASK_BRIEF.md` adds `specs/4i/threat-model.md` (carried unchanged) to the allowed paths, which fixes the
  earlier `[scope]` FAIL.
- Deny-list `git grep` over `ORCHESTRATOR.md`, `templates/`, `scripts/bootstrap-check.sh`: 0 hits.
- `bootstrap-check.test.ts` re-run alone via `db-lock.sh run`: 155 passed.
- CI on 8e7b53a: `verify`, `db-check` and `secrets` all succeeded. The earlier verify `[scope]` blocker (finding 0)
  is resolved.

## Re-gate at b7353e9 (org-secrets HTTP 422, found by the person's full-mode run)

Reviewed `git diff f184a59 b7353e9`. The result is still PASS.
- `scripts/bootstrap-check.sh`: a 422 on `actions/organization-secrets` now runs the same owner lookup as a 404. It
  PASSes "(personal account: none)" only when the repository's own top-level `owner.type` is exactly `User`. A user
  account has no organization secrets, so this PASS is correct. It still fails closed:
  - an organization owner, an unreadable repo answer, missing node, bad JSON, or a User owner that appears only on a
    parent/source/template object all FAIL `(could not read: HTTP 422)`;
  - every other code (403, 500, no HTTP code) FAILs as before.
  This is the only logic change, and nothing new is printed.
- `tests/integration/bootstrap-check.test.ts` adds five abuse tests. Removed: none.
  - 422 on a personal repo -> PASS, and the owner lookup is made.
  - 422 with an organization owner -> FAIL.
  - 422 with the repo answer unreadable (403) -> FAIL.
  - 422 on an organization-owned fork of a personal repo -> FAIL (T12).
  - org-secrets 500 -> FAIL.
- `bootstrap-check.test.ts` re-run alone via `db-lock.sh run`: 160 passed.
- CI on b7353e9: `verify`, `db-check` and `secrets` all succeeded.
- This fix came from the person's own full-mode run on the pilot (41 of 42 passed, the 422 line the only failure). That
  partly answers open note 1 (the live confirmation of the pilot's settings). devops-cicd should still confirm a
  42/42 full-mode run at b7353e9 before merge.
