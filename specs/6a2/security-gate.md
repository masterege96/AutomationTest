Result: PASS

# Security gate, task 6a slice 6a-2 (task id `6a2`, PR 52), round 3

## Round 3: head `709bdef`

The current head is `709bdef`. Round 2 below gated `8435194`; my round 2 threat-model edit is committed as `ce174f9`.
`ce174f9..709bdef` fixes the reviewer's two should-fixes:

- **gate-check finds `--workspace`, `--app` and `--pr` only in flag positions.** It scans a copy of the arguments in
  pairs, the same way the single-repo loop reads them. Before this, `--branch --pr` (a flag *value* of `--pr`)
  switched to workspace mode and swallowed `--head`. Now:
  - a workspace flag given as a value leaves single-repo mode with every argument kept;
  - a real workspace flag still enters workspace mode;
  - a flag value starting with `-`, or a flag with no value, still exits 2.

  Nothing weakens: both loops read the arguments in the same pairs, so they can't disagree. Tested in
  `workspace-mode.test.ts` (three value-position cases plus `--branch --pr`).
- **pilot-history-gate pins the 9 marked lines by their exact text, in order.** This closes my round 2 residual
  (Low): a new marked line now fails the test until it is reviewed.

`workspace-mode.test.ts` at `709bdef`, run through `db-lock.sh`: 27/27 pass. The rest of round 2 stands for `709bdef`.

# Round 2

Slice 6a-1 (PR 51) passed at round 3a, head `39c80cd` (`specs/6a/security-gate.md`).

Head gated: `8435194` (branch `feat/6a2-cross-repo`). Round 1 gated `58383b2` and passed with four Low findings. This
round reviews `58383b2..8435194` and re-checks the round 1 rows. Reviewer: security, 2026-12-07. Threat model:
`specs/6a/threat-model.md`. Nothing committed, pushed or commented.

## Evidence run

- Tests, one file at a time through `bash scripts/db-lock.sh run -- npx vitest run <file>`:
  - `tests/integration/workspace-mode.test.ts`: 27/27 pass;
  - `tests/integration/pilot-history-gate.test.ts`: 29/29 pass;
  - `tests/integration/verify-fixes.test.ts`: 123/123 pass;
  - `tests/integration/leak-check.test.ts`: 35/35 pass (round 1; `leak-check.mjs` is unchanged since).
- Hand probes on an export of `8435194` with a sample workspace, app and fake `gh`:
  - the happy path PASSes;
  - the app's config is poisoned: an `include.path` to a file setting `core.fsmonitor`, `filter.x.clean/process` and
    `diff.x.textconv`, plus `.git/info/attributes` `* filter=x diff=x` and a dirty tracked file. gate-check, verify,
    board and lessons ran, and no marker file was created. verify now gets its safe git settings from the
    `GIT_CONFIG_*` env only, so this probe re-checks that path;
  - `PR: ` with an empty value FAILs ("PR is not a PR number").
- Not run here: `shellcheck` and `gitleaks` (neither is installed; CI runs both). `npm audit`, Supabase advisors and
  RLS are N/A: no dependency, DB, route or env change.

## Rows

All rows from round 1 still pass at `8435194`. The changes in this round, row by row:

| Row | Change in round 2 | Test | Result |
|-----|-------------------|------|--------|
| W2.1 | Each header field present is checked for shape first (`WS_APP_RE`, `^[1-9][0-9]{0,9}$`, 40 hex, `WS_CUSTOMER_RE`), then for its binding. Empty values FAIL (review must-fix). | W2.1 test (extended) + probe | pass |
| W2.2 | `ws_recheck`: the head is unchanged and `cmp -s pr-text1 pr-text2` (round 1 finding 1) | "W2.2 ... the PR's title or body changed" | pass |
| W2.7 | `gh` runs under `ws_timeout` with `GH_API_TIMEOUT` (1-3600, default 60); a malformed value FAILs (round 1 finding 4) | W2.7 test, `GH_API_TIMEOUT: "1"` / `"x"` | pass |
| W2.9/W5 | `ws_timeout` starts the command in its own process group (`set -m`) and kills the group on a timeout, so no git child of leak-check or gh outlives it | W2.9/W5 timeout test | pass |
| W4.4 | verify's scope loop and secret-pattern loop read `$CHANGED` line by line (`while IFS= read -r`), with no glob or word split (round 1 finding 3). This applies in single-repo mode too. | "W4.4/S3: a committed path with a glob character (sr?/e.ts) ..." (both modes) | pass |
| W1.9/W4.5 | verify, board and lessons run `scripts/lib/workspace.sh` as a separate process. verify applies its `setup` output line by line: only `unset GIT_[A-Z0-9_]+` and `export GIT_[A-Z0-9_]+=...` lines take effect, there is no `eval`, and the four paths are rejected if they hold a newline. verify's `git()` is `command git -C <app>` with those env settings. | W1.9 test + probe | pass |

## Review of the two structural changes

**gate-check still sources the lib; verify, board and lessons run it as a process.** Accepted. The file sourced is
`$(dirname BASH_SOURCE)/lib/workspace.sh`, from the framework's own `scripts/`. That is the same trust domain as
gate-check itself, never a path from the cwd, the app or the workspace. It is sourced only in workspace mode. W2.6
then checks that `scripts/` (the lib included) is clean at `origin/main`. A modified lib could disable that check, but
so could a modified gate-check: this is the W2.6 honest limit, which the 6c runner closes. Splitting about 15 helpers
that share state into a process interface would add parsing surface with no security gain.

**`undo6a2` in pilot-history-gate.test.ts.** It removes one marked block (exactly one opening and one closing marker,
in order) and at most 12 lines ending in `# 6a-2 workspace mode`. Every other line is compared to the 4cb copy, and
the comparison passes.
- The single-repo argument loop is outside the block, so it is compared.
- I checked all 9 marked lines. Each one is either gated on `"$WS_MODE" = 1`, or is the `if [ "$WS_MODE" = 0 ]`/`fi`
  wrapper around the unchanged single-repo code.
- `WS_MODE=0` is set inside the block, so the environment can't inject it.
- In single-repo mode the block runs only variable assignments, a `case` that matches nothing, function definitions
  and a false `if`. None of its names (`OLD_N`, `WS_*`, `PR_ARG`, `PR_HEAD`, `ws_*`, ...) is read by single-repo
  code, which reads only `PR_CURRENT_BASE`, `PR_CURRENT_LABELS` and `PR_HEAD_PUSHES`.
- The drift.yml condition and the `is_gate=1` line are back to their 4cb text. In workspace mode a marked line clears
  `w` first, so the drift exception can't be reached there.

So `undo6a2` cannot hide a single-repo change today. Residual (Low, review discipline; closed in round 3 by pinning the marked lines): the test cannot prove that a
future marked line, or code inside the block, is inert in single-repo mode. Every later change to the block or to a
marked line needs this same manual check. The W4.1 test ("without the flags ... exactly what main's copies print")
is the runtime backstop.

## Findings

None open in this round. The round 1 findings:

| # | Round 1 (Low) | Status |
|---|---------------|--------|
| 1 | Title and body not re-checked on the second read | Fixed (W2.2) |
| 2 | The PR's base branch is not checked | Moved to 6b (decision 2) |
| 3 | verify's scope loop glob-expands paths | Fixed (W4.4) |
| 4 | `gh` has no time limit | Fixed (W2.7) |

## Decisions (from round 1, unchanged)

1. **W2.8 / B3: confirmed.** All of S14-A and B1-B4 apply to every app workflow, the full B2 scope list included.
   B3 FAILs a customer workflow without `permissions:`. The `gate.yml` and `drift.yml` exemptions are off. 6b
   revisits this once branch protection requires the merge-gate check from the App's own source.
2. **Base branch (S2): moved to 6b.** 6b requires `base.ref` = `base.repo.default_branch`, or the branch the
   merge-gate check protects. It does not block 6a: a leak already on a side branch was disclosed when it was pushed,
   and a PR into main rescans those commits.
3. **Threat-model wording: updated.** Round 1 (commit `6ed71d1`):
   - W3.3: the task-folder rule covers `.md` files only;
   - W2.6: the `checks.local.txt` exception;
   - W4.3: the push URL and `insteadOf` are checked too;
   - W2.7: gate-check never fetches;
   - W1.3: board and lessons report symlinked notes;
   - W2.4: the base branch moves to 6b;
   - the W2 header format.

   This round: W2.2 and W2.7 marked done, and the shape-then-binding rule added to the header format.
4. **verify running app code: owned by 6c, not this slice.** In workspace mode, verify runs the app's `package.json`
   scripts, `npx` binaries and Supabase config. The 6c runner must sandbox that per customer, without the `gh` token
   or other workspaces. Until then workspace mode is pilot-only, on apps the person trusts. gate-check, the binding
   decision, runs no app code. Also for 6c: gate-check trusts the local workspace `main` and the local framework
   `origin/main`, so the runner must gate from a fresh fetch.
   - New note: in workspace mode, verify's local test lock lives in the app clone's git dir. That is a reliability
     point for 6c (one stack, several clones), not a security one.
