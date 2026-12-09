Result: PASS

# Task 6b security gate: fix fix/6b-report-lag (head b5df869)

Date: 2026-12-09. Scope: `git diff origin/main..HEAD` (scripts/lib/gate-app.mjs `report` R4 check, fixture `listLag`, two R4 tests, TASK_BRIEF note).

## Findings

- R4 intact. A newer run is still caught: the loop breaks as soon as the list's largest id is >= the posted id, and any id > posted stops with "newer" exactly as before. The only behaviour change is that a list missing the posted run (largest id < posted, including 0) is read again instead of being reported as "newer"; GitHub check-run ids are increasing, so a smaller largest id cannot hide a newer run. A newer run the list itself lags on was equally invisible to the old single read; that run's own `report` checks itself. The per repo+PR lock is still held across the POST and the retries, so concurrent `report` runs still wait or exit 1.
- Fail-closed: if the posted run never appears after 0/0.5/1/2/3 s, `report` stops (exit 1) with its own message; it never claims success. Same posture as the old "newer" stop (the check run already posted stays on GitHub, as before).
- Token lifetime: the gate token (checks write, one repo) lives at most ~6.5 s longer; it is still revoked in `finally` on every path (T5 tests pass, including the error path). Installation tokens expire within an hour regardless; no concern.
- No new inputs, output or secrets: the message prints only numeric ids. No finding blocks.

## What I ran

- `git diff origin/main..HEAD`; read threat-model R1-R6 rows and `report`'s lock/finally.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/gate-app-report.test.ts`: 19/19 passed.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/gate-app-token.test.ts`: 25/25 passed.
- Mutation check: with origin/main's gate-app.mjs, both new R4 tests fail (the old "id 0" stop); restored, tree clean.

## Earlier gates

Result: PASS

# Task 6b security gate: fix fix/6b-token-shape (head c0a77e6)

Reviewer: security, 2026-12-09. Scope: `git diff origin/main..c0a77e6` (bfd47ae..c0a77e6, commits cc603d4 and
c0a77e6): `scripts/lib/gate-app.mjs` (`TOKEN_RE`, `tokenShape`, `tokenProblem` message, `mint` revoke-or-discard),
`specs/6b/threat-model.md` T2 row, `tasks/6b/TASK_BRIEF.md` note, `tests/integration/gate-app-fixture.ts`,
`gate-app-token.test.ts`, `onboard-customer.test.ts`. Re-review of c0a77e6 against the notes on cc603d4 (Low: T2 row
stale; Info: regex allowed 4100 characters vs the 4096 revoke limit; Info: up to 6 prefix letters shown).

## Earlier notes on cc603d4: resolved

- Low (T2 row stale): fixed. T2 now states `^ghs_[A-Za-z0-9_.-]{20,4092}$`, the shape-only description (2-4 letter
  prefix, length, character kinds), that a token with a space or newline is not sent back and the run says it could
  not be revoked, and the matching abuse tests. Matches the code.
- Info (4100 vs 4096): fixed. `TOKEN_RE` is `{20,4092}`, so an accepted token is at most 4096 characters. Checked:
  `ghs_` + 4092 passes the shape check, `ghs_` + 4093 is refused as "prefix ghs, 4097 characters".
- Info (6 prefix letters): fixed. `tokenShape` shows a prefix only for 2-4 letters followed by `_`; `abcde_...` shows
  "prefix none".

## Checks

- Secret leakage in messages: pass. A refused token appears only as `tokenShape` (prefix of 2-4 letters, length,
  character kinds); the value never reaches stdout or stderr. `revoke`'s catch prints `e.message`, but `api` reports
  network errors only by `esc(e.code)` and never the Authorization header or body. Tests assert stdout empty, no
  secret marks, and that "S3cr3tPart" is not in the output for space, newline, quote and wrong-prefix tokens.
- Header injection: pass. An accepted token is `ghs_` + `[A-Za-z0-9_.-]`: no space, CR/LF, quote, `:` or `@`, so it
  is safe in `Authorization: token ...`, on the stdout line and in a git credential or URL. A refused token is sent
  back only if it matches `^[\x21-\x7e]{1,4096}$` (printable ASCII, no space or control character). `"` and `\` are
  legal in a header value and Node's `http.request` accepts them, so sending one cannot split a header. Anything else
  (space, CR/LF, non-ASCII, over 4096, empty, not a string) is not sent and is reported as "thrown away, not used".
- Revoke safety: pass. The DELETE goes only to the fixed `API` + `/installation/token` with the token as its own
  bearer, so revoking can only kill that token. The run still stops (exit 1) whether the revoke worked or not; the
  token is never returned or printed. If the revoke fails, a note is printed and the token expires within an hour (T3).
- Threat-model T-rows: T2 is current (see above). T1 and T3-T5 are unchanged by this diff and still hold: `mint` still
  sends explicit `repository_ids` and `permissions`, the expires_at window is unchanged, and `token gate` is still refused.

## Findings

- Info: the "could not be revoked (it has a space, newline or other character a header can't carry)" note is also
  printed for a refused token that is printable but over 4096 characters, and for a missing, empty or non-string
  token, where there is nothing to revoke. The wording is slightly off in those cases. No security impact: the run
  still stops, prints nothing secret and does not use the token. Optional: word it as "can't be sent back".
- Info: no test covers the over-4096 printable token (not sent, "thrown away"). The logic is simple and was checked
  by reading it. Optional test.

No Critical, High, Medium or Low findings.

## Tests (one file each, `scripts/db-lock.sh run`, node 22)

- `tests/integration/gate-app-token.test.ts`: 25 passed
- `tests/integration/onboard-customer.test.ts`: 20 passed
- `tests/integration/gate-app.test.ts`: 281 passed
- `tests/integration/gate-app-report.test.ts`: 17 passed
- `tests/integration/gate-app-create.test.ts`: 15 passed
- Ad hoc `node -e` against `scripts/lib/gate-app.mjs`: `TOKEN_RE` boundary (4096 accepted, 4097 refused) and
  `tokenShape` prefix limits (4 letters shown, 5 shown as "none", null shown as "not a string but null").

## Earlier gates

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
