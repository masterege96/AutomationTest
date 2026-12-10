Result: APPROVE
## Review: follow-up (1ac3abb, branch fix/6c-followup)

Date: 2026-12-10. Scope: `git diff origin/main..HEAD`. The change does what the brief's follow-up entry says; the
dispatcher rules match the README table; the carried items are fixed and tested. No blocking finding.

### Findings

- **Correctness, fine:** `modelFor` (build by Size, gates by numstat of `mb..head`, Model row wins, tier recovered
  for a named model); `diffSize` (binary forces default); `usd()` only in output, metrics keep full precision and
  `metricsProblem` checks schema 2 and the per-step `model`; `step()` resets `ctx.stepModel` so non-engine steps
  record null; `revokeAll` chains on the in-flight call; `releaseLock` only removes this run's line; second signal
  releases the lock; `SIGNAL_CODE` drives both the handlers and the exit codes.
- **Minor 1 (same as security L-1):** "small diff" counts lines, not bytes: a one-line 300 KB file is small. A
  byte cap on the patch would match the README's intent ("a one-file fix").
- **Minor 2 (same as security L-2):** `prTextProblem` now passes `/deny.txt`, `C:\ws\deny.txt`, `file:specs/6c/x.md`,
  `path=tasks/6c/notes`; the N-1 test only covers the intended negatives. Add `:`/`=` to the start set and a
  test for these.
- **Nit:** the `Size`/`Model` row match is anywhere in the brief, so an unrelated table with a `| Size | ... |` row
  stops the run. Strict by design and the message names the row; fine.
- **Nit:** the brief's M-1 bullet now reads "25.0.4+ [25.0.5+ since the follow-up, M-1b]"; correct but awkward.
- **README accuracy:** the model table, the Model/Size rules ("stops the run at `workspace`, before anything is
  cloned": parseBrief and modelRowProblem run in the `workspace` step, before `clone`), the 25.0.5 floor, the
  second Ctrl+C text and runs/README (full-precision cost, model) all match the code.
- **Tests really fail on mutations:** checked two myself (removeIfSame without link back -> L-6 test fails;
  modelRowProblem allowing anything -> parseBrief Size/Model test fails); the builder's S-1/L-7/N-5 mutations are
  plausible from the tests read (slow DELETE, `killWhen` with `again`/`group`, no PR POST asserted).

### What I ran

- Read the full diff.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task-isolation.test.ts`: 37 passed.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task.test.ts`: 33 passed.
- `npx eslint` on runner.mjs, claude.mjs, run-task*.ts, gate-app-fixture.ts: clean.
- The two mutations above, restored (`git status` clean for scripts/).

## Earlier reviews

Result: APPROVE
## Review round 2 (39290cc, branch feat/6c-runner, slice 6c-1)

Reviewer: code review, round 2. Scope: the fix commit 39290cc on top of f07e1c7 (`scripts/lib/runner.mjs`,
`templates/workspace/README.md`, `tests/integration/run-task*.ts`, `tasks/6c/TASK_BRIEF.md`).

### Round-1 items

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 (must) | `GIT_CONFIG_NOSYSTEM` on network git calls breaks Git Credential Manager | **Fixed, tested** | `gitEnv(extra, net)` (runner.mjs:133) drops it for `net: true`. Both clones, `ls-remote` x2, the app push, the workspace push and fetch, and the report fetch pass `net: true`. Local calls keep it. Test "network git calls ... keep the system gitconfig" checks every clone/ls-remote/fetch/push and both commit-trees. Mutation (always set NOSYSTEM): the test fails. |
| 2 (must) | PR body is `## Summary` or the title only, never `## Why`; U5 test | **Fixed, tested** | `parseBrief` reads only `section("Summary")` (runner.mjs:554). `prTextProblem()` (runner.mjs:562) stops the run at `workspace`, before the app clone or a token. Test "U5: the brief's Summary is the PR body ... ## Why is never sent" checks Summary as the body and a Why-only brief giving the title only. The U5 names test covers 5 cases plus 2 unit checks. Mutation (restore the `|| section("Why")` fallback): the test fails. |
| 3 (should) | Untested mount checks | **Fixed, tested** | Isolation test "I1-I3, L-1" covers `/work` from another source at the same count. `checkMounts` is exported and unit-tested with another run's folder and the run folder itself. |
| 4 (should) | setup / `--list-scratch` errors labelled preflight | **Fixed, tested** | runner.mjs:1332 labels by `argv[2]`. Isolation test "setup and --list-scratch failures name their own command". |
| 5 (should) | Ctrl+C leaves lock/container/token/metrics | **Fixed for SIGTERM/SIGINT to the runner. A token race is left, see S-1** | `onSignal` (runner.mjs:1171). Containers carry `gate-runner.pid`, and `removeLeftovers()` plus stale-lock removal run at preflight. Tests: SIGTERM during build, SIGTERM with a live token, killed-run containers, S3 stale lock. Mutation (handler does not revoke): the test fails. |
| 6 (should) | `author.*`/`committer.*` override identity | **Fixed, tested** | `IDENTITY` is used on both commit-trees. The U2 test adds `[author]`/`[committer]` to `~/.gitconfig` and checks both commits. Mutation (drop `author.*`): the test fails. |
| 7 (should) | report paths not `fwd()`-wrapped | **Fixed** | runner.mjs:1205-1206. This is Windows-only, so it has no test on Linux. The diff is correct. |
| nits | duplicate token minting, `&&` in the scan, no-op try/catch | **Fixed** | `mintPushToken()` is the one copy. The other two are removed. |

The security-gate items in the same commit look right on reading: M-1 version floor, L-1 inspect fields, L-3
`noRewrite`, L-4 reserved names, and token BOM/CRLF. Each has a test.

Pre-push SHA-to-branch swap: I checked by hand with git 2.43 that pushing `<sha>:refs/heads/x` gives the hook
`<sha> <sha> refs/heads/x <old>`. The `sed` swaps only a line whose local ref and local SHA both equal `RUNNER_HEAD`.
`leak-check --pre-push` still requires exactly one line, local and remote ref = the task branch, and local SHA = the
scanned head. Branch names are limited to `[a-z0-9/-]` (runner.mjs:530), so they are safe in the sed replacement.
Mutation (hook back to `cat`): the U3/L-3 run fails at push. The exact-SHA push goes to `ctx.url` with the
`noRewrite` identity rules, and the L-3 unit test shows a person's prefix `insteadOf`/`pushInsteadOf` loses.

### New findings

No must-fix.

**S-1 (should-fix; fix in this slice if cheap, otherwise in 6c-2): a signal while the main path is already revoking
loses the revocation.** `revokeAll` (runner.mjs:1189) pops a token *before* awaiting its DELETE. A real Ctrl+C in a
POSIX terminal sends SIGINT to the whole process group, which kills the `git push` child. The main path then reaches
`catch` and calls `revokeAll`, which pops the token and awaits the DELETE. Then `onSignal` runs, finds
`ctx.tokens` empty, and calls `process.exit` while the DELETE is still in flight. The same happens when a signal lands
during the normal revoke in the `pr` step.

I reproduced it with a throwaway test: SIGINT to the process group while `GATE_TEST_PUSH_SLEEP` holds the push, plus
500 ms of simulated network latency in `revokeAll`. The result was exit 130 and `push: stopped by SIGINT`, with
**deletes 0 and the token not revoked**. Lock and metrics were fine. Without the latency the local fake API answered
in time, which is why the suite does not see it.

Impact is low: the token was never written anywhere and expires within the hour. But the README (README.md:105) and
the U4 claim say Ctrl+C revokes it. Fix: keep an in-flight revoke promise on `ctx`, for example
`ctx.revoking = revokeAll(ctx)`, and have `onSignal` await that before it exits. Or pop only after the DELETE settles.
Add the group-SIGINT test with a slow DELETE.

**N-1 (nit): `prTextProblem` false positives on ordinary app routes.** "Fixes GET /api/tasks/42 returning 404.",
"The runs/2 page now loads." and "See https://example.com/tasks/7" all stop the run, because `/` is allowed before
`tasks/` (runner.mjs:564). "Deny.txt-like lists" stops it too. This fails closed, early, with a clear line, so it is
only friction. Consider requiring a start of text, whitespace or a backtick before `specs|tasks|runs`. Normal
summaries pass: "Adds a CSV export of invoices", "Users can now edit tasks.", "Supports specs/v2 schema" and
"Adds 3 tasks/day limit" were all accepted.

**N-2 (nit): workspace name from a local-path origin.** `wsName` (runner.mjs:851) is the last path segment, so a
workspace whose origin is `/home/p/work` makes any Summary containing the word "work" fail. Origins are expected to
be `ws-<customer>` on GitHub, so this is rare.

**N-3 (nit): stale-lock removal is check-then-remove.** Two runs for the same customer that start together after a
crash can both read the dead PID. B's `rmSync` can then remove the fresh lock A just created (runner.mjs:804), and
both proceed. This is rare on one PC. A rename-based takeover, or re-reading the PID just before removal, would close it.

**N-4 (nit): closing the window.** SIGHUP is not handled, so closing a terminal on POSIX skips the handler. The
next preflight cleans the lock and container. No metrics are written for that run, and the token is left to expire.
Add `SIGHUP` beside SIGINT/SIGTERM (runner.mjs:1322), or soften the README sentence.

**N-5 (nit): the `ctx.stopping` guards are not pinned by a test.** Removing `ctx.stopping = true` from `onSignal`
still passes "SIGTERM while the engine runs", because the handler wins the race to `process.exit`. Optional:
assert that nothing past the interrupted step runs (for example no `security` container after a signal in build).

### What I ran

- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task.test.ts`: 26 passed.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/run-task-isolation.test.ts`: 34 passed.
- `npx eslint scripts/lib/runner.mjs tests/integration/run-task*.ts`: clean.
- Mutations, each restored afterwards. These failed their test: pre-push hook `sed` changed to `cat`, NOSYSTEM always
  set, `author.*` dropped from `IDENTITY`, handler revoke removed, `## Why` fallback restored. This one still passed:
  `ctx.stopping = true` removed (N-5).
- Throwaway probe test (deleted) for a group SIGINT during push. It passed with the local fake API and lost the
  revoke with 500 ms of DELETE latency (S-1).
- `prTextProblem` on 9 sample summaries (N-1, N-2), and a hand check of git's pre-push stdin for a SHA refspec.
- Working tree left clean apart from this file.
