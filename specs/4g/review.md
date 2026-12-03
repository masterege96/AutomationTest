Result: APPROVE

# Task 4g code review: local test lock, per-run log dir, stack-origin check, runner guards

- **Reviewer:** code-reviewer, fresh context, 2026-12-03. Round 1.
- **Reviewed:** `git diff origin/main...HEAD` (base `5e78b8a`, head `77d674d`; the security gate commit `abfde74`
  only adds `specs/4g/security-gate.md`, `Result: PASS`). Read `roles/code-reviewer.md`, `ORCHESTRATOR.md` 3/3a/8,
  `tasks/4g/TASK_BRIEF.md` (AC1-AC43, Definitions, Q1-Q5, every Handoff), `specs/4g/threat-model.md`,
  `specs/4g/security-gate.md`, `tasks/decisions/2026-12-03-4g-shared-stack-with-lock.md` and `tasks/4g/lessons.md`.
- **Ran (once, under the lock):** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts
  tests/integration/verify-fixes.test.ts`: 2 files, **253 passed**, 48 s, exit 0. Afterwards the repo's lock dir was
  gone and no `qa4g-*` temp dir or test process was left. I also ran one scratch reproduction in a throwaway repo,
  described under S1. No Docker, network or production was used. No code was edited.
- **CI:** not visible from this checkout. The orchestrator must confirm `verify`, `db-check` and `secrets` are green on the PR
  head before merge. A review does not replace red or missing checks.

## Scope

All changed paths are allowed:

- `scripts/db-lock.sh`, `scripts/verify.sh` and `vitest.config.ts` are devops-cicd's paths.
- `tests/integration/**` and `playwright.config.ts` are qa-test's.
- `specs/4g/threat-model.md` is security's (Design).
- `specs/4g/security-gate.md` and `specs/4g/review.md` are the gate files.
- The rest is `tasks/**`: the 4g brief and lessons, the 4fa/4fb State rows (AC28) and the decision file. The decision
  file counts as code for the merge gate, which is fine because it predates both gates.

No `package.json`, lockfile, `supabase/config.toml` or `.github/**` change (AC27). The two config guards are only the
AC22/AC23 block, added before the existing config. `scripts/**` is protected, so the PR needs the person's
`framework-change-approved` label after the last push that touched it (AC29).

## AC walk-through (summary)

- **A. Lock, AC1-AC12:** `mkdir` is the atomic take. The record is written to a temp file and then `mv`'d. Release
  compares the token hash (AC7). The wait loop sleeps 1 s and also has a wall-clock bound. Nesting goes through
  `holding` and then `exec`. A non-holding token gets a fresh token (AC30). Both scripts are covered by tests,
  including the negative controls that qa-test lists. One race, described in S1, breaks AC3 in a narrow window.
- **B. verify.sh, AC13-AC15:** the log dir is created first, then verify.sh `exec`s `db-lock.sh run --verify`. The
  busy, symlink and record-failure paths end in one `verify.sh: FAIL ...` line with exit 1. Per-run logs are 0600 in a
  0700 `mktemp -d` dir, and no fixed path is written.
- **CI:** ci.yml starts the stack before verify.sh, and a fresh runner has no origin record, so `stack-origin` returns
  `none`. With `IN_CI=1` verify.sh then prints the informational CI line and does not restart (AC21). Together with
  the lock line, these are the only new lines. They come from `echo`, not `ok`/`bad`/`skip`, so the PASS/FAIL/SKIP
  counts don't change. The "AC15" test compares the check lines with a fixed list. `--no-db` under CI prints no WARN
  when there is no record.
- **CI test processes:** `npm run test` and `npm run test:e2e` inherit verify.sh's `DB_LOCK_TOKEN`, and the guards
  find `.git` from the checkout's cwd. Nothing else in `.github/workflows/*`, `package.json` or `scripts/*` runs
  Vitest or Playwright: `ci.yml` only runs `playwright install`, and `db-check`, `drift.yml` and `gate.yml` don't load
  either config. No test file outside `db-lock.test.ts` spawns Vitest or Playwright.
- **C. Stack origin, AC16-AC21:** the origin check never calls `status -o env` (AC36). A restart is exactly `stop`
  (no `--no-backup`) then `start`, and the stub test shows both run under the lock (AC39). `run` and `--no-db` only
  warn.
- **D. Guards, AC22-AC23:** the guard is checked before Playwright's env-var check and reads no env var but
  `DB_LOCK_TOKEN`. It parses `.git`, `gitdir:` and `commondir` itself, with no git call, so `GIT_DIR` can't move the
  lock (AC31). A symlinked lock dir or holder never counts as held.
- **E. Docs and portability, AC24-AC27:** the header and usage contain every item AC24 and AC42 ask for. There is no
  `flock`, `setsid` or `/proc`. GNU `stat`/`date` calls have BSD fallbacks. The tests call Git Bash explicitly.
  `verify-fixes.test.ts` moved from the shared `/tmp/verify-*.log` files to the run's own log dir, and its AC6
  assertion is now stronger: the log dir must be printed, sit inside the run's TMPDIR and hold the only
  `verify-build.log`.
- **G. Security, AC30-AC43:** I agree with the security gate (PASS, F1-F5). There is nothing to add as a blocker.

## Portability to Git Bash (reviewed by reading; AC26 is the live proof)

- **PIDs:** the record's `pid` is the MSYS `$$` of `db-lock.sh`. verify.sh `exec`s into it, which keeps the PID on
  MSYS. `kill -0` and the `ps -p` fallback both work on MSYS PIDs.
- **Descendants:** `descendants` falls back to MSYS `ps` columns (a leading status letter is skipped). Native
  `node.exe` grandchildren don't show in the MSYS process tree, so on Windows a Ctrl+C or SIGTERM may orphan Vitest
  workers or Playwright's `next start`. This is residual R4. AC26's Ctrl+C check should also confirm that no `node.exe`
  is left and that port 3000 is free.
- **Paths:** `mktemp`, `mktemp -d`, `uname -n/-s/-r`, `od`, `sha256sum`, `stat -c` and `date -d` exist in Git Bash.
  Every path is quoted, so spaces are safe. `canon_dir` uses `cygpath -u` and lower-cases only on Windows.
  `git worktree list` prints `C:/...` paths, and those also go through `cygpath`.

## Findings

| # | File:line | Severity | Finding | Owner |
|---|-----------|----------|---------|-------|
| S1 | `scripts/db-lock.sh:317` | should-fix | **A waiting job can exit 1 when the holder releases at the wrong moment (breaks AC3 in a narrow window).** In `try_take`, when `mkdir "$LOCK"` fails and the lock is already gone by the next line, `[ -d "$LOCK" ] \|\| fatal "could not create the local test lock at $LOCK"` exits 1. It should retry. Reproduced in a scratch repo: a `mkdir` wrapper first on `PATH` returned the real failure only after the holder had released. The waiting job (`DB_LOCK_WAIT_SECONDS=10`) printed `could not create the local test lock at .../.git/local-test-lock` and exited 1, where AC3 expects it to take the lock and run `<cmd>`. Under verify.sh this shows up as `verify.sh: FAIL could not take the local test lock`. The failure is safe (`<cmd>` never runs twice) and rare: in normal runs the window is about a millisecond per release, and I couldn't trigger it without the wrapper. It can also make the "AC33 W=20" test flaky on a busy runner. **Fix:** when `mkdir` fails and `$LOCK` doesn't exist, retry `mkdir` once (`continue` the loop, or `return 1` so `acquire` tries again). Call `fatal` only when `mkdir` fails twice and nothing is at the path (permissions). A test can use the same gate-style `mkdir` wrapper qa-test already has. | devops-cicd |
| S2 | `tests/integration/db-lock.test.ts:377` (`fakeLock`), `:680`, `:825`, `:1070`, `:1612` | should-fix (check during AC26) | **The Windows run may fail because of PID assumptions in the tests.** `fakeLock`'s default "live holder" is `process.pid`, which is node's Windows PID. The AC2 test expects the record's PID (the MSYS `$$` of `db-lock.sh`) to equal `child.pid` (the Windows PID of `bash.exe`). On Git Bash, `kill -0` and `ps -p` work on MSYS PIDs. Unless the MSYS PID equals the Windows PID, `node.exe` can look dead (the fake lock would be removed as stale) and the PID comparisons would fail. Affected tests: AC4 W=0, AC11/AC30, AC12, AC20 busy, AC31, AC10, AC13/AC43 and AC2. Run AC26 first. If these fail there, use the MSYS PID of a live bash holder (`hold()`, or a bash child that prints `$$`) as the live PID, and compare the PID the script records. The script itself is fine: it only ever records and checks MSYS PIDs. Linux CI is not affected. | qa-test |
| N1 | `scripts/db-lock.sh:308-313`, `:355-365` | nit | If a signal arrives between `mkdir "$LOCK"` and the `mv` of the holder record, `release()` finds no record. It then prints "the local test lock was replaced by another job while this one ran; left it in place" and leaves an empty lock dir, which becomes stale after 60 s. The window is tiny and the lock heals itself, but the message is misleading. Possible fix: while `OWN=1` and no record has been written yet, remove the lock dir. | devops-cicd |
| N2 | `scripts/db-lock.sh:270-302` (interpretation 7) | nit | "AC33 holds" is not fully airtight once a breaker is older than 60 s. Two jobs can then hold the breaker together, and job B can `rm -rf` a lock that job A just re-created, in the gap between B's re-read and B's `rm`. This needs a crashed breaker plus exact timing. I accept it, as security's F3 does. Worth one line in the header's "can't catch" list, or the F1 follow-up could take it. | devops-cicd (follow-up) |
| N3 | `scripts/verify.sh:52-63` | nit | The log dir is created before the lock is taken, so every busy (or bad-wait) run leaves an empty `verify.XXXXXXXXXX` dir under TMPDIR. This is within Q5 ("kept"), but the dirs are noise. Possible fix: create the dir after the lock is taken, inside the re-run. | devops-cicd |
| N4 | `scripts/verify.sh:54-55` | nit | When a run already holds the lock, verify.sh accepts `--log-dir` for any existing, non-symlink dir the user owns. Run as root (as in this container), `--log-dir /tmp` passes `-O`, and verify.sh would write `verify-*.log` straight into `/tmp`. Only a holder can do this, and the header marks the flag as internal. Possible fix: also require the name to match `verify.*` under `${TMPDIR:-/tmp}`, or require mode 0700. | devops-cicd |
| N5 | `scripts/verify.sh:44`, `:54` | nit | verify.sh now FAILs outside a git repository ("could not take the local test lock"). Before, it fell back to `pwd`. That's intended (the lock lives in the git dir), but the `\|\| pwd` fallback on line 44 is now dead. | devops-cicd |
| N6 | `PROJECT_CONTEXT.md:38-39` (not in this PR) | nit | `PROJECT_CONTEXT.md` still lists plain `npm test` / `npm run test:e2e`, which the AC22/AC23 guards now refuse outside `db-lock.sh run`. IDE test runners (for example the VS Code Vitest extension) will hit the same guard, which is Q4's default and intended. The brief puts doc and role wording in the later framework PR (Out of scope). Make sure that PR updates `PROJECT_CONTEXT.md` too, and that the orchestrator's after-merge notice to builders covers it. | orchestrator (framework PR) |

## devops-cicd's interpretations

| # | Verdict |
|---|---------|
| 1 | Accepted: the extra subcommands and verify.sh `--log-dir`. None of them skips the lock. `record-origin` needs the lock; `held`, `stack-origin` and `origin-warn` only read. See N4 for one tightening. |
| 2 | Accepted: verify.sh `exec`s `db-lock.sh run --verify`, and holding is proven only by the token. |
| 3 | Accepted: a 256-bit token, and the age is appended after `; `, so the Definitions busy line stays a prefix. |
| 4 | Accepted. Treating an unparseable `holder` as malformed (held) is stricter than the brief, which is the safe direction. |
| 5 | Accepted: an absolute path and an existing `config.toml` are required. `unknown` (malformed record) is never treated as the CI exception. |
| 6 | Accepted, and L4g.1 is right. AC24 asks for the text "npx supabase db reset", while AC39's static grep forbids `db reset` anywhere in `db-lock.sh`, comments included, so the two ACs conflict as written. The new wording keeps all three cases ("start, stop or a database reset") and the meaning. L4g.1 stays open until product-spec and security add the suggested checklist line; that change is outside this PR's scope. |
| 7 | Accepted with nit N2. |
| 8 | Accepted. Reading `.git` / `gitdir:` / `commondir` gives the same dir as `git rev-parse --git-common-dir` for plain repos, linked worktrees and submodules, and no env var but `DB_LOCK_TOKEN` is read. The two guard copies are identical apart from the message. That duplication is acceptable because the configs can't share a module without a new file outside the allowed paths. |

## Test quality

- **Strengths:**
  - Real scripts run in temp repos with stub `supabase`, `npm` and `mkdir`.
  - Spawned envs drop `CI`, `GITHUB_*`, `GIT_*` and `DB_LOCK_*`.
  - There are no fixed sleeps: every wait is on a file or an exit.
  - The timing tests (AC2: 2-10 s; AC41: >= 9.5 s, < 60 s) run in a sequential block with wide bounds. AC42 counts
    `mkdir` attempts (2-5).
  - Every child process is killed and every temp dir and gate file is removed in `afterAll`. I confirmed that nothing
    was left behind.
  - qa-test's mutation list is a real negative-control set. The AC5 and AC33 W=0 tests wait for the winner's `<cmd>`
    to start, which avoids the race qa-test hit while writing them.
- **Flakiness:**
  - The only real risk I see is S1, through the AC33 W=20 test.
  - `deadPid()` treats EPERM as dead. A PID near 999999 owned by another user would make a "stale" fixture look alive
    to the script. That's very unlikely: no change needed.
- **Missing coverage:** AC26 covers the Windows behaviour by hand, and S2 is the item to watch there.

## Result

APPROVE. There is no blocker. The script and verify.sh do what the brief asks; scope, CI behaviour and the guards
check out; and the touched tests pass. Under `roles/code-reviewer.md` "Done when", S1 and S2 must be resolved or
accepted in writing before the task moves to DONE:

- **S1:** fix it in this PR if a code change is needed anyway (for example after AC26). Otherwise the orchestrator
  accepts it in writing with a follow-up task id.
- **S2:** the AC26 run settles it.

Any code change re-runs both gates, each in its own commit, and needs the person to re-apply the label if it touches
`scripts/**`.
