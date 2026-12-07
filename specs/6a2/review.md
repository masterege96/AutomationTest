Result: APPROVE

# Review, task 6a2 (slice 6a-2 of task 6a, PR 52), round 2: head `8435194`

Slice 6a-1 was approved at round 3a on PR 51 (`specs/6a/review.md`). Round 1 of this slice reviewed `db2ec00..58383b2`
(CHANGES_REQUESTED, one blocker). This round reviews `58383b2..8435194` against the round 1 findings, security's S1, S3
and S4, and the two CI-driven changes. Ran one file at a time through db-lock: `workspace-mode.test.ts` 27/27,
`pilot-history-gate.test.ts` 29/29.

## Round 1 findings

1. Blocker (empty header values skip the binding): **fixed.** `scripts/gate-check.sh` `ws_gate_file` checks every
   present field against its pattern (`WS_APP_RE`, `^[1-9][0-9]{0,9}$`, 40 hex, `WS_CUSTOMER_RE`) and then its binding,
   with no `-z` guard. The W2.1 table has the four empty values, an all-empty header and wrong-shape values.
2. Timeout leaves children running: **fixed.** `ws_timeout` starts the command in its own process group (`set -m` while
   it starts, the caller's `-m` restored) and kills the group; the test checks the grandchild `sleep` is gone and that
   no "Terminated" line is printed. On Git Bash a native `node.exe` may not get a group; the `kill "$pid"` fallback
   still applies.
3. B3 on customer workflows: **fixed.** It is in `templates/workspace/README.md`.
4. Misleading "no tasks/" message: **fixed** in board.sh and lessons.sh.
5. Test lock location: **fixed** in the verify.sh header.

## Security S1, S3, S4

- S1: `ws_recheck` compares the title and body byte for byte (`cmp -s pr-text1 pr-text2`) after the head. Tested
  with an edited body and an edited title.
- S3: both `for f in $CHANGED` loops are now line reads from a heredoc, so no globbing or space splitting. The `sr?/e.ts`
  test covers workspace and single-repo mode. The db2ec00 no-flag comparison still passes.
- S4: `gh api` runs under `ws_timeout` with `GH_API_TIMEOUT` (1-3600, default 60); a bad value FAILs. Tested.

## CI-driven changes

- **AC34 (separate process):** verify.sh, board.sh and lessons.sh run `bash scripts/lib/workspace.sh <command>`; I
  found no `.` or `source` in them. verify reads `setup`'s output as data. It drops lines 1-4, then applies only
  `unset GIT_[A-Z0-9_]+` or `export GIT_[A-Z0-9_]+=...` lines that match the regex, and never `eval`s. The values are
  the lib's fixed constants. The `setup` command refuses newlines in the three paths, so the line protocol can't be
  shifted. verify's `git()` is now `command git -C "$WS_APP"` and gets the W1.9 settings from the exported
  `GIT_CONFIG_COUNT`, `GIT_NO_REPLACE_OBJECTS` and `GIT_CONFIG_NOSYSTEM`. That is the same protection, and it also
  reaches db-lock's and gitleaks' git. gate-check still sources the lib, which is fine: AC34 is verify only, and W2.6
  binds the lib to a clean origin/main.
- **`undo6a2` (pilot-history-gate):** the comparison with 2ba244c is an exact ordered list. Removing a marked line
  that replaced or edited an original line leaves the original missing, and the test fails. Edits to existing
  single-repo lines can't be masked. Only *added* lines can: anything inside the `>>>`/`<<<` block, and up to 12
  marked lines (9 exist). See should-fix 1 and 2.

## Should-fix (not blocking)

1. **`scripts/gate-check.sh:216-226` (devops-cicd): the block consumes the single-repo arguments.** Whenever
   `" $* "` contains ` --pr `, ` --app ` or ` --workspace `, even as a value, the block's loop `shift`s every argument
   away. If no workspace flag was counted, WS_MODE stays 0 and the restored single-repo loop sees nothing.
   Reproduced: `gate-check.sh --base main --head HEAD --branch --pr` runs with `BASE=origin/main`, `HEAD_REF=HEAD`
   and the branch from the environment. `refs/heads/--pr` is a valid ref (`git check-ref-format` = 0), and gate.yml
   passes the PR's head ref as `--branch`. It fails closed today ("branch '--pr' doesn't match <type>/<id>-<name>",
   the same as db2ec00). Still, a single-repo run silently drops `--head`, which is outside AC3's "nothing changes",
   and the text test can't see it. Fix: parse a copy (e.g. `for` over `"$@"` by index), or detect workspace mode only
   from flag positions, and leave `$@` alone unless WS_MODE=1. Add a no-flag comparison row for `--branch --pr`.
2. **`tests/integration/pilot-history-gate.test.ts` `undo6a2` (qa-test):** pin the marked lines exactly. Use the list of
   the 9 strings, or require each one to be `[ "$WS_MODE" = 1 ] && ...`, the `if [ "$WS_MODE" = 0 ]; then`/`fi`
   pair, or inside the guarded `if [ "$WS_MODE" = 1 ]` at 890-892. Don't use `<= 12`. Today a new line such as
   `BASE=x  # 6a-2 workspace mode` in single-repo code would pass that test. The behavioural db2ec00 comparison in
   `workspace-mode.test.ts` is the backstop, but it covers only a few runs.

## Nits

3. `ws_timeout`'s `set -m` in a shell without a terminal works here and in CI. If Git Bash prints job-control noise,
   it goes to the caller's stderr, not to `<out>`. Worth one manual run on Halit's machine.

## Round 3: head `709bdef`

Commits since round 2 (`8435194`): `ce174f9` (security's threat-model edit) and `709bdef`. Re-ran one file at a time
through db-lock: `pilot-history-gate.test.ts` 29/29 and `workspace-mode.test.ts` 27/27.

- **Should-fix 1: fixed.** gate-check now checks for `--workspace`, `--app` and `--pr` only in flag positions. It
  reads a copy of the arguments in pairs, the same way the single-repo loop does, and leaves `$@` alone unless one of
  those flags is found. Reproduced: `--base main --head HEAD --branch --pr` now sets `BASE=main` and stays in
  single-repo mode. The new W4.1 check covers this case.
- **Should-fix 2: fixed.** `undo6a2` now pins the 9 marked lines by exact text, in order. A new or edited marked line
  fails the test. Edits to existing single-repo lines were already caught by the ordered comparison.
- No new findings. Nit 3 (job-control noise on Git Bash) stays as a manual check.
