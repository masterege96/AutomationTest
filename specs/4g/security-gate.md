Result: PASS

# Task 4g security gate, round 2 (head `2f22415`)

Author: security (Gate), 2026-12-03, round 2. Fresh context. Reviewed `git diff abfde74..HEAD`: `scripts/db-lock.sh`
(`0dfaae9` review S1 retry + N3 empty log dir removal, `0eb7ee5` N1 cleanup of the own record-less lock dir),
`tests/integration/db-lock.test.ts` (`3a4a647`, `0874177`), `specs/4g/review.md`, `tasks/4g/TASK_BRIEF.md` (AC26).
`scripts/verify.sh`, both runner configs and `verify-fixes.test.ts` are unchanged since round 1.

## Round 2 results

| Check | Result |
|-------|--------|
| `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts` (Linux) | **65 passed**, rc 0, 46 s; `status` free afterwards; worktree clean. |
| AC26 (brief, orchestrator handoff) | Git Bash on the person's PC at `0874177` (script as at head): 56 passed, 0 failed, 9 skipped (Linux-only); Ctrl+C on `run -- sleep 60`: exit 130, lock free, child gone. |
| Static greps (head) | Unchanged: no `eval`/`source`, no data-destroying flags; new `rmdir` calls use `${VAR:?}`; still only `DB_LOCK_TOKEN` and `DB_LOCK_WAIT_SECONDS`. |

## Round 2 review of the changes

- **S1 retry (`try_take`, db-lock.sh ~311-337): bounded, no second holder.** The loop is a fixed `for attempt in 1 2 3`;
  "mkdir failed and nothing at the path" twice in a row is `fatal` (exit 1; verify FAIL), and any other outcome
  returns 1 to `acquire`, which sleeps 1 s and ends in `busy` after `DB_LOCK_WAIT_SECONDS`. So no unbounded loop. The
  lock is still only ever taken by a successful atomic `mkdir`, and `OWN=1` is set only after that `mkdir`; the retry
  adds no path that takes the lock without it. Dropping `[ "$attempt" = 1 ] || return 1` only allows another `mkdir`
  attempt after a breaker removal, still under the AC33 breaker + byte-identical re-read. `check_lock_paths` (symlink
  refusal) still runs at the top of every attempt. A spurious double vanish fails closed (exit 1), never PASS.
- **N1 (`release`, ~371-382): can't remove another job's lock or a non-empty dir.** The branch runs only when
  `OWN=1` (this process's own `mkdir` succeeded), `RECORD_WRITTEN=0` (its record was never moved into place) and the
  record read now is `none`; a symlinked lock returns earlier. It deletes only plain files matching `holder.tmp.*`
  (`rm -f`, no `-r`), then `rmdir -- "${LOCK:?}"`, which can't remove a non-empty dir. A lock owned by another job
  would have a record (state `ok`/`malformed`) and is left with the "replaced" line. The only theoretical overlap
  (this job stalled > 60 s between `mkdir` and its record, another job broke it as stale and is itself between
  `mkdir` and record) would at worst delete that job's temp record, making its `mv` fail -> it exits 1 without
  running `<cmd>`: fail-safe, no data risk. The failure path of `write_record` still sets `OWN=0` before its own
  `rm -rf`, so N1 doesn't double-remove.
- **N3 (`drop_unused_log_dir`): `${VAR:?}`-safe.** Guarded by `[ -n "$VERIFY_LOG_DIR" ]`, uses
  `rmdir -- "${VERIFY_LOG_DIR:?}"` (empty dirs only, no `-r`), set only in `--verify` mode from `--log-dir`, and called
  only on `fatal`, `busy` (verify mode) and `usage_error`, all before `<cmd>` starts. Exit codes are unchanged
  (`return 0`, then the existing `exit 1`/`exit 2`). Someone calling `run --verify --log-dir <empty dir>` by hand
  could have that empty dir removed on busy; harmless (Info).
- **Tests' `BASH_FUNC_*%%` wrappers: no leak, no weakening.** They are added only through `env(...)` extras of five
  specific spawns (AC2/AC3/AC42 attempt counting, AC33 breaker gate, S1 vanish gate, N1 mktemp gate); `env()` copies
  `process.env` and never mutates it, so other tests, the static checks (read the file from disk) and CI's own
  verify.sh run never see them. Each wrapper ends in `command mkdir`/`command mktemp "$@"`, so the script's real
  behaviour is kept; they only add gates/logging at the race points under test. Inheriting an exported function into
  the real script is a same-user environment change (residual R1), not an accident path.

## Round 2 findings

| # | Severity | Finding | Owner | Blocks? |
|---|----------|---------|-------|---------|
| R2-1 | Info | A double "mkdir failed, path empty" race (two releases in a row during one wait) ends the job with exit 1 instead of retrying. Fails closed; rare. | devops-cicd | No |
| R2-2 | Info | AC38's "Git Bash junction/symlink checked by hand in AC26" is not named in the AC26 record (the signal and test runs are). Linux tests cover the control; record the junction check on the next Git Bash pass. | orchestrator | No |

Round-1 findings F1 and F2 (Low, follow-ups) are unchanged by this round; F5 is closed (AC26 recorded).

---

# Round 1 (head `77d674d`, commit `abfde74`)

# Task 4g security gate: local test lock, per-run log dir, stack-origin check, runner guards

Author: security (Gate), 2026-12-03. Fresh context. Reviewed `git diff origin/main...HEAD` (base `5e78b8a`, head
`77d674d`, PR #30) line by line, with most attention on `scripts/db-lock.sh` (new, 612 lines) and `scripts/verify.sh`.
Read: `roles/security.md`, `rules/security-baseline.md`, `ORCHESTRATOR.md` 3/3a, `tasks/4g/TASK_BRIEF.md` (AC1-AC43,
all handoffs), `specs/4g/threat-model.md` (T1-T15). No Docker, no network, no production; no code edited.

## Automated results

| Check | Result |
|-------|--------|
| Touched tests, under the lock: `bash scripts/db-lock.sh run -- npx vitest run tests/integration/db-lock.test.ts tests/integration/verify-fixes.test.ts` | **2 files, 253 passed** (db-lock 62, verify-fixes 191), rc 0, 51 s, Linux. `status` before and after: `free`. |
| Secret scan | Diff grep for JWT / `sb_secret_` / `service_role=` / password literals: only the test sentinels (`SENTINEL_SR`, `SENTINEL_JWT`) and comments. `gitleaks` is not installed here; the CI `secrets` job runs it. |
| `npm audit` | Not run (no network). `package.json` and the lockfile are unchanged in this diff, so the dependency set is the one already on `main`. |
| Supabase security advisors / RLS check | N/A: no migration, no `supabase/**` change. |
| Static greps (head) | `db-lock.sh` and `verify.sh`: no `eval`, `source`, `. <file>`, `--no-backup`, `--all`, `--project-id`, `docker volume`, `docker rm`; `db-lock.sh`: no `db reset`, `supabase.co`, `--linked`, `--db-url`, `SUPABASE_ACCESS_TOKEN`. Only `DB_LOCK_` names in the four files: `DB_LOCK_TOKEN`, `DB_LOCK_WAIT_SECONDS`. Every `rm -r` uses `${VAR:?}` (db-lock.sh lines 275, 283, 297, 312, 361, 577). Guard blocks read only `process.env.DB_LOCK_TOKEN` (vitest.config.ts:63, playwright.config.ts:64). |
| CI cannot silently skip checks | `ok`/`bad`/`skip`/`run_script` call list of `verify.sh` on `origin/main` vs head: identical (52 calls; the 2 extra regex hits on head are `case` labels `"ok "*)` / `"bad "*)`, not checks). The summary block (`exit 0` only when `FAIL == 0`, else `exit 1`) is unchanged. `skip ... required` still becomes FAIL in CI. `--no-db` is still FAIL in CI. |

## Baseline rows

| Row | Applies | Control (file:line) | Abuse test | Result |
|-----|---------|---------------------|------------|--------|
| 1, 2, 4-12 | N/A (confirmed: no route, UI, data model, payment, single-use item, role, AI, HTML or upload) | - | - | - |
| 3 (keys in output, hygiene) | Yes | `db-lock.sh:569-578` restart-stack CLI output only to a `mktemp -d` log, tail printed only on failure, dir removed on success; `verify.sh` `db_step` appends to `$LOG_DIR/verify-db.log` only; origin check uses `supabase status` exit code only (`db-lock.sh:383`), never `status -o env` | "AC36: stack keys ... never reach output ..." | pass |
| 13 (secrets) | Yes | Log dir `mktemp -d` + umask 077, no fallback (`verify.sh` `new_log_dir`/`no_log_dir`, `new_log`); record has no env values, masked command (`db-lock.sh:214-240`), mode 0600 (`:204-209`), lock dir 0700 (`:308`); token never printed or stored (`:94-100`, `:369-379`, record holds `token_sha256` only) | "AC35/row 13 ...", "AC14/AC37/AC43 ...", "AC30 ...", "AC37 ..." | pass |
| 14 (production) | N/A (confirmed) | No production URL/ref/token; static grep | "AC39/row 14 ..." | pass |
| Gate integrity (L11 spirit) | Yes | See T1, T5, T10 below | AC11, AC12, AC15, AC30, AC31, AC40 tests | pass |

## Threats T1-T15: control present in the code

| # | Verdict | Evidence (head) |
|---|---------|-----------------|
| T1 lock bypass / token | Holds | 256-bit token from `/dev/urandom` via `od` (`:94-100`); record stores `token_sha256` only (`:205`); `holding` requires `^[0-9a-f]{32,128}$` then SHA-256 equality with a well-formed record (`:243-253`); token goes to the hash tool on stdin via builtin `printf` (not on any argv); `status`/busy lines print no token or hash; a non-holding `run` exports its own new token (`:378`), so a forged value never reaches `<cmd>`. Guards: same regex + `createHash` compare, record parsed as text. Nested `run`/`verify.sh` proceed only on `held` (`verify.sh` line ~52). |
| T2 / T14 stale removal | Holds | Same host = `uname -n` + `-s` + `-r` all equal (`:264`); malformed (missing/duplicate/unknown key, bad pid/hash/time, symlink or non-file `holder`) = held, never removed (`:175-200`, `:266`); no-record rule uses mtime > 60 s, future mtime is negative age = held (`:108-112`, `:265`); `pid_alive` = `kill -0` or `ps -p` (EPERM on another user's PID counts as alive, fail-safe). Record write is temp file + `mv` (`:202-210`); failure releases and exits 1 before `<cmd>` (`:310-314`). |
| T4 breaker race | Holds | Removal only in `break_stale` under the `mkdir` breaker, after a re-read whose state and raw bytes equal the judged ones and that is still stale (`:287-302`). Stale breaker > 60 s removed and retaken (`:274-277`); see finding F3. |
| T5 GIT_* redirection | Holds | `git_clean` unsets `GIT_DIR`, `GIT_COMMON_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` in a subshell (`:135`); paths made physical with `cd -P && pwd -P` (`:141`); guards discover `.git`/`commondir` from `cwd` without git or env. Any other git env that breaks discovery makes `rev-parse` fail -> `fatal` (exit 1, verify FAIL): fails closed. |
| T3 injection | Holds | Every recorded value passes `sanitize` (control chars -> `?`, `:77`); one line per field; records read by parameter expansion with exact keys, never `source`/`eval` (`:175-200`, `:398-414`); `DB_LOCK_WAIT_SECONDS` regex-checked before any arithmetic (`:162-169`); PIDs regex-checked before `kill`; mtimes/epochs regex-checked before `$(( ))`; origin path only `[ -d ]`/`[ -f ]`/`cd -P` for canonicalisation, nothing executed from it, restart runs from the current worktree; guards never import/eval the record and make no git call. |
| T6 masking | Holds per AC35 | `mask_command` (`:214-240`) implements all four AC35 rules and the 300-char cut; applied before the URL rule so `postgres://u:pw@h/db?x=1` is masked too. Gaps beyond AC35: finding F2. |
| T7 stack keys | Holds | See row 3. `verify.sh` never echoes CLI output on success; `record-origin`/`stack-origin` print paths only. |
| T8 symlinks / TOCTOU / rm | Holds | `check_lock_paths` rejects a symlink or non-dir at lock and breaker before every take/breaker step (`:154-160`, `:272`, `:307`); `rm -rf -- "${X:?}"` without trailing slash removes a link, not its target; `holding`/`release`/`release_breaker` refuse a symlinked lock/breaker; origin written via `mktemp` + `mv` after removing a symlink (`:428-435`). verify.sh `--log-dir` is honoured only while holding and only for an existing, non-symlink dir owned by the user; otherwise a fresh `mktemp -d`. Remaining TOCTOU windows need a same-user process racing the script (out of scope, R1). |
| T9 data-destroying commands | Holds | Restarts call plain `stop` then `start` (`:570-571`; `verify.sh` `db_restart`); `record-origin` requires holding; `db reset` only after the lock is taken (verify.sh runs entirely inside `db-lock.sh run --verify`). |
| T10 CI weakening | Holds | No skip switch: `verify.sh` either holds (token) or `exec`s into `db-lock.sh run --verify`; there is no third branch and no `CI` test in the lock path. Exit codes: `exec` makes verify.sh's code `db-lock.sh`'s, which is `<cmd>`'s (`:474`, `:492`); EXIT trap (`on_exit`) never calls `exit`, so it can't replace the code; busy in verify mode = `exit 1` with the FAIL summary line (`:340`), never 0 or 75; bad wait value = 2; symlink / unwritable record / no git = 1. Guards have no `CI` branch; in CI they pass only through verify.sh's token (fail closed otherwise). Check list identical (above). |
| T11 signals | Holds for INT/TERM/HUP | Traps set `sig`; `<cmd>` and its descendants (ps snapshot) get the signal (INT also TERM, since a background child ignores SIGINT), up to 10 s, then SIGKILL, then release; exit 130/143/129 (`:467-492`). SIGKILL of the script itself: finding F1. |
| T12 DoS | Holds | Wait bound 0-3600 validated; loop sleeps 1 s (`:344-353`); age shown in `status` and busy line. |
| T13 pasted line | Holds | verify busy summary: PID, time, worktree base name only (`:331-332`); host and full path only on the busy line. |
| T15 guard bypass | Accepted (R1) | Header "what this can't catch" lists raw CLI, second clone, other config file, PID reuse (`:40-45`). |

## Findings

| # | Severity | Finding | Owner | Blocks? |
|---|----------|---------|-------|---------|
| F1 | Low | **SIGKILL of `db-lock.sh` orphans `<cmd>` and the lock becomes "stale".** The holder PID is the script's; if only the script is SIGKILLed (an outer timeout that kills one PID with -9), `<cmd>` keeps running and the next job removes the lock as stale (dead PID) and can `db reset` under it. Reproduced in a scratch repo: `run -- sleep 30`, `kill -KILL <script pid>`, then `DB_LOCK_WAIT_SECONDS=0 run -- echo` printed `removed a stale local test lock ...` and ran while `sleep 30` was still alive. SIGKILL can't be trapped, so this is the same class as residual R4; T11/AC41 only cover INT/TERM. Suggested follow-up: record `<cmd>`'s PID as well (e.g. a `child_pid` field written after start) and treat the lock as live while either PID runs. | devops-cicd (follow-up task) | No |
| F2 | Low | **Masking gaps beyond AC35** (defence in depth only; AC35's rules are implemented as written). Still shown in the record and `status`: URL userinfo whose password contains a raw `/`, `?` or `#` (`https://u:p/w@h/x`), scheme-less `user:pw@host`, a short flag's value (`-p secret1`), and a bearer token passed as a separate word (`Bearer` -> `***`, the next word `tok` is kept). The record sits in a 0700 lock dir, so exposure is the user's own terminal/agent transcript via `status`/busy line. Follow-up: mask the word after a `bearer` word, and mask everything between `://` and the last `@` before the host. | devops-cicd (follow-up) | No |
| F3 | Info | A breaker held for more than 60 s by a stalled job can be taken over by another job (interpretation 7). Lock removal still needs the byte-identical, still-stale record, so a live lock is never removed; at worst two jobs both remove the same dead lock, and `mkdir` still gives one winner. Accepted. | - | No |
| F4 | Info | `mask_command` uses `${w,,}` (bash 4+). Fine on Linux and Git Bash (bash 5); on macOS `/bin/bash` 3.2 the script would error (fails closed: no lock, `<cmd>` not run). Not a supported platform in the brief. | devops-cicd | No |
| F5 | Info | AC26 (Git Bash run, Ctrl+C, junction/symlink at the lock path) is still open and is the only proof of the signal and symlink controls on the person's Windows PC; the Linux tests cover them in CI. The orchestrator must record AC26 before the task moves to DONE; a code change from it re-runs both gates. | orchestrator / the person | No (tracked by AC26) |

No High or Medium finding. Merge-gate note: `scripts/**` is a protected path, so the PR needs the person's
`framework-change-approved` label after the last push that changed `scripts/**` (ORCHESTRATOR.md 3a); agents never add it.
