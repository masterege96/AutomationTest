Result: PASS

# Task 6b security gate: fix `fix/6b-os-env` (head 14540e9)

Reviewer: security, 2026-12-09. Scope: `git diff origin/main..14540e9` (6b764b0..14540e9): `scripts/gate-app.sh:62`,
`scripts/onboard-customer.sh:54` change `unset "$v"` to `export -n "$v"` in the K4/K5/U4 allow-list loop; new test in
`tests/integration/gate-app-token.test.ts`; orchestrator note in `tasks/6b/TASK_BRIEF.md`. No new route, secret,
env var, dependency or SQL.

## Checks

- **What node receives (K4, K5, U4): same or stronger.** `export -n` drops the export attribute, so the name is not in
  the environment `exec node` gets. Checked with bash 5.2 under `env -i`: planted `OS`, `FOO`, `SHELLOPTS`, `BASHOPTS`,
  `PPID`, `UID`, `EUID`, `BASH` did not reach the child. For a readonly exported variable `export -n` removes it
  (rc 0) where the old `unset` failed silently and left it in node's environment, so the fix closes that edge.
  Arrays can't be exported; `compgen -e` only lists names bash can `export -n`.
- **Values left as shell variables don't leak.** They stay in the bash process only, which `exec` replaces. node's argv
  is `$1`/`$@`, `$OS`, `$KEY_SET`, `$KEY`, `$BASH`, `$HERE`: the script assigns `HERE` (gate-app.sh:43), `KEY_SET`/`KEY`
  (45-46), `OS` (47) before the loop (onboard-customer.sh 36-39), and bash sets `BASH` itself (a planted `BASH=/evil` was ignored). The new test
  plants `OS`, `KEY`, `KEY_SET`, `HERE`, `REPO_RE` and asserts none of the values reach node's env or argv and
  `--os posix` is passed.
- **`GATE_APP_KEY_FILE`** is still explicitly `unset` (gate-app.sh:48, onboard-customer.sh:40) after its value is
  copied to `KEY`; unchanged.
- **Other clashing Windows names under `set -u`:** the only variables read after the loop are the six above, all set by
  the script or bash; common Windows exports (`OS`, `PROCESSOR_*`, `NUMBER_OF_PROCESSORS`, `ALLUSERSPROFILE`,
  `HOSTNAME`, ...) no longer matter because nothing is unset. No further breakage found.
- **Unchanged, already recorded:** exported functions (`BASH_FUNC_*%%`) and entries with invalid names still pass the
  allow-list (round 2 finding 6, Low). Note (Low, pre-existing, not from this fix): bash takes `OSTYPE` from the
  environment, so a planted `OSTYPE=msys` turns `--os` to `windows`; needs control of the person's environment, like PATH.

## Tests (one file each, `scripts/db-lock.sh run`)

- `gate-app-token.test.ts` 24/24 pass, including "K5: exported names the wrappers also use (Windows exports
  OS=Windows_NT) neither break them nor reach node".
- `onboard-customer.test.ts` 19/19 pass.
- Negative check: with the old `scripts/gate-app.sh` the new test fails ("HERE: unbound variable"). The test runs
  only gate-app.sh; onboard-customer.sh has the identical loop and is covered by the test's source check.

Everything else in task 6b: see the round 2 gate of PR 53 (merged as 6b764b0), `git show 6b764b0:specs/6b/security-gate.md`.
