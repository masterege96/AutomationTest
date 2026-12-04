# Task 4g: one local test job at a time (lock for the shared local Supabase stack, per-run log dir)

| Field | Value |
|-------|-------|
| State | DONE (PR #30, 491996d) |
| Owner role | devops-cicd (build: `scripts/db-lock.sh`, `scripts/verify.sh`, `vitest.config.ts`); qa-test (tests: `tests/integration/**`, the guard in `playwright.config.ts`) |
| Branch | `feat/4g-local-db-lock` |
| Worktree | `../wt-4g-devops-cicd` (build), `../wt-4g-qa-test` (tests, same branch) |
| Depends on | 4fb (PR #29, merged); base `origin/main` at `5e78b8a` |

## Request

The person, 2026-11-26 (`tasks/decisions/2026-11-26-4h-full-suite-on-ci-only.md`): "full suite runs on github, pc only
runs tests a change touches, one test job at a time, and githubs run must pass before any merge".

`tasks/4/PLAN.md`, "Process change": "add the local test lock / per-run log dir from 4g so a second test job cannot
start." Plan row 4g: "one stack with a lock file that `verify.sh` takes" or per-worktree stacks; **Decision** needed
(Q1).

What went wrong in task 3 (`tasks/3/TASK_BRIEF.md` lines ~390-411, orchestrator notes): all worktrees share one local
stack (`project_id = "AutomationTest"`, ports 55420-55429) and one fixed Playwright port (3000). One builder's
`supabase db reset` wiped the data under another builder's running tests. The stack read its email templates
(`supabase/templates/*.html`, `content_path` in `supabase/config.toml`) from the worktree that started it; that
worktree was later deleted, so sign-in emails lost the 6-digit code until the stack was restarted. Separately,
`verify.sh` writes fixed log paths (`${TMPDIR:-/tmp}/verify-db.log`, `/tmp/verify-<script>.log`), so two runs overwrite
each other's logs (L3, L4d.3).

## Goal

On the person's PC, only one test job that can touch the local stack runs at a time, across every worktree and agent.
A second job waits a bounded time and then stops with "database busy" and the holder's details, instead of resetting
the database under the first. Each `verify.sh` run keeps its logs in its own folder. Before database tests run, the
stack is known to have been started from a checkout that still exists (so its email templates exist). In CI, where each
job has its own runner, all of this is invisible and cannot be switched off.

## Definitions (used by every AC)

- **The script**: `scripts/db-lock.sh` (new, bash). Subcommands: `run -- <command...>`, `status`, `restart-stack`.
  How it is built is devops-cicd's choice within the ACs.
- **The lock**: one per repository, shared by all its worktrees: it lives under the git common directory
  (`git rev-parse --git-common-dir`), never under `TMPDIR` and never in a tracked path. Taking it must be atomic on
  Linux and on Git Bash for Windows (e.g. `mkdir`); `flock` is not used.
- **Holder record**: written inside the lock when it is taken: the SHA-256 of a random token (AC30; never the token), PID, host name, worktree top-level
  path, start time (UTC, ISO 8601), the command (each `NAME=value` word shown as `NAME=***`), and the run's log dir
  (if any). Never environment values.
- **Holding**: a process holds the lock when the SHA-256 of the env var `DB_LOCK_TOKEN` it inherits equals the hash in
  the current holder record (AC30). A token that doesn't match the record counts as not holding.
- **Wait bound**: `DB_LOCK_WAIT_SECONDS`, an integer 0-3600, default 600 (Q3). 0 = don't wait.
- **Busy line**: `database busy: the local test lock is held by pid <pid> on <host> since <time> (<worktree>: <command>)`.
- **Stale lock**: (a) holder host equals this host and the PID is not running, or (b) the lock exists without a
  readable holder record and is older than 60 seconds. A lock from another host is never stale.
- **Stack origin record**: written next to the lock whenever the script or `verify.sh` starts the stack: the worktree
  top-level path that ran `supabase start` and the time.
- **Acceptable origin**: the recorded path is the main checkout (first entry of `git worktree list`) or the current
  worktree, it still exists, and every `content_path` file named in its `supabase/config.toml` exists under it. Paths
  are compared as the same directory (symlinks resolved; on Windows `/c/x` = `C:/x` = `C:\x`, case-insensitive).
- **Exit codes of the script**: the command's own code for `run`; 2 = usage error; 75 = database busy.

## Acceptance criteria

All ACs are tested by Vitest tests under `tests/integration/` that run the real script and `verify.sh` in temporary git
repositories (`fs.mkdtemp`, with `git worktree add` for second worktrees) and a stub `supabase` command first on
`PATH` that records its calls. No test needs Docker, the real stack or the network. Spawned runs remove `CI`,
`GITHUB_ACTIONS` and `DB_LOCK_*` from the environment except where an AC sets them.

### A. The lock

- [ ] **AC1 (free lock):** Given no lock, When `bash scripts/db-lock.sh run -- <cmd>` runs, Then `<cmd>` runs with
  `DB_LOCK_TOKEN` set, `db-lock.sh status` during the run prints `local test lock: held by pid ...` with every holder
  record field except the token hash (AC30), the script exits with `<cmd>`'s exit code (0 and non-zero cases), and after it exits the lock is gone
  and `status` prints `local test lock: free`.
- [ ] **AC2 (second job waits, then busy):** Given the lock is held by a live process and `DB_LOCK_WAIT_SECONDS=2`,
  When a second `run -- <cmd>` starts, Then it prints the busy line once, `<cmd>` never runs, it exits 75 after about
  2 seconds (not before 2, under 10), and the holder's lock and record are unchanged.
- [ ] **AC3 (waits and proceeds):** Given the holder releases within the wait bound, When the second job is waiting,
  Then it takes the lock and runs `<cmd>` (exit code passed through).
- [ ] **AC4 (no wait, bad value):** Given `DB_LOCK_WAIT_SECONDS=0` and a held lock, Then the second job exits 75 at
  once. Given `DB_LOCK_WAIT_SECONDS` is `-1`, `3601`, `abc` or `" 5 "`, Then the script prints
  `usage error: DB_LOCK_WAIT_SECONDS must be a whole number of seconds from 0 to 3600`, runs nothing and exits 2.
- [ ] **AC5 (one winner):** Given five `run` jobs started at the same moment with `DB_LOCK_WAIT_SECONDS=0`, Then
  exactly one runs its command and four exit 75.
- [ ] **AC6 (release on every exit):** Given a held lock, When `<cmd>` fails, or the script gets SIGINT or SIGTERM,
  Then the lock is released (Linux test for the signals; Git Bash checked by hand, AC26).
- [ ] **AC7 (never releases another job's lock):** Given the holder record's token was replaced while `<cmd>` ran,
  When the script exits, Then it leaves that lock in place.
- [ ] **AC8 (stale, same host):** Given a lock whose record names this host and a PID that is not running, When `run`
  starts, Then it prints `removed a stale local test lock (pid <pid> on <host>, <worktree>, since <time>)`, takes the
  lock and runs `<cmd>`. Given a lock with no readable record, it is removed only when older than 60 seconds (test
  sets the mtime explicitly); a younger one is treated as held.
- [ ] **AC9 (other host, never removed):** Given a lock whose record names another host (PID irrelevant), Then it is
  treated as held (busy line, exit 75 after the wait) and is never removed by the script.
- [ ] **AC10 (shared across worktrees, not across repositories):** Given a lock held from worktree 1 of a repository,
  When `run` starts in worktree 2 of the same repository, Then it is busy. When `run` starts in a different repository,
  Then it is not affected.
- [ ] **AC11 (nesting):** Given a job holds the lock, When a command it started calls `run` or `verify.sh` with the
  inherited `DB_LOCK_TOKEN`, Then the inner call proceeds at once, does not write a new holder record and does not
  release the lock when it ends. Given a `DB_LOCK_TOKEN` that doesn't match the record (forged or left over), Then it
  is treated as a second job (busy).
- [ ] **AC12 (no off switch):** Given the lock is held by another live process and `DB_LOCK_WAIT_SECONDS=0`, When
  `verify.sh` runs with `CI=true`, with `--no-db`, or with both, Then each run is busy (AC13). No option or env var
  of the script or `verify.sh` skips the lock (the only knob is the wait bound); a test greps both files for any such
  switch.

### B. verify.sh

- [ ] **AC13 (verify.sh takes the lock first):** Given a free lock, When `bash scripts/verify.sh` runs (any arguments),
  Then it takes the lock before its first check, holds it until its last line, releases it on every exit (pass, fail,
  SIGINT/SIGTERM), and prints `  (local test lock: taken; logs: <dir>)` before the first check. Given a busy lock past
  the wait bound, Then it runs no check (no `[scope]` line, no `npm run`, no `supabase` call), its last line is
  as in AC43 (no host name, no absolute path), and it exits 1.
- [ ] **AC14 (per-run log dir):** Given two `verify.sh` runs one after the other, Then each prints its own new log dir
  under `${TMPDIR:-/tmp}`, the database log and every `npm run <script>` log of that run are inside it, the FAIL tails
  verify.sh prints come from that run's files, and no file is written to the old fixed paths
  `${TMPDIR:-/tmp}/verify-db.log` or `/tmp/verify-<script>.log`. On Linux the dir is mode 0700. The holder record
  names the dir. verify.sh never deletes a log dir (Q5).
- [ ] **AC15 (CI unchanged):** Given `CI=true` and a free lock (one job per runner), When verify.sh runs, Then the
  lock line is informational only: the PASS/FAIL/SKIP counts and the list of check lines are the same as with the lock
  code removed (a fixture run compares the check lines with an expected list), and "skipped, but required in CI" still
  fails as before.

### C. Where the stack was started

- [ ] **AC16 (origin recorded):** Given the stack is not running, When verify.sh (without `--no-db`) or
  `db-lock.sh restart-stack` starts it, Then the stack origin record names the current worktree.
- [ ] **AC17 (acceptable origin, no action):** Given the stack is running and its origin is acceptable, When verify.sh
  runs the `[database]` step, Then it does not stop or start the stack (the stub records no `stop`/`start`) and prints
  `  (local stack started from <path>)`.
- [ ] **AC18 (unacceptable origin, restart under the lock):** Given the stack is running and its origin record names
  another worktree, a path that no longer exists, an origin where a `content_path` template file is missing, or there
  is no record (locally), When verify.sh (without `--no-db`) runs `[database]`, Then while holding the lock it runs
  `supabase stop` (never `--no-backup`), then `supabase start` from the current worktree, records the new origin,
  prints `  (restarted the local stack: it was started from <path | an unknown place>)` and continues with `db reset`.
  A failed start is the existing FAIL "local database could not start" with the log tail. (Default of Q2.)
- [ ] **AC19 (`--no-db` and `run` only warn):** Given an unacceptable origin, When verify.sh runs with `--no-db`, or
  `db-lock.sh run` runs any command, Then nothing is stopped or started, and one line is printed:
  `WARN local stack was started from <path | an unknown place>; restart it with: bash scripts/db-lock.sh restart-stack`.
  The warning is not counted in verify.sh's totals.
- [ ] **AC20 (restart-stack):** Given a free lock (or a held one via AC11 nesting), When `db-lock.sh restart-stack`
  runs, Then it takes the lock, stops and starts the stack from the current worktree, records the origin, releases the
  lock, and exits 0; a failed start exits 1 with the last 20 lines of the CLI output. Given a busy lock, it exits 75
  without calling `supabase`.
- [ ] **AC21 (CI origin):** Given `CI=true`, the stack running and no origin record (ci.yml starts the stack before
  verify.sh), Then verify.sh does not restart it and prints `  (local stack started by the CI workflow in this
  checkout)`. A record that names another path still restarts (AC18).

### D. Test runners refuse to run without the lock

- [ ] **AC22 (Playwright):** Given `DB_LOCK_TOKEN` is unset or doesn't match the holder record, When
  `npx playwright test` loads `playwright.config.ts`, Then it fails before building or starting the web server, with
  `local test lock not held: run it as  bash scripts/db-lock.sh run -- npx playwright test <files>` (checked before the
  existing env-var check). With the lock held (via `run` or verify.sh), it loads as today. Same in CI, where verify.sh
  holds the lock.
- [ ] **AC23 (Vitest):** Same rule and message (with `npx vitest run <files>`) for `vitest.config.ts`. (Default of Q4.)

### E. Docs, portability, no regression

- [ ] **AC24 (usage in the script):** Given the script's header comment and `db-lock.sh` with no or unknown arguments
  (exit 2), Then they state the subcommands, `DB_LOCK_WAIT_SECONDS`, the exit codes, where the lock lives, the stale
  rules, and a "what this can't catch" list: a plain `npx supabase db reset` / `start` / `stop` typed outside the
  script; a second clone of the repository (separate git dir) sharing the same stack; PID reuse on Windows making a
  dead holder look alive (fix: `status` names the lock path; the person removes it by hand).
- [ ] **AC25 (portable bash):** Given the script and the changed `verify.sh`, Then they use no `flock`, `setsid`,
  `/proc` or GNU-only option without a fallback, and pass `bash -n`; all tests pass on Linux CI.
- [x] **AC26 (Git Bash, by hand):** Given the person's Windows PC (Git Bash), Then one agent or the person runs the
  touched tests there once (`bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts`) plus a
  manual Ctrl+C during `run -- sleep 60` (the lock is gone afterwards), and the result is in the Handoff.
- [ ] **AC27 (no regression):** Given the branch, Then every existing `tests/integration/**` test passes on CI;
  `tests/integration/verify-fixes.test.ts` is updated from the fixed `/tmp/verify-<script>.log` paths to the per-run
  dir verify.sh prints (no assertion weakened). `supabase/config.toml`, `package.json`, the lockfile and
  `.github/**` don't change.

### F. Bookkeeping and gates

- [ ] **AC28 (4fa and 4fb closed):** Given this PR's `tasks/**` changes, Then the State row of
  `tasks/4fa/TASK_BRIEF.md` reads `DONE (PR #28, 1ad8e0a)`, that of `tasks/4fb/TASK_BRIEF.md` reads
  `DONE (PR #29, 5e78b8a)`, and `bash scripts/board.sh` shows both as DONE (orchestrator/git-release edit).
- [ ] **AC29 (gates):** security gate PASS and review APPROVE, each in its own commit after the last code change; CI
  (`verify`, `db-check`, `secrets`) green; the person's `framework-change-approved` label, applied after the last push
  that changed `scripts/**` (protected path, AGENT_RULES 18a; agents never add it).

### G. Security (added by security, Design; details in `specs/4g/threat-model.md`)

- [ ] **AC30 (token: random, stored hashed, never shown) (T1):** Given `run` takes the lock, Then the token is at
  least 128 bits from `/dev/urandom` as lowercase hex, the holder record stores only `token_sha256` (never the token),
  and holding means `sha256(DB_LOCK_TOKEN)` equals it (script and both guards). Given `<cmd>` writes `$DB_LOCK_TOKEN`
  to a test file, Then that value appears in no file under the git common dir and in no `status`, busy-line or
  verify.sh output, and two runs get different tokens; the hash is not printed either. Given `DB_LOCK_TOKEN` set to the
  record's `token_sha256` value, or not matching `^[0-9a-f]{32,128}$` (empty, with a newline, `*`), Then it is not
  holding (busy). Given a non-holding inherited `DB_LOCK_TOKEN`, Then `<cmd>` gets the new job's own token, not the
  inherited one. (Amends Definitions "Holder record"/"Holding" and AC1's "every holder record field".)
- [ ] **AC31 (lock location can't be moved) (T5):** Given the lock is held in a repository, When `run`, `status`,
  `restart-stack`, verify.sh or either guard runs there with `GIT_DIR` or `GIT_COMMON_DIR` pointing at another
  repository's git dir or an empty temp dir (each case), Then it uses the same lock (busy; `status` shows the holder)
  and `status` prints the lock's absolute physical path. No env var or option changes the lock or origin record path.
- [ ] **AC32 (stale only with proof) (T2, T14):** Given a record with this host name but a different `uname -s` or
  `uname -r` and a PID that is not running, Then it is another host: busy, never removed. Given a record with a PID not
  matching `^[1-9][0-9]{0,9}$`, a missing field or a duplicate field, Then it is held (never removed) and `status`
  prints `malformed holder record; remove <lock path> by hand if no job is running`. Given a lock with no record whose
  mtime is in the future, Then it is held. Given the record can't be written (devops-cicd's contract for qa-test names how a
  test makes the write fail), Then `<cmd>` never runs, the lock is released and the script
  exits 1. The record is written to a temp file in the lock dir and renamed into place.
- [ ] **AC33 (one stale-lock breaker) (T4):** Given a stale lock (same host, dead PID) and five `run` jobs started at
  the same moment with `DB_LOCK_WAIT_SECONDS=20`, each `<cmd>` appending `start`/`end` times to a shared file, Then
  all five run and no two intervals overlap; with `DB_LOCK_WAIT_SECONDS=0`, exactly one runs and four exit 75. A stale
  lock is removed only while holding a second `mkdir` lock (breaker) and only if the record re-read under it is
  byte-identical to the one judged stale; a breaker older than 60 seconds is stale.
- [ ] **AC34 (records are data, no injection) (T3):** Given `run -- <cmd>` whose words contain a newline followed by
  `pid=1` and `host=<other>`, a CR, `\e]0;x\a`, `$(touch <marker>)` and a backtick command, started from a worktree
  whose path contains a space, `'` and `$(touch <marker2>)`, Then the record has exactly one line per field with
  control characters written as `?`; a second job still sees the real holder (busy while it runs; stale removal uses
  the real PID); `status`, the busy line, verify.sh and both guards create neither marker and print no raw ESC or CR.
  Given `DB_LOCK_WAIT_SECONDS='a[$(touch <marker3>)]'` (exit 2, AC4) or a record `pid=a[$(touch <marker4>)]`
  (malformed, AC32), Then the marker is not created. Static test: `db-lock.sh` and verify.sh contain no `eval`,
  `source` or `.` of a record; the guards call git only with `execFileSync`/`spawnSync` and an argument array.
- [ ] **AC35 (secrets masked in the record) (T6):** Given `run -- env SECRET_X=abc123 tool --password p4ss
  --token=t0k3n --db-url postgres://u:pw9@h/db 'Authorization: Bearer b3arer' true`, Then the record and `status`
  show `SECRET_X=***`, `--password ***`, `--token=***`, `postgres://***@h/db` and `***`, and none of `abc123`, `p4ss`,
  `t0k3n`, `pw9`, `b3arer` appears in any file under the git common dir or any output. Rules: a word with `=` keeps the
  text up to the first `=` then `***`; URL userinfo becomes `***`; a word containing `bearer` or `authorization` (any
  case) becomes `***`; the word after a flag whose name contains `pass`, `token`, `secret`, `key`, `auth` or
  `credential` (any case) becomes `***`. The command field is cut at 300 characters. On Linux the record is mode 0600.
- [ ] **AC36 (stack keys never written or printed) (T7):** Given a stub `supabase` whose `status -o env` prints
  `SERVICE_ROLE_KEY="SENTINEL_SR"` and `JWT_SECRET="SENTINEL_JWT"`, and whose `start` prints
  `service_role key: SENTINEL_START`, When verify.sh (acceptable origin, and AC18 restart), `restart-stack` and `run`
  execute, Then `SENTINEL_SR` and `SENTINEL_JWT` appear in no file (log dir, lock dir, origin record) and no output,
  and `SENTINEL_START` appears in no output of a successful run (only in the run's own log file). The origin check
  never calls `status -o env`.
- [ ] **AC37 (log dir: random, private, no fallback) (T8):** Given a run, Then the log dir is created by `mktemp -d`
  with at least 10 random characters under `${TMPDIR:-/tmp}` and files in it are created with umask 077 (Linux: dir
  0700, files 0600). Given `TMPDIR` names a directory that doesn't exist, Then verify.sh runs no check, its last line
  is `verify.sh: FAIL could not create a log dir`, it exits 1, and nothing is written to any fixed path. Given symlinks
  at `${TMPDIR}/verify-db.log` and `/tmp/verify-test.log` pointing at a sentinel file, Then the sentinel is unchanged.
- [ ] **AC38 (no symlink followed at the lock) (T8):** Given a symlink at the lock path, at the breaker path, or at
  the origin record path (Linux; each pointing at a dir or file holding a sentinel), When `run`, `status`,
  `restart-stack` and verify.sh run, Then the target is not read as a record, not written and not deleted; for the
  lock or breaker path the script prints `the local test lock path is a symlink: <path>; remove it by hand` and exits 1
  (verify.sh: FAIL, no check run); the origin record is replaced via temp file and `mv`, so the symlink itself is
  replaced and the sentinel is unchanged. Static test: every `rm -r` in `db-lock.sh` and in verify.sh's lock code uses
  a `${VAR:?}` path. Git Bash junction and symlink checked by hand in AC26.
- [ ] **AC39 (restarts never destroy data) (T9):** Static test: `db-lock.sh` and verify.sh contain no `--no-backup`,
  `--all`, `--project-id`, `docker volume`, `docker rm`; `db-lock.sh` contains no `db reset`. Stub test: the stub
  records, for every call, whether the lock dir exists; every `db reset`, `stop` and `start` call from verify.sh and
  `restart-stack` happens while it exists; AC18 and AC20 restarts call exactly `stop` then `start` (plus `status`).
- [ ] **AC40 (exit codes and CI kept) (T10):** Given `run -- sh -c 'exit 3'`, Then exit 3; given SIGINT / SIGTERM to
  the script, Then exit 130 / 143 with the lock released; given verify.sh fails a check, Then it exits 1 after
  releasing; given a busy lock past the wait bound, Then verify.sh exits 1 with and without `CI=true` (never 0 or 75).
  Static test: the guard blocks in `playwright.config.ts` and `vitest.config.ts` read no env var except
  `DB_LOCK_TOKEN`; the only `DB_LOCK_` names in the script, verify.sh and both configs are `DB_LOCK_TOKEN` and
  `DB_LOCK_WAIT_SECONDS`.
- [ ] **AC41 (no orphaned job) (T11):** Given `run -- <cmd>` where `<cmd>` traps SIGTERM and writes a marker 1 second
  later before exiting, When the script gets SIGTERM, Then it forwards SIGTERM to `<cmd>`, the lock still exists until
  the marker is written, and `<cmd>` is not running when the lock is gone. Given a `<cmd>` that ignores SIGTERM, Then
  the script sends SIGKILL after 10 seconds, then releases. Linux test; Git Bash by hand (AC26).
- [ ] **AC42 (visible holder, no spin) (T12, T15):** Given a held lock, Then `status` and the busy line show the
  holder's age (seconds or minutes) and `status` the absolute lock path. The wait loop sleeps at least 1 second
  between attempts (review item). AC24's "what this can't catch" list also names "a test runner started with another
  config file (`--config` / `-c`)".
- [ ] **AC43 (pasted summary line holds no host or path) (T13):** Given a busy lock past the wait bound, Then
  verify.sh's last line is `verify.sh: FAIL database busy (held by pid <pid> since <time>, worktree <base name>)` with
  no host name and no absolute path (those stay on the busy line above it); no `PASS`/`FAIL` last line of verify.sh
  contains the log dir path. (Amends AC13's last-line text.)

## Security rows that apply

From `rules/security-baseline.md`. Rows 1, 2, 4-12: N/A (no route, UI, data model, payment, upload or AI). Security
confirms or adds rows in Design.

- [ ] **Row 13 / row 3 (secrets):** `supabase start` output (in the database log) prints local stack keys. Controls
  AC14 (per-run dir, 0700 on Linux, created with `mktemp -d`, never a fixed or predictable path), AC1 / Definitions
  (holder record holds no environment values; `NAME=value` arguments masked). **Abuse tests:** AC14 (a pre-created
  file or symlink at an old fixed log path is not written to or followed); AC1 (a `run -- env SECRET_X=abc123 true`
  record shows `SECRET_X=***`, and `abc123` appears in no `status` output).
- [ ] **Row 14 (production access):** N/A by design: the script only touches the local stack; no production URL,
  ref or token is read. Abuse test: a test greps the script for `supabase.co`, `--linked`, `--db-url`,
  `SUPABASE_ACCESS_TOKEN` (none).
- [ ] **Integrity of the local gate (L11 spirit):** the lock is an accident guard between cooperating agents, not a
  security boundary; a forged `DB_LOCK_TOKEN` must equal the current record to count (AC11), and nothing can switch
  the lock off (AC12). CI is unaffected (AC15, AC21). Security notes that the stale-lock removal must never remove a
  lock from another host (AC9) and must not follow a symlink placed at the lock path.
- **Merge-gate note:** `scripts/**` is a protected path: the PR needs the person's `framework-change-approved` label,
  re-applied after any push that changes a protected file (ORCHESTRATOR.md 3a). `playwright.config.ts`,
  `vitest.config.ts` and `tests/**` are not protected.

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
# devops-cicd (build)
scripts/db-lock.sh          # new
scripts/verify.sh           # lock, per-run log dir, stack-origin check
vitest.config.ts            # AC23 guard only
# qa-test (tests and the Playwright guard)
tests/integration/**
playwright.config.ts        # AC22 guard only
# security (Design)
specs/4g/threat-model.md
```

**Tests the PC runs** (decision 2026-11-26: only the touched tests, one job at a time, the full suite on GitHub CI).
Until this PR is merged the lock doesn't exist, so the orchestrator makes sure no other test job runs on the PC:
`npx vitest run tests/integration/db-lock.test.ts tests/integration/verify-fixes.test.ts`. After merge, the same through
`bash scripts/db-lock.sh run -- ...`.

**Out of scope:**

- Option B, per-worktree stacks (Q1). Also a per-worktree Playwright port.
- `ORCHESTRATOR.md` (section 3 IN_REVIEW row, 3a) and role-contract wording ("verify.sh passes on your branch", "run
  touched tests through `db-lock.sh run`"): the later framework PR from `tasks/4/PLAN.md` "Process change".
- The read-only DB role for drift from plan row 4g: done in 4e.
- `package.json` scripts (no `npm run` wrapper), `supabase/config.toml` (ports and `project_id` stay), `.github/**`
  (ci.yml's `db-check` job calls the CLI directly on its own runner and needs no lock), `scripts/bootstrap-check.sh`.
- The other L4d.3 follow-ups (destructive-scan fail-closed, `.next/server/app` scan); only its fixed-log-path item is
  fixed here (AC14).
- Cleaning up old per-run log dirs (Q5).

## Inputs

- `scripts/verify.sh` at `5e78b8a`: `[database]` starts the stack only when `supabase status` fails, then `db reset`,
  `test db`, `db lint`; logs at `${TMPDIR:-/tmp}/verify-db.log` and `/tmp/verify-<script>.log` (fixed paths).
- `supabase/config.toml`: `project_id = "AutomationTest"`, ports 55420-55429 (L3), `content_path` for
  `[auth.email.template.magic_link]` and `[auth.email.template.confirmation]` (task 3). Templates are read only at
  `supabase start`.
- `playwright.config.ts`: fixed port 3000, `workers: 1`, `reuseExistingServer: false`, builds the app itself.
- `vitest.config.ts`: excludes `tests/e2e/**`.
- `.github/workflows/ci.yml`: `verify` starts the stack, then runs `bash scripts/verify.sh` with `CI=true`; `db-check`
  runs the CLI directly. One job per runner.
- Lessons: `tasks/lessons.md` L2, L3 (one appended DB log, start failure shown); `tasks/4d/lessons.md` L4d.3 (fixed
  `/tmp` paths; "ties in with 4g's lock"); example tests `tests/integration/verify-fixes.test.ts` (Git Bash on Windows
  called explicitly, temp dirs, stub commands on `PATH`).
- No `specs/4g/schema.md` (no migration). `specs/4g/threat-model.md` from security.

## Destructive change?

- [x] No (local tooling only; no migration, no production. `restart-stack` and AC18 run `supabase stop` without
  `--no-backup`, so the local data volume is kept; `db reset` already wipes local data today)
- [ ] Yes

## Open questions

None blocks the build of option A; the defaults apply unless the person says otherwise before the gates.

- **Q1 (A or B):** (A) one shared stack + this lock, per-run log dir, stale detection, origin check; or (B) one stack
  per worktree (own `project_id` and port block derived from the worktree name, e.g. a `scripts/worktree-env.sh`).
  **Default: A** (this brief). **B: rejected pending the person's card.** Reasons: each stack is about 2 GB of RAM
  and ~10 containers; the person asked for one test job at a time anyway; `site_url`, the redirect list and
  Playwright's fixed port 3000 would also need per-worktree values (more change in `config.toml`, a protected file);
  B still doesn't stop two jobs in the *same* worktree. If the person picks B, this brief goes back to product-spec.
- **Q2 (unacceptable stack origin):** verify.sh restarts the stack itself under the lock (AC18), or FAILs and tells
  the person/agent to run `restart-stack`? **Default:** restart automatically (data is reset next anyway); `run` and
  `--no-db` only warn (AC19).
- **Q3 (wait bound):** **Default:** wait up to 10 minutes (an e2e run takes several), then "database busy".
  Alternative: fail at once (`0`).
- **Q4 (Vitest too):** the person said "one test job at a time", so the guard covers Vitest as well as Playwright
  (AC23), although Vitest tests don't use the stack. **Default:** yes. Alternative: only Playwright and DB steps.
- **Q5 (old log dirs):** **Default:** kept; the OS temp cleanup removes them. Alternative: verify.sh keeps the last 10.

## Handoff notes for others

- **devops-cicd:** write a short "contract for qa-test" Handoff entry before the build (exact output lines, exit
  codes, where the lock and origin record live, how a test fakes a dead PID and another host, how the stub `supabase`
  is found). Keep verify.sh's existing checks and messages unchanged apart from the log paths.
- **qa-test:** set mtimes explicitly in stale-lock fixtures (L4d.3 lesson); strip `DB_LOCK_*`, `CI`, `GITHUB_ACTIONS`
  from spawned envs except where the AC sets them; the AC22/AC23 tests spawn the runner with no `DB_LOCK_TOKEN`
  (the test process itself runs under the lock).
- **security:** threat model before the build (rows above; symlink at the lock and log paths; another-host lock).
- **Orchestrator:** AC28 State rows (4fa, 4fb). After merge, tell every builder: touched tests run as
  `bash scripts/db-lock.sh run -- <command>`; never call `supabase db reset` / `start` / `stop` directly.

### After merge, the person's steps (plain words)

1. In the main checkout: `git checkout main`, `git pull`.
2. Make sure no agent is running tests, then run once from the main checkout:
   `bash scripts/db-lock.sh restart-stack`. It restarts the local Supabase stack from the main checkout and records
   that, so the email templates always come from a folder that stays. (If you skip this, the first `verify.sh` run
   restarts it once by itself.)
3. If a test job ever stops with "database busy" and you know nothing else is running: `bash scripts/db-lock.sh status`
   shows who holds it and where the lock folder is. A lock left by a crashed job on this PC is removed automatically
   on the next run; a lock that names another computer (e.g. WSL) you delete by hand (the folder `status` names).
4. AC26: one Git Bash run of the touched tests and a Ctrl+C check, by you or an agent on your PC; send the result to
   the orchestrator.

---

## Handoff (each role appends; never delete earlier entries)

### product-spec, 2026-12-03

- **Changed:** `tasks/4g/TASK_BRIEF.md` (new).
- **Verified:** read `tasks/4/PLAN.md` (row 4g, "Process change"), the 2026-11-26 decision, `tasks/3/TASK_BRIEF.md`
  (~380-415), `tasks/lessons.md` L2/L3, `tasks/4d/lessons.md` L4d.3, `scripts/verify.sh`, `supabase/config.toml`,
  `playwright.config.ts`, `vitest.config.ts`, `package.json`, `.github/workflows/ci.yml`, `roles/README.md` ownership.
- **Left to do:** the person's answer to Q1 (card); security threat model; build; tests; AC28 State rows.
- **Next role must know:** 29 ACs; `scripts/**` protected (label). verify-fixes.test.ts depends on the old fixed log
  paths and must move with AC14.

### security, 2026-12-03 (design)

- **Changed:** `specs/4g/threat-model.md` (new); this brief: section G, AC30-AC43.
- **Verified:** read `roles/security.md`, `rules/security-baseline.md`, `ORCHESTRATOR.md` 3/3a, this brief,
  `scripts/verify.sh`, both runner configs, `supabase/config.toml`, `.github/workflows/ci.yml` (Vitest/Playwright run
  only inside verify.sh in CI). No code written or run.
- **Rows:** 3 and 13 apply (hygiene, secrets); 14 N/A confirmed; 1, 2, 4-12 N/A confirmed; gate integrity applies.
- **Findings:** High: T1 (AC1 as written prints the token, so `status` hands out the bypass; fixed by AC30, hash only,
  never printed); T2 (WSL and Git Bash share a host name, so a live WSL lock looks stale; fixed by AC32). Medium: T3-T11
  (record injection, breaker race, `GIT_DIR` relocation, secret masking gaps, stack keys, symlinks, restart safety, CI
  exit codes, orphaned `<cmd>`). Low: T12-T15.
- **Next role must know:** AC30 amends Definitions "Holder record"/"Holding" and AC1; AC43 amends AC13's last line.
  Security agrees with the defaults of Q1-Q5. No blocker.

### orchestrator, 2026-12-03 (SPEC_READY)

- Aligned the brief with security's AC30 and AC43: Definitions "Holder record" and "Holding" now use the token's
  SHA-256, AC1 excludes the hash from `status`, AC13's busy last line points to AC43.
- Q1 (option A or B) is on a decision card to the person; the build starts on the default A. If the person picks B,
  the build stops and the brief goes back to product-spec.

### devops-cicd, 2026-12-03 (build)

- **Changed:** `scripts/db-lock.sh` (new, executable), `scripts/verify.sh` (lock, per-run log dir, stack-origin
  check), `vitest.config.ts` (AC23 guard). Not touched: `playwright.config.ts` (AC22 guard is qa-test's),
  `tests/**`, `package.json`, `supabase/config.toml`, `.github/**`. Commits `d71c905`, `e6f10b6`, `476291e`.
- **Verified (Linux, by hand, stub `supabase` on `PATH`, temp git repos; no Docker, no stack):** `bash -n` on both
  scripts; `npm run typecheck` and `npx eslint vitest.config.ts` clean; free/held/busy/wait (W=2 gave rc 75 after
  2.09 s), bad wait values (rc 2, marker not created), 5 jobs W=0 (1 ran, 4 rc 75), stale same host, other kernel,
  other host, malformed pid/duplicate field, no record young/future/old, stale lock + 5 jobs W=20 (all ran, no
  overlap) and W=0 (1 ran), nesting, forged tokens (hash itself, empty, `abc`, newline, `*`, zeros: all rc 75),
  AC7 token swap (lock left), symlink at lock/breaker (rc 1, sentinel kept), symlink at the origin record (replaced,
  sentinel kept), record write failure (rc 1, command not run, lock gone), AC34/AC35 inputs (markers not created, no
  ESC/CR, no secret in record/status), worktree 2 busy, other repo free, `GIT_DIR`/`GIT_COMMON_DIR` (busy), SIGINT
  130 / SIGTERM 143 (lock kept until the command's marker, then gone), SIGTERM-ignoring command (SIGKILL after
  10 s), verify.sh: busy with/without `CI`/`--no-db` (rc 1, no `supabase` call), bad `TMPDIR`, unknown origin
  restart (`status, stop, start, db reset...` all with the lock dir present), CI no record, SIGTERM during
  `npm run test` (rc 143, lock gone, no orphan node). `bash scripts/db-lock.sh run -- npx vitest run
  tests/integration/verify-fixes.test.ts tests/integration/app-code-static.test.ts tests/integration/csp.test.ts`:
  3 files, 218 tests passed; `npx vitest run ...` without the lock: `Error: local test lock not held: ...`.
  `shellcheck` is not installed here (not run). Full `verify.sh` not run (no stack; CI runs it).
- **Left to do:** qa-test: tests (below), the AC22 guard in `playwright.config.ts`, the AC27 update of
  `verify-fixes.test.ts`; AC26 on the person's PC; gates.

**Contract for qa-test** (exact behaviour to test against):

- Paths (all physical, from `git rev-parse --git-common-dir` with `GIT_DIR`, `GIT_COMMON_DIR`, `GIT_WORK_TREE`,
  `GIT_INDEX_FILE` unset): lock dir `<common>/local-test-lock` (0700), holder record `<common>/local-test-lock/holder`
  (0600), breaker `<common>/local-test-lock.breaker`, origin record `<common>/local-stack-origin` (0600). Temp files:
  `holder.tmp.XXXXXXXXXX` inside the lock dir, `local-stack-origin.tmp.XXXXXXXXXX` next to the origin record.
- Holder record: exactly these lines, in this order, `key=value`: `token_sha256` (64 hex), `pid` (the `db-lock.sh`
  process; with verify.sh it is verify.sh's own PID, because verify.sh `exec`s into `db-lock.sh`), `host`
  (`uname -n`), `os` (`uname -s`), `kernel` (`uname -r`), `worktree` (`pwd -P` of the top level), `started`
  (`YYYY-MM-DDTHH:MM:SSZ`), `command` (masked, control chars as `?`, words joined by one space, cut at 300 chars),
  `log_dir` (empty for plain `run`). Malformed = a line without `=`, an unknown or duplicate key, a missing key, `pid`
  not `^[1-9][0-9]{0,9}$`, `token_sha256` not 64 hex, `started` not the format above, a symlink or non-file at
  `holder`. The guard applies the same rules.
- Fake a dead PID: write a record with `pid=999999` (or a PID of a process you started and waited for) and this
  host's `uname -n/-s/-r`. Fake another host: same but change `host`, or keep the host and change `kernel` (AC32).
  No record: `mkdir` the lock dir and set its mtime (`utimesSync`) to now-120 s (stale), now-10 s (held) or
  now+3600 s (held).
- Make the record write fail (AC32): `bash -c 'ulimit -f 0; trap "" XFSZ; exec bash <script> run -- <cmd>'` (file
  size limit 0, so writing the record fails with EFBIG). Expected: stderr `could not write the local test lock record
  in <lock>; nothing was run`, exit 1, `<cmd>` not run, lock dir gone.
- Output streams: `run` and `restart-stack` busy/stale/WARN/error lines go to **stderr** for `run` and to
  **stdout** for `restart-stack` and `status`; in verify.sh everything is on stdout.
- Exact lines:
  - `local test lock: free` / `local test lock: held by pid <pid> on <host> since <time> (held for <n> s|<n> min)`,
    then `  host:      <host> (<os> <kernel>)`, `  worktree:  <path>`, `  command:   <cmd>`,
    `  log dir:   <dir|none>`, optional `  stale: ...` / `  the holder is on another host ...` note; malformed:
    `local test lock: held` + `  malformed holder record; remove <lock path> by hand if no job is running`; no record:
    `local test lock: held (no holder record yet; taken <n> s ago)`. Always `  lock path: <lock path>` and a
    `local stack origin: ...` line. `status` exits 0 (1 for a symlink/non-dir at the lock or breaker path).
  - Busy (AC2, the Definitions line plus the age, AC42): `database busy: the local test lock is held by pid <pid> on
    <host> since <time> (<worktree>: <command>); held for <age>`. Malformed: `database busy: the local test lock is
    held (malformed holder record; remove <lock path> by hand if no job is running)`; no record: `database busy: the
    local test lock is held (no holder record yet)`. Printed once, when the wait ends; exit 75.
  - verify.sh busy: the busy line, an empty line, then `verify.sh: FAIL database busy (held by pid <pid> since
    <time>, worktree <base name>)` (malformed: `... (held by an unknown job: malformed holder record)`, no record:
    `... (held by an unknown job)`), exit 1.
  - Stale: `removed a stale local test lock (pid <pid> on <host>, <worktree>, since <time>)` or
    `removed a stale local test lock (no holder record, older than 60 seconds)`.
  - AC7: `the local test lock was replaced by another job while this one ran; left it in place: <lock>`.
  - AC38: `the local test lock path is a symlink: <path>; remove it by hand` (verify.sh adds an empty line and
    `verify.sh: FAIL the local test lock path is a symlink`), exit 1.
  - AC4: `usage error: DB_LOCK_WAIT_SECONDS must be a whole number of seconds from 0 to 3600`, exit 2 (also from
    verify.sh: that run exits 2 with this line; nothing runs). Unset or empty = 600. `0005` is accepted as 5.
  - verify.sh: second line `  (local test lock: taken; logs: <dir>)`; a verify.sh called by a job that already holds
    the lock prints `  (local test lock: held by the calling job; logs: <its own new dir>)`.
  - verify.sh log dir: `${TMPDIR:-/tmp}/verify.XXXXXXXXXX`; files `verify-db.log`, `verify-<script>.log` (e.g.
    `verify-build.log`, `verify-test:e2e.log`). Build marker unchanged (`${TMPDIR:-/tmp}/verify-build-mark.XXXXXX`).
    No log dir: last line `verify.sh: FAIL could not create a log dir`, exit 1.
  - `[database]`: `  (local stack started from <path>)`, `  (restarted the local stack: it was started from <path |
    an unknown place>)` (after `stop`, `start`), `  (local stack started by the CI workflow in this checkout)`.
  - AC19: `WARN local stack was started from <path | an unknown place>; restart it with: bash scripts/db-lock.sh
    restart-stack` (verify.sh `--no-db`: stdout under `[database]` after the SKIP line; `run`: stderr before
    `<cmd>`). Not printed when the origin is acceptable, when `supabase status` exits non-zero, or with `CI=true` and
    no origin record. A nested `run` (holding) prints nothing.
  - `restart-stack`: success `restarted the local stack from <worktree>`, exit 0; failed start:
    `restart-stack: the local stack could not start; last 20 lines of the CLI output (<log>):` + the tail, exit 1.
- `supabase` lookup (script and verify.sh): `supabase` on `PATH`, else `npx --no-install supabase`. Calls made:
  `run` (not nested, not `--verify`): `status` only when the origin is not acceptable; verify.sh `--no-db`: same
  `status` call (so a fixture **with a `supabase/` dir** and no origin record now logs `status` before
  `status -o env`; fixtures without `supabase/` are unchanged); verify.sh with DB: `status`, then (restart) `stop`,
  `start`, then `db reset`, `test db`, `db lint ...`; `restart-stack`: `stop`, `start`. The origin check never calls
  `status -o env`.
- Signals: `run` forwards SIGTERM (SIGINT: SIGINT then SIGTERM; SIGHUP: SIGHUP) to `<cmd>` **and its descendants**
  (snapshot from `ps -e -o pid= -o ppid=`, MSYS `ps` fallback), waits up to 10 s, SIGKILLs what is left, then
  releases; exit 130/143/129.

**Interpretations (devops-cicd's choice within the ACs):**

1. Extra subcommands for verify.sh: `run --verify --log-dir <dir>`, `held`, `stack-origin`, `record-origin`,
   `origin-warn`; documented in the header/usage. None skips or moves the lock. verify.sh gained `--log-dir` (used
   only when the run already holds the lock; otherwise a new dir is made). No new env var.
2. verify.sh takes the lock by `exec`ing `db-lock.sh run --verify ... -- bash verify.sh --log-dir <dir> ...`; holding
   is detected only via `DB_LOCK_TOKEN` (`held`).
3. Token is 256 bits (64 hex). Age format `<n> s` under 120 s, else `<n> min`; appended to the busy line after `; `
   so the Definitions text stays a prefix.
4. "No readable holder record" (stale rule b) = no `holder` file; a `holder` that exists but can't be parsed is
   malformed (held, never removed, AC32).
5. Acceptable origin also needs an absolute recorded path and an existing `supabase/config.toml` under it.
   `stack-origin` prints `unknown` for a malformed/symlinked origin record (treated like "an unknown place", but
   AC21's CI exception applies only to `none` = no record).
6. AC24 vs AC39: the "can't catch" list says "a raw supabase CLI call typed outside this script (`npx supabase` with
   start, stop or a database reset)" so the file contains no `db reset` text (AC39 static grep). See
   `tasks/4g/lessons.md` L4g.1.
7. A stale breaker (>60 s) is removed with `rm -rf "${BREAKER:?}"` then retaken; two jobs racing on a dead breaker
   can both proceed to the re-read, but lock removal still needs the byte-identical record (AC33 holds).
8. The guard in `vitest.config.ts` finds the git common dir by reading `.git` / `gitdir:` / `commondir` from
   `process.cwd()` upwards (no git call, no env var but `DB_LOCK_TOKEN`); qa-test can copy it into
   `playwright.config.ts` with the Playwright message.

**qa-test must test:** AC1-AC43 per the brief and the contract above (signal ACs on Linux). Specifically:
`verify-fixes.test.ts` AC6 (`existsSync(join(BASH_TMP, "verify-build.log"))`) currently passes only because old
`/tmp/verify-*.log` files exist on this machine; move it and the header comment to the log dir verify.sh prints
(AC14, AC27). The static greps: both scripts contain no `eval`/`source`, no `--no-backup`, `--all`, `--project-id`,
`docker volume`, `docker rm`; `db-lock.sh` no `db reset`, `supabase.co`, `--linked`, `--db-url`,
`SUPABASE_ACCESS_TOKEN`; only `DB_LOCK_TOKEN` and `DB_LOCK_WAIT_SECONDS` as `DB_LOCK_` names (verify.sh's variable
is `LOCK_SCRIPT`). Under CI, the test process inherits verify.sh's `DB_LOCK_TOKEN`; tests that need a free lock must
use their own temp repo (the real repo's lock is held by CI's verify.sh).

### qa-test, 2026-12-03

- **Changed:** `tests/integration/db-lock.test.ts` (new, 62 tests), `tests/integration/verify-fixes.test.ts` (AC6 and
  the header comment moved from the fixed `/tmp/verify-<script>.log` paths to the per-run log dir verify.sh prints;
  the spawned env now drops `DB_LOCK_*` and `GITHUB_ACTIONS`; no assertion weakened: AC6 now also asserts the log dir
  is printed, lies inside the run's own `TMPDIR` and holds the only `verify-build.log`), `playwright.config.ts` (AC22
  guard: the `vitest.config.ts` block copied with the Playwright message, placed before the env-var check). Not
  touched: `scripts/**`, `vitest.config.ts`, `package.json`, `supabase/**`, `.github/**`. No `specs/4g/test-plan.md`:
  it is outside this brief's allowed paths, so the plan is the table below.
- **Method:** every run in temp git repos (`mkdtemp`, `git worktree add`), stub `supabase` / `npm` / `mkdir` first on
  `PATH` (the `supabase` stub logs each call with `lock=yes|no`; the `mkdir` wrapper counts lock attempts for AC42 and
  can hold one job just before the breaker for AC33). No Docker, stack, network or production. Spawned envs drop
  `CI`, `GITHUB_*`, `GIT_DIR` & co., `DB_LOCK_*`, `NEXT_PUBLIC_*`, `MAILPIT_URL` unless a test sets them, so the
  tests behave the same under CI's verify.sh (inherited token). No fixed sleeps: tests wait for files/exits; timing
  ACs run in a sequential block with generous bounds (AC2: 2-10 s; AC41: >= 9.5 s, < 60 s). Signal, mode and symlink
  tests are Linux-only (`it.runIf`); the rest is written to run on Git Bash too (AC26, by hand).
- **Result:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts
  tests/integration/verify-fixes.test.ts`: 2 files, **253 passed** (db-lock 62, verify-fixes 191), ~47 s. `npx tsc
  --noEmit` and `npx eslint` on the three files clean. Full suite not run (CI runs it).
- **Negative controls (mutation runs on a scratch copy of the scripts, never on devops-cicd's files):** each of these
  changes made the named test fail: symlink check removed (AC38), token hash not compared (AC11/AC30), kernel ignored
  in the stale rule (AC9/AC32), URL userinfo not masked (AC35), `CI=true` skips the lock in verify.sh (AC12),
  Playwright guard removed (AC22), release without the hash check (AC7), breaker re-read removed (AC33,
  byte-identical test), SIGTERM not forwarded (AC41), control chars not sanitized (AC34), `start` output on stdout
  (AC36), log-dir fallback to `/tmp` (AC37), 10 ms wait loop (AC2/AC42), no wait (AC3), bad origin not restarted
  (AC18), nested run takes a new lock (AC11), no-record lock stale at any age / future mtime stale (AC8/AC32),
  malformed record removed (AC32), log files 0644 (AC14), host and path in the busy summary (AC43).
- **Bugs found in devops-cicd's code:** none. (Two failures during writing were test races, fixed in the test: AC33
  W=0 counted the winner before its `<cmd>` had started; a static check read `RegExp#exec` as `exec(`.)
- **Notes for gates:** AC37's `/tmp/verify-test.log` symlink case runs only when that path does not exist (CI); on a
  PC with old log files the test instead checks those files hold none of the run's output. AC15 compares with a fixed
  expected list (the gitleaks line may be either form, as installed or not). AC13 SIGINT on verify.sh is covered via
  `run` (same code path); verify.sh itself is tested with SIGTERM.

| AC | Test(s) in `tests/integration/db-lock.test.ts` (unless noted) | Level |
|----|------|-------|
| AC1 | "AC1: free lock -> ..." | integration |
| AC2 | "AC2/AC42: held by a live process, DB_LOCK_WAIT_SECONDS=2 ..." | integration (timing) |
| AC3 | "AC3: holder releases within the wait bound ..." | integration |
| AC4 | "AC4: DB_LOCK_WAIT_SECONDS=0 ...", "AC4/AC34: bad DB_LOCK_WAIT_SECONDS values ..." | integration |
| AC5 | "AC5: five jobs started at once ..." | integration |
| AC6 | "AC6: <cmd> fails ...", "AC6/AC40: SIGINT -> exit 130, SIGTERM -> exit 143 ..." (Linux) | integration |
| AC7 | "AC7: the record's token was replaced ..." | integration |
| AC8 | "AC8: stale lock (this host, dead PID) ...", "AC8: a lock without a record ..." | integration |
| AC9 | "AC9/AC32: a lock from another host ..." | integration |
| AC10 | "AC10: held from worktree 1 ..." | integration |
| AC11 | "AC11: a nested run ...", "AC11: verify.sh called by the holder ...", "AC11/AC30: forged or left-over tokens ...", "AC20: ... nested" | integration |
| AC12 | "AC12: lock held ... verify.sh is busy with CI=true, --no-db, both, and --log-dir", "AC12/AC40: no off switch ..." | integration, static |
| AC13 | "AC13: free lock -> lock line ...", "AC13/AC43: busy past the wait bound ...", "AC13/AC40: verify.sh releases the lock on SIGTERM ..." (Linux) | integration |
| AC14 | "AC14/AC37/AC43: two runs ..."; `verify-fixes.test.ts` AC6 | integration |
| AC15 | "AC15: CI=true and a free lock ..." | integration |
| AC16 | "AC16/AC39: stack not running ..." | integration |
| AC17 | "AC17: running stack with an acceptable origin ..." | integration |
| AC18 | "AC18/AC39: unacceptable origin (4 cases) ...", "AC18: a failed start ..." | integration |
| AC19 | "AC19: --no-db ...", "AC19: run ...", "AC19: no WARN when ..." | integration |
| AC20 | "AC20/AC39: restart-stack ...", "AC20: ... failed start ...", "AC20: ... busy lock ... nested ..." | integration |
| AC21 | "AC21: CI=true, stack running, no origin record ..." | integration |
| AC22 | "AC23/AC22: in this repository ...", "AC22/AC23: unset or non-matching token ...", "AC22/AC23/AC32: malformed record or symlinked lock dir ..." | integration |
| AC23 | same three tests | integration |
| AC24 | "AC24/AC42: header and usage ..." | integration, static |
| AC25 | "AC25: no flock, setsid or /proc ..." | static |
| AC26 | live, by hand on the person's PC (not qa-test's) | - |
| AC27 | `verify-fixes.test.ts` updated, 191 passed; unchanged protected files: verify.sh scope check | integration |
| AC28, AC29 | bookkeeping and gates (not tests) | - |
| AC30 | "AC1 ...", "AC11/AC30 ...", "AC30: the token is never stored or printed ..." | integration |
| AC31 | "AC31: GIT_DIR / GIT_COMMON_DIR pointing elsewhere ..." | integration |
| AC32 | "AC9/AC32 ...", "AC8: ... future", "AC32: malformed records ...", "AC32: the record can't be written ..." (Linux), "AC32/AC35: the record is one key=value line ..." | integration |
| AC33 | "AC33: ... W=20 ... no two intervals overlap", "AC33: ... W=0 ...", "AC33: ... byte-identical" | integration |
| AC34 | "AC34: injection in command words and the worktree path ...", "AC34: a record with pid=a[$(touch ...)] ...", "AC4/AC34 ...", "AC34: no eval, source ...", "AC40/AC34 ..." | integration, static |
| AC35 | "AC35/row 13: secrets on the command line are masked ..." | integration |
| AC36 | "AC36: stack keys ... never reach output ..." | integration |
| AC37 | "AC14/AC37/AC43 ...", "AC37: symlinks at the old fixed log paths ..." (Linux), "AC37: TMPDIR names a directory that doesn't exist ..." | integration |
| AC38 | "AC38: a symlink at the lock or breaker path ..." (Linux), "AC38: a symlink at the origin record path ..." (Linux), "AC38: every rm -r ..." | integration, static |
| AC39 | supabase stub `lock=yes` on every call in AC16/AC18/AC20/AC21; "AC39/row 14: no data-destroying ..." | integration, static |
| AC40 | "AC6/AC40 ...", "AC13/AC40 ...", "AC13/AC43 ..." (CI and not), "AC12/AC40 ...", "AC40/AC34 ..." | integration, static |
| AC41 | "AC41: SIGTERM is forwarded ...", "AC41: ... ignores SIGTERM gets SIGKILL after 10 s ..." (Linux) | integration (timing) |
| AC42 | "AC2/AC42 ..." (busy-line age, mkdir attempts), "AC1 ..." (status age, lock path), "AC42: the wait loop sleeps ...", "AC24/AC42 ..." | integration, static |
| AC43 | "AC13/AC43 ...", "AC14/AC37/AC43 ..." | integration |
| Row 13 | "AC35/row 13 ...", "AC14/AC37/AC43 ...", "AC36 ..." | integration |
| Row 14 | "AC39/row 14 ..." | static |

- **Next role must know:** security gate next. AC26 (Git Bash run of `tests/integration/db-lock.test.ts` and the
  Ctrl+C check) is still open and must be done on the person's PC.

### orchestrator, 2026-12-03 (Q1 answered, IN_REVIEW)

- Q1: the person picked option A, "One shared stack with a lock", on the decision card at 13:22:10 UTC; recorded in
  `tasks/decisions/2026-12-03-4g-shared-stack-with-lock.md`. Option B is not built.
- AC28: 4fa `DONE (PR #28, 1ad8e0a)`, 4fb `DONE (PR #29, 5e78b8a)`.
- Next: security gate and code review, then PR; AC26 (Git Bash run on the person's PC) after the PR is open.

### devops-cicd, 2026-12-03 (review S1 fix)

- **Changed:** `scripts/db-lock.sh` only.
  - **S1:** in `try_take`, when `mkdir` fails and nothing is at the lock path (the holder released in between), the
    script now tries `mkdir` again instead of exiting 1. `fatal "could not create the local test lock at <lock>"`
    happens only when `mkdir` fails twice in a row with nothing at the path. Stale-lock handling is unchanged (still
    only under the breaker, byte-identical re-read).
  - **N3:** in `run --verify` mode, the log dir verify.sh made for the run is removed with
    `rmdir -- "${VERIFY_LOG_DIR:?}"` (only while it is still empty) when the run stops before verify.sh's checks:
    busy, an unusable lock (symlink, record write failure, not a git repo) or the `DB_LOCK_WAIT_SECONDS` usage error.
    A run that started never loses its log dir (Q5 unchanged). `scripts/verify.sh` is unchanged.
  - Not done: N1 (signal between `mkdir` and the record `mv`), not requested.
- **Verified:**
  - Reviewer's `mkdir`-wrapper case: the old script printed `could not create the local test lock at ...` and exited 1;
    the new one ran `<cmd>` and exited 0.
  - Busy verify.sh (`DB_LOCK_WAIT_SECONDS=0`) and `DB_LOCK_WAIT_SECONDS=abc` (exit 2) leave no `verify.*` dir in
    TMPDIR.
  - `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts`: 1 file, 62 tests passed.
- **Test for qa-test (S1 regression, in `tests/integration/db-lock.test.ts`):**
  - **Setup:** a temp repo. Job A runs `db-lock.sh run -- sleep 2` and holds the lock.
  - **Wrapper:** put a `mkdir` wrapper first on `PATH` for job B only. It runs the real `/bin/mkdir "$@"` and exits
    0 if that succeeds. On the first failing call whose last argument ends in `/local-test-lock`, it creates a gate
    file, waits (`sleep 0.1` loop) until that path no longer exists, then exits 1. Every other call passes through.
  - **Run:** start job B with `DB_LOCK_WAIT_SECONDS=10 db-lock.sh run -- <cmd writing a marker>` about 0.5 s after A.
  - **Expect:** the gate file exists (the race window was hit), B exits 0, the marker is written, stderr has no
    `could not create the local test lock`, and the lock is gone afterwards.
  - **Negative control:** against `git show cee6b89:scripts/db-lock.sh`, B exits 1 with that message.
  - **N3 test:** with `TMPDIR` set to an empty temp dir and the lock held by another job, `verify.sh` with
    `DB_LOCK_WAIT_SECONDS=0` (exit 1) and with `DB_LOCK_WAIT_SECONDS=abc` (exit 2) leaves TMPDIR empty.
- **Gates:** this is a code change after `review.md` and `security-gate.md`, so both gates and the
  `framework-change-approved` label are needed again (`scripts/**`).

### devops-cicd, 2026-12-03 (review N1 fix)

- **Changed:** `scripts/db-lock.sh` only.
  - **N1:** a new flag `RECORD_WRITTEN` is set right after this job's holder record is moved into place.
  - On exit, `release()` behaves as follows:
    - The record carries this job's hash: the lock dir is removed as before.
    - There is no holder record and this job never wrote one (a signal between its `mkdir` and its record): the
      script removes its own `holder.tmp.*` temp files (plain `rm -f`, no `-r`), then the dir with
      `rmdir -- "${LOCK:?}"`. A non-empty dir is never removed, and nothing is printed.
    - Any other case (someone else's record, a malformed record, or a record that vanished after this job wrote
      one): unchanged. It prints "the local test lock was replaced by another job ... left it in place" and leaves
      the lock (AC7).
- **Verified:**
  - **N1 by hand:** a `mktemp` wrapper first on `PATH` sleeps 2 s when its template contains `holder.tmp.`, so the
    job is held between `mkdir` and its record. SIGTERM to `db-lock.sh` during that sleep gives:
    - this commit: exit 143, the lock dir is gone, stderr is empty, the command did not run;
    - `cee6b89`: exit 143, the lock dir is left holding `holder.tmp.*`, and the "replaced by another job" line is
      printed.
  - `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts`: 1 file, 62 tests passed.
- **N1 regression test for qa-test (in `tests/integration/db-lock.test.ts`, Linux):**
  - **Setup:** a temp repo. Put a stub `mktemp` first on `PATH`, for example:
    `case "$*" in *holder.tmp.*) : > "$MKTEMP_GATE"; sleep 2 ;; esac; exec /usr/bin/mktemp "$@"`. Use the real
    `mktemp`'s path, found with `command -v mktemp` before you change `PATH`.
  - **Run:** spawn `db-lock.sh run -- <cmd writing a marker>`. Wait until the gate file exists, then send the
    process SIGTERM.
  - **Expect:** exit code 143, `<git common dir>/local-test-lock` does not exist, there is no marker, and stderr does
    not contain `replaced by another job`.
  - **Then:** a following `run` with `DB_LOCK_WAIT_SECONDS=0` takes the lock at once (no 60-second stale wait).
  - **Negative control:** against `git show cee6b89:scripts/db-lock.sh`, the lock dir is left behind and stderr
    holds the "replaced" line.
  - **AC7 stays as it is:** a swapped `token_sha256` still leaves the lock in place with the "replaced" message.
- **Gates:** code changed again after the gates, so security and review must run again. The person must re-label
  `framework-change-approved` after the push.

### qa-test, 2026-12-03 (round 2: Git Bash, S1/N1/N3)

- **Changed:** `tests/integration/db-lock.test.ts` only (62 -> 65 tests). No script, config or other test touched.
- **AC26 failures (12 on Git Bash at `cfb4f10`), root causes fixed in the tests:**
  - **PIDs (review S2), 10 of 12** (AC4, AC10, AC11/AC30, AC12, AC2/AC42, AC20, AC31, AC32/AC35, AC34, and through
    them AC13/AC43): fake "live" holders used node's `process.pid` and comparisons used `child.pid`, both Windows
    PIDs; the script records and checks MSYS PIDs, so the fake holder looked dead and was removed as stale. Now:
    - the fake live holder is one long-lived bash process started in `beforeAll` that prints its own `$$`
      (`LIVE_PID`);
    - `hold()` reads the PID the script records as its `<cmd>`'s `$PPID`; the AC34 holder does the same;
    - `alive()` and `deadPid()` ask bash (`kill -0`) on Windows.
    On Linux every assertion is as before, plus a check that this PID equals `child.pid`.
  - **`mkdir` wrapper skipped (AC3, AC33 re-read, AC2/AC42 attempt count):** Git for Windows' `bin/bash.exe` puts
    `/usr/bin` first on `PATH`, so the `mkdir` PATH stub never ran. The wrappers for `mkdir` and the new `mktemp` are
    now exported bash functions (`BASH_FUNC_mkdir%%`, `BASH_FUNC_mktemp%%`), passed to the one job that needs them.
    They take precedence over `PATH` on both platforms. The `supabase`/`npm` stubs stay on `PATH`; they are not in
    `/usr/bin`, and they worked on Git Bash.
  - **AC14/AC37/AC43 (path form):** the printed log dir was compared as a string with `TMPDIR`. Git Bash prints its
    own form (`/c/...` or `/tmp`). It is now compared as bash sees both paths (`cd -P; pwd -P`). The exact string
    check is kept on Linux.
  - **Left-over job and cleanup EPERM:**
    - every bash wait loop now also ends when its gate's directory is removed;
    - `afterAll` opens all gates, waits up to 15 s for the children, then kills what is left as a tree
      (`taskkill /T /F` on Windows, SIGKILL on Linux);
    - temp dirs are removed with `maxRetries` on Windows, where a remaining EPERM/EBUSY is logged as a warning;
      on Linux a cleanup error still fails the run.
- **Checks that are Linux-only on purpose (unchanged unless named):**
  - signals: AC6/AC40, AC13 SIGTERM, AC41 x2, and the new **N1** (SIGTERM);
  - file modes (0600/0700);
  - symlinks: AC37, AC38 x2;
  - `ulimit -f 0`: AC32;
  - new in this round: `child.pid` equals the recorded PID (AC2, AC34), `/tmp/verify-*.log`, and the exact
    `TMPDIR` string prefix of the log dir (AC14).
- **New regression tests, as devops-cicd's handoffs describe them:**
  - **S1:** "review S1: the lock vanishes between a failed mkdir and the check". Holder A is a real job. B's
    `mkdir` wrapper, on B's first failing lock `mkdir`, creates a gate and waits until A has released. The test
    releases A once the gate exists. No timed sleeps.
  - **N1 (Linux):** "review N1: a signal between mkdir and the record". A `mktemp` wrapper holds the job at
    `holder.tmp.*` and creates a gate. The test sends SIGTERM and then lets `mktemp` return. It expects exit 143,
    no lock dir, no marker, no "replaced" line, and that the next `run` with `DB_LOCK_WAIT_SECONDS=0` takes the
    lock with no stale removal.
  - **N3:** "review N3: a busy run or a bad DB_LOCK_WAIT_SECONDS leaves no empty log dir". With `TMPDIR` empty and
    the lock held, verify.sh with `DB_LOCK_WAIT_SECONDS=0` (exit 1) and `abc` (exit 2) leaves `TMPDIR` empty. The
    control is a run that starts, which keeps its one `verify.*` dir.
- **Negative controls (scratch copy with `git show cee6b89:scripts/db-lock.sh`):**
  - S1 fails with `could not create the local test lock at ...`;
  - N1 fails because the lock dir is left behind;
  - N3 fails because `verify.*` is left in `TMPDIR`.
  All three pass with the current script (`c736ecc`). I re-checked two earlier mutants on the function wrappers: a
  10 ms wait loop still fails AC2/AC42, and removing the breaker re-read still fails AC33.
- **Result (Linux):** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts`: **65
  passed**. `tsc --noEmit` and `eslint` on the file are clean. No bug found in the scripts.
- **Next:** AC26 must run again on the person's PC (Git Bash) with this commit. I can't run Windows here, so the
  Windows behaviour of the fixes is reasoned, not run. The two parts most worth watching are the
  `BASH_FUNC_*%%` env import through `bash.exe` and `taskkill` cleanup. The run should leave no `db-lock.sh` or
  `sleep` process behind.
- **Round 2b (AC26 at `3a4a647`: 55 passed, 9 skipped, 1 failed):** AC34 failed on Git Bash because MSYS argv
  conversion from node to `bash.exe` drops newlines and CRs. The AC34 holder's control-character words are now built
  inside bash (`$'...'` in a wrapper that `exec`s `db-lock.sh run`), on every platform, so the `?` assertions keep
  full strength on Windows. The words now come first in the recorded command, and the test asserts they sit inside
  the first 200 of its 300 characters. Result on Linux: 65 passed. The negative control (no control-character
  cleaning) still fails AC34.

### orchestrator, 2026-12-03 (AC26, Git Bash on the person's PC)

Run by an agent through Remote Control on the person's PC (Git Bash: bash 5.3.15, MSYS 3.6.10), `db-lock.sh run --
npx vitest run tests/integration/db-lock.test.ts`, no npm ci (installed packages as on main):
- Run 1 at `cfb4f10`: 12 failed / 42 passed / 8 skipped, EPERM on cleanup, one leftover test job (stopped). Cause:
  tests mixed Windows and MSYS PIDs (review S2) and PATH stubs lost to `/usr/bin` in Git's bash. Fixed in tests only.
- Run 2 at `3a4a647`: 1 failed (AC34: Git Bash argv drops newline/CR from node) / 55 passed / 9 skipped. Fixed in
  the test (`0874177`).
- Run 3 at `0874177`: **56 passed, 0 failed, 9 skipped** (Linux-only checks), 73 s; lock free before and after; no
  leftover db-lock.sh, sleep or node.exe; port 3000 free.
- Ctrl+C (`run -- sleep 60` with job control, `kill -INT`): exit 130 within about 1 s, lock free, sleep gone; passed
  three times (at `cfb4f10` twice, `3a4a647` once; `scripts/db-lock.sh` unchanged since).
- Left on the PC: 125 empty `qa4g-*` temp folders from run 1 (the person may delete them).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
