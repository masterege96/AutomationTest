# Task 4g threat model: local test lock (`scripts/db-lock.sh`), per-run log dir, stack-origin check, runner guards

Author: security (Design), 2026-12-03. Fresh context. Nothing was run against a Supabase stack, production or the
network; no code was written.

Inputs read: `roles/security.md`, `rules/security-baseline.md`, `ORCHESTRATOR.md` sections 3 and 3a,
`tasks/4g/TASK_BRIEF.md` (at `376bdaa`), `scripts/verify.sh` (at `5e78b8a`: `[database]` lines ~298-330,
`run_script` ~338-346, bundle scan ~400-470, summary line), `playwright.config.ts`, `vitest.config.ts`,
`supabase/config.toml` (`project_id`, `content_path`), `.github/workflows/ci.yml` (vitest and Playwright run only
inside `verify.sh`; `db-check` calls the CLI directly), `specs/4f/threat-model.md` (format).

**What this lock is.** An accident guard between cooperating agents and the person on one PC, so that a second test job
can't `db reset` the shared local stack under a running one (task 3). It is **not** a security boundary: every party
runs as the same OS user and can delete `.git/` or call `npx supabase db reset` directly. The threats below are
therefore judged by two questions: (1) can an agent get past the lock *by following an easy or plausible path* (copying
a value, setting an env var, a crafted argument), and (2) can the new code itself destroy data, leak secrets, run
injected code, or make CI weaker. Ratings: **High** = plausible and defeats the purpose or leaks/destroys; **Medium** =
needs an odd input or a race, impact real; **Low** = unlikely or fail-safe (only delays).

---

## 1. Assets

| Asset | Who may access it |
|-------|-------------------|
| Local stack data and its integrity during a test job | Only the job holding the lock may reset, stop or start the stack. Nobody may delete its Docker volumes (`--no-backup`). |
| The lock and holder record (`<git common dir>/...`) | Written only by `db-lock.sh` / `verify.sh` of this repository. Read by `status`, waiting jobs and the two runner guards. Same OS user only. |
| The per-run token (`DB_LOCK_TOKEN`) | Only the holder's own process tree (inherited env). Never printed, never stored in plain form (T1). |
| Local stack keys (`supabase status -o env`: `SERVICE_ROLE_KEY`, `ANON_KEY`, `JWT_SECRET`, DB URL) and `supabase start` output | Read in memory only (verify.sh today). `start` output goes only to the per-run DB log (0700 dir). Never to stdout on success, the holder record, the origin record or a fixed path. Low value (local, default-derived keys) but row 3/13 hygiene; habits carry over to real keys. |
| Per-run log dirs | The OS user only (0700 on Linux; `%TEMP%` is per-user on Windows). |
| Secrets someone puts on a command line (`run -- env X=secret ...`, `--password ...`) | Must not be copied into the holder record or `status` output (T6). |
| CI's `verify` result | Must be exactly as strict as before (no skip switch, same checks, same exit codes). |
| Host name and Windows user name (inside absolute paths) | Fine in local output; must not land in the line agents paste into the public repo (T10). |

No user data model, route, UI, payment, upload or AI. No production access.

## 2. Baseline rows

| # | Applies? | Control | Owner | Abuse test (qa-test) |
|---|----------|---------|-------|----------------------|
| 1, 2, 4-12 | N/A (confirmed) | No route, UI, data model, payment, single-use item, role, AI, HTML or upload. | - | - |
| 3 Key in the browser | **Yes (hygiene)** | Local stack keys never written outside the per-run DB log, never printed on success; `status -o env` output never written (AC36). Existing bundle scan unchanged. | devops-cicd | AC36 |
| 13 Secrets | **Yes** | Log dir `mktemp -d`, 0700, no fixed path, no fallback (AC14, AC37); holder record holds no env values, masks secret-shaped words (AC35); token never printed or stored in plain form (AC30). | devops-cicd, security | AC1 (brief row 13 test), AC14, AC30, AC35, AC36, AC37 |
| 14 Production access | N/A (confirmed) | Local stack only; static grep (brief row 14 test) plus AC39 (no `--project-id`, no `stop --all`, no volume removal). | devops-cicd | brief row 14 grep, AC39 |
| Gate integrity (L11 spirit) | **Yes** | No off switch (AC12, AC40); token proof (AC30); fixed lock location (AC31); safe stale removal (AC32, AC33); CI identical (AC15, AC40). | devops-cicd, qa-test | AC12, AC15, AC30-AC34, AC40 |

ACs AC30-AC43 are **added by security** in the brief (section G).

## 3. Threats and controls

Summary of ratings:

| # | Threat | Rating | Controls |
|---|--------|--------|----------|
| T1 | Nesting proof copied from `status` / the record (brief AC1 prints "every holder record field", i.e. the token) | **High** | AC30 |
| T2 | Stale removal of a live lock from WSL (same host name, other PID space) | **High** | AC32 |
| T3 | Record field injection (newline in a command word fakes `pid=`/`host=`) leading to removal of a live lock or code execution in another job | **Medium** | AC34 |
| T4 | Two waiters both remove the same stale lock: two holders | **Medium** | AC33 |
| T5 | Lock relocated by `GIT_DIR` / `GIT_COMMON_DIR` | **Medium** | AC31 |
| T6 | Secrets in the recorded command (`--password x`, URL userinfo, `-H 'Authorization: ...'`) | **Medium** | AC35 |
| T7 | Stack keys written or printed (`status -o env`, `start` output on stdout) | **Medium** | AC36 |
| T8 | Symlinks / TOCTOU at the lock, breaker, origin record and log paths; `rm -rf` on an empty variable | **Medium** | AC37, AC38 |
| T9 | Auto-restart or restart-stack destroying data or another project's stack | **Medium** | AC39 |
| T10 | CI weakened (skip switch, exit code swallowed by a trap, guard branch on `CI`) | **Medium** | AC12, AC15, AC40 |
| T11 | Orphaned `<cmd>` keeps using the stack after the lock is released on a signal | **Medium** | AC41 |
| T12 | Denial of service: hung holder, other-host lock, busy-spin, starvation | **Low** | AC2/AC4 (bound), AC42; residual R2 |
| T13 | Host name / Windows user name in the line pasted into the public repo | **Low** | AC43 |
| T14 | PID reuse makes a dead holder look alive; clock skew on the 60 s rule | **Low** (fail-safe) | AC32; residual R3 |
| T15 | Guards bypassed with `--config`, `node` directly, raw `npx supabase` | **Low** (accepted, documented) | AC24's "can't catch" list; residual R1 |

### T1. Lock bypass by copying the nesting proof (High)

The brief's design (a per-run random token in the record, inherited via `DB_LOCK_TOKEN`) is the right shape: an env
flag alone ("I'm nested") would let any job skip the lock. But two details in the brief as written defeat it:

- **AC1 says `status` prints "every holder record field"**, and the record holds the token. An agent that hits
  "database busy" and runs `status` (the person's step 3 tells people to) sees the token; `export DB_LOCK_TOKEN=<it>`
  then passes `run`, `verify.sh` and both guards. That is exactly the plausible agent shortcut the lock exists to stop.
- The record is a plain file in `.git/`; `cat` gives the same.

**Control (AC30):** the token is at least 128 bits from `/dev/urandom` (hex), never `$RANDOM`, PID or time. The record
stores only `token_sha256` (SHA-256 of the token; `sha256sum`, fallback `shasum -a 256`, both present on Linux and Git
Bash; Node's `crypto` in the guards). Holding = `sha256(DB_LOCK_TOKEN) == token_sha256`. `status`, the busy line and
all output never print the token or the hash. A `DB_LOCK_TOKEN` not matching `^[0-9a-f]{32,128}$` is "not holding" and
is never put into a regex, glob or `eval`. A `run` that doesn't hold replaces the inherited value with its own new token
for `<cmd>` (a forged value never reaches children). This **amends** the brief's Definitions ("Holder record",
"Holding") and AC1's "every holder record field" (= every field except the token hash).

Left over (R1): a same-user process can still read a live holder's environment (`/proc/<pid>/environ` on Linux, debug
APIs on Windows). That is deliberate tampering, not an accident; accepted.

### T2. Stale removal of a live lock from another PID space (High)

The brief's stale rule (a) is "holder host equals this host and the PID is not running". On the person's Windows PC,
**WSL and Git Bash report the same host name by default** but have separate PID spaces, and both can reach the repo
(`/mnt/c/...`) and the same Docker Desktop stack. A Git Bash job would see the WSL holder's PID as "not running" and
remove a live lock: the task-3 failure returns. Two different MSYS runtimes (Git for Windows and a separate MSYS2)
have the same problem.

**Control (AC32):** the host identity in the record is `hostname` + `uname -s` + `uname -r`; "same host" needs all
three to match, otherwise it is another host (never stale, AC9). The PID must match `^[1-9][0-9]{0,9}$`; a record
missing a field, with a duplicate field or an invalid PID is **malformed**: treated as held, never removed, and
`status` says `malformed holder record; remove <lock path> by hand if no job is running`. The record is written to a
temp file inside the lock dir and renamed into place, so a half-written record is never seen; a holder that can't write
its record releases the lock and exits 1 without running `<cmd>`. Rule (b) (no record, older than 60 s) uses the lock
dir's mtime against this host's clock; an mtime in the future counts as young.

### T3. Record injection and command injection (Medium)

Inputs that end up in the record or in shell arithmetic: the command words (any bytes, including newline, CR, ESC),
the worktree path (spaces, quotes, `$(...)`), `DB_LOCK_WAIT_SECONDS`, and every field read back from the record or
origin record (the file can be hand-edited or crafted).

- **Field injection:** `run -- printf $'x\npid=99999\nhost=<this host>'` would, with a naive `key=value` record,
  give a second `pid=` line; if the reader takes the last one, a waiting job finds "PID not running" and removes a live
  lock (T2's impact).
- **Code execution:** bash arithmetic evaluates array subscripts: `(( DB_LOCK_WAIT_SECONDS > 0 ))` or `$(( pid ))`
  with the value `a[$(touch x)]` runs `touch x`. Via the record (`pid=a[$(...)]`, reached through field injection)
  this runs in *another* job's shell. `source`/`eval` of the record would do the same.
- **Terminal escapes:** ESC sequences in the command, printed by `status` or the busy line, can rewrite the terminal
  title or hide text.

**Control (AC34):** control characters (bytes < 0x20 and 0x7F) in any recorded value are written as `?`; one line per
field; a duplicate field makes the record malformed (T2). Records are read with `IFS= read -r` and exact key matches,
never `source`, `.` or `eval`. Every value is validated by regex before arithmetic, `kill`, `sleep` or a comparison
(AC4 for the wait bound, before any arithmetic). The runner guards read the record as text, never `import`/`eval` it,
and call git with `execFileSync`/`spawnSync` and an argument array (no shell). The recorded origin path is only tested
with `[ -d ]` / `[ -f ]`; nothing is executed from it or with it as working directory (the restart always runs from the
current worktree).

### T4. Concurrent stale-lock removal (Medium)

Jobs A and B both find the same stale lock. A removes it and takes a new lock; B, still acting on its earlier
judgement, removes A's fresh lock and takes its own: two holders. `mkdir` makes taking atomic, but removal is not.

**Control (AC33):** removal happens only while holding a second atomic lock (a breaker dir next to the lock, `mkdir`),
after re-reading the record and confirming it is byte-identical to the one judged stale. A breaker dir older than 60 s
is itself stale. Test: five jobs against one stale lock; the commands' run intervals never overlap.

### T5. Lock relocation through git environment variables (Medium)

`git rev-parse --git-common-dir` honours `GIT_DIR` and `GIT_COMMON_DIR`. A job started with either (by an IDE, a git
hook, or an agent "working around" busy) would take a lock in another directory and run beside the real holder. The
relative output (`.git`) also depends on the working directory.

**Control (AC31):** the lock and origin paths are computed with `GIT_DIR`, `GIT_COMMON_DIR`, `GIT_WORK_TREE`,
`GIT_INDEX_FILE` removed from git's environment, made absolute and physical (`cd ... && pwd -P`), and end in the fixed
lock name. `status` prints the absolute lock path. The guards do the same.

### T6. Secrets in the recorded command (Medium)

The brief masks `NAME=value` words. That misses common shapes: `--password p4ss` (value is the next word),
`--db-url=postgres://u:pw@h/db` (the name has dashes), `postgres://u:pw@h` as a bare word,
`-H 'Authorization: Bearer x'`. The record sits in `.git/` (world-readable by default on Linux with umask 022) and is
printed by `status` and the busy line into agent transcripts.

**Control (AC35):** per word: a word containing `=` keeps only the part up to and including the first `=` plus `***`;
URL userinfo becomes `scheme://***@host...`; a word containing `bearer` or `authorization` (any case) becomes `***`;
the word after a flag whose name contains `pass`, `token`, `secret`, `key`, `auth` or `credential` (any case) becomes
`***`. The command field is cut at 300 characters. The record file is created mode 0600 on Linux. Masking is defence in
depth: agents must not put secrets on command lines anyway.

### T7. Local stack keys (Medium)

The new origin check and `restart-stack` add new `supabase` calls. Risks: using `status -o env` and writing it into
the log dir or origin record; `restart-stack` printing `supabase start` output (which lists the anon and
service_role keys and the DB URL with password) to stdout on success, i.e. into agent transcripts and possibly pasted
logs.

**Control (AC36):** the origin check uses only paths and `supabase status`'s exit code; `status -o env` stays in memory
as today. `start`/`stop` output goes to the run's DB log (verify.sh) or to a `mktemp -d` file (restart-stack), and is
printed only as the 20-line tail on failure (brief AC18, AC20). On success nothing from the CLI output is printed.

### T8. Symlinks and TOCTOU (Medium)

- **Old fixed log paths** (`/tmp/verify-<script>.log`, `${TMPDIR:-/tmp}/verify-db.log`): on a shared Linux host
  another user can pre-create a symlink there and have verify.sh's `>` overwrite any file the user can write, or read
  the logs. Removed by AC14; AC37 forbids a fallback to a fixed path when `mktemp -d` fails.
- **Lock path:** a symlink at the lock path would make `mkdir` fail (looks held), and a careless reader would read a
  record from the target, and `rm -rf "$lock/"` (trailing slash) would delete the target's contents.
- **Origin record / holder record:** writing with `>` follows a symlink placed there.
- **`rm -rf "$VAR"` with an empty or wrong variable.**
- **Git Bash:** native symlinks exist only with developer mode or `MSYS=winsymlinks:nativestrict`; junctions exist
  always. `test -L` is true for both in current Git for Windows (checked by hand in AC26).

**Control (AC37, AC38):** log dir only from `mktemp -d` with at least 10 random characters, `umask 077` for files in
it, FAIL (no check run) if it can't be created. The lock path, breaker path and origin record are checked with
`[ -L ]` / `[ -h ]` first: a symlink at the lock or breaker path stops with `the local test lock path is a symlink:
<path>; remove it by hand` (exit 1, verify FAIL, nothing run, nothing deleted); records are written to a temp file in
the same dir and moved into place (`mv` replaces a symlink, it doesn't follow it). Every `rm -r` uses `${VAR:?}` and a
path that ends in the fixed lock or breaker name.

### T9. Auto-restart and restart-stack must not destroy data (Medium)

`supabase stop --no-backup` deletes the Docker volumes; `stop --all` stops every local Supabase project on the PC;
`--project-id` could target another project; `db reset` outside the lock is the task-3 failure itself. Auto-restart
(brief AC18) happens right before `db reset`, so the data is reset anyway in verify.sh; `restart-stack` alone must keep
data.

**Control (AC39):** static and stub tests: no `--no-backup`, `--all`, `--project-id`, `docker volume`, `docker rm` in
`db-lock.sh` or `verify.sh`; no `db reset` in `db-lock.sh`; verify.sh's `db reset` is called only while the lock is
held (the stub records whether the lock dir exists at each call); both restarts call exactly `stop`, then `start`.
Security agrees with Q2's default (auto-restart) under these conditions.

### T10. CI must not be weakened (Medium)

Ways the change could weaken CI: an escape hatch (`DB_LOCK_SKIP`, `--no-lock`, "skip when `CI`"); an EXIT/INT/TERM trap
whose own last command or `exit 0` replaces a failing exit code; the busy path in verify.sh returning 75 or 0 instead of
1; a guard that returns early when `CI` is set; the lock line counted as a PASS.

**Control:** AC12 (no switch, grep), AC15 (same check lines), and **AC40**: exit codes are preserved through release
(`<cmd>`'s code; 130 on SIGINT, 143 on SIGTERM; verify FAIL stays 1; busy in verify is 1 with or without `CI`); the
guard blocks in the two configs read no env var except `DB_LOCK_TOKEN`; the only `DB_LOCK_*` names in the four files
are `DB_LOCK_TOKEN` and `DB_LOCK_WAIT_SECONDS`. In CI only `verify.sh` runs Vitest and Playwright (ci.yml read), so the
guards pass there via verify.sh's token.

### T11. Orphaned job after a signal (Medium)

If `db-lock.sh` gets SIGTERM (an agent's tool timeout kills the shell) and releases the lock at once, `<cmd>` (e.g.
Playwright with its web server) may keep running against the stack; the next job takes the lock and resets the DB under
it. Ctrl+C in a terminal reaches the whole foreground group; a SIGTERM to the script's PID doesn't.

**Control (AC41):** on SIGINT/SIGTERM the script forwards the signal to `<cmd>`, waits up to 10 s, sends SIGKILL if it
is still running, and only then releases the lock. Grandchildren that detach (`cmd &`, daemons) are not tracked
(residual R4; `setsid` and process groups aren't portable to Git Bash).

### T12. Denial of service (Low)

- **Wait bound:** brief AC2/AC4 cap it at 3600 s and validate it (T3). Fine.
- **Hung holder:** a live holder is never broken automatically (breaking it is the task-3 failure). `status` shows the
  holder's age and the absolute lock path (AC42), so the person can kill the job or remove the lock. Residual R2.
- **Other-host lock:** never removed (correct, AC9); the person removes it by hand (brief step 3).
- **Busy-spin:** the wait loop sleeps at least 1 s between attempts (AC42; code-review item).
- **Starvation:** no queue or fairness; acceptable between cooperating agents (the person asked for one job at a time).
- **Log dirs pile up** (Q5): small text logs; OS temp cleanup. Accepted.

### T13. Host and user names in the pasted summary line (Low)

verify.sh's last line "is the summary to paste into the task brief" (its header). Brief AC13 makes the busy last line
`... held by pid <pid> on <host> since <time>, <worktree>)`: the host name and an absolute path (on Windows
`C:/Users/<name>/...`) would go into the public repo when an agent pastes it. **Control (AC43):** the last line names
the PID, the time and only the base name of the holder's worktree; host and full path stay on the busy line above it.
This amends AC13's last-line text.

### T14. PID reuse, clock skew (Low, fail-safe)

PID reuse makes a dead holder look alive: the lock is treated as held (busy), never removed wrongly; the person
removes it by hand (brief AC24 says so). Clock skew matters only for rule (b) (no record, 60 s): handled by AC32 (future
mtime = young). The record's start time is informational only and never used for staleness.

### T15. Bypassing the guards (Low, accepted)

`npx vitest --config other.ts`, `npx playwright test -c other.ts`, `node` scripts and raw `npx supabase db reset`
skip every check. The guards stop the *default* commands an agent copies; AGENT_RULES and the orchestrator's after-merge
note ("never call `supabase db reset` / `start` / `stop` directly") are the rule. AC24's "can't catch" list must also
name "a runner started with another config file". Residual R1.

## 4. Answers to the brief's open questions (security's view)

- **Q1 (A or B):** A is fine for security. Note: B wouldn't remove the need for a lock (two jobs in one worktree).
  The "second clone shares the stack" gap (R5) exists in A; it could be closed later by keying the lock on the stack
  (`project_id`) in a per-user directory instead of the git common dir. Not needed now.
- **Q2 (auto-restart):** agree with the default, with AC39 (never `--no-backup`, `--all`, `--project-id`; only under
  the lock).
- **Q3 (wait bound):** agree (600 s default, 0-3600).
- **Q4 (Vitest guard):** agree; it adds no risk (AC30, AC34, AC40 apply to it).
- **Q5 (old log dirs):** agree to keep them. If a cleanup is added later, it may delete only dirs matching its own
  `mktemp` pattern, owned by the user, not symlinks, and never the current run's dir.

## 5. Residual risks (accepted unless the person says otherwise)

| # | Risk | Why accepted |
|---|------|--------------|
| R1 | A same-user process can read a live holder's env, delete the lock, use another config file or call the CLI directly. | Same trust boundary; the lock is an accident guard. AC24 documents it. |
| R2 | A hung live holder blocks every job until a person acts. | Breaking a live lock would recreate the task-3 failure; `status` shows age and path (AC42). |
| R3 | PID reuse keeps a dead holder "alive" (Windows more often). | Fails safe (busy); manual removal documented. |
| R4 | Detached grandchildren of `<cmd>` outlive the lock. | No portable process-group control in Git Bash; AC41 covers the direct child. |
| R5 | A second clone of the repo (own git dir) shares the stack but not the lock. | Brief AC24 documents it; optional later fix in section 4 Q1. |
| R6 | The per-run DB log holds `supabase start` output with local stack keys. | 0700 / per-user temp dir; local keys only; same as today minus the fixed path. |

## 6. Handoff notes for builders

- **devops-cicd:** AC30-AC43 (brief section G) are part of the build. Put the record write/read in two functions
  (write: sanitize, temp file, `mv`; read: `IFS= read -r`, exact keys, duplicates = malformed, regex-validate). Hash
  with `sha256sum` or `shasum -a 256`. Compute paths with the four `GIT_*` variables unset in a subshell. Put the
  breaker logic in one function. The signal trap forwards to the child, waits, then releases, then `exit 130/143`.
  Write the "contract for qa-test" entry including: the record's field names, how to fake another host
  (different `uname -r` value), how to make a malformed record.
- **qa-test:** for AC30, `<cmd>` writes `$DB_LOCK_TOKEN` to a test file; then grep every file under the git common
  dir and all captured output for it. AC34 fixtures: command words with `\n`, `\r`, `\e]0;x\a`, `$(touch <marker>)`,
  backticks; a worktree path with a space, `'` and `$(...)`; assert the marker file never exists. AC33/AC41 timing:
  have commands append `start <ts>` / `end <ts>` to a shared file and check intervals don't overlap. Linux runs the
  signal and symlink tests; Git Bash junction/symlink and Ctrl+C behaviour go into AC26's manual check.
- **code-reviewer / security gate:** reject any new env var or flag that skips or relocates the lock, any `eval`/`source`
  of a record, any arithmetic on an unvalidated value, any `rm -r` without `${VAR:?}`, any `supabase` flag from AC39's
  list.
