Result: APPROVE

# Code review: task 4f (production auth settings as code, `scripts/prod-auth.mjs`)

- **Role:** code-reviewer, 2026-12-03. Fresh context (not the builder's, not security's); judged from the repo,
  `tasks/4f/TASK_BRIEF.md` (ACs, scope, devops-cicd interpretations, qa-test coverage map), `specs/4f/threat-model.md`,
  `tasks/decisions.md` row 2026-11-25 "Production auth settings", the decision file
  `tasks/decisions/2026-12-03-4f-agents-no-production-access.md` and `git diff origin/main...HEAD`.
  `specs/4f/security-gate.md` (`af3ed2f`, `Result: PASS`) was committed concurrently and not relied on.
- **Branch:** `ci/4f-prod-auth-as-code`, code head `6229c14`, PR #27.
- **Run here:** `npx --no-install vitest run tests/integration/prod-auth.test.ts tests/integration/auth-config.test.ts`
  (Node 24.11.0): `Test Files 2 passed (2)`, `Tests 267 passed (267)` (prod-auth 246, auth-config 21). The tests pass
  also with `CLAUDECODE`/`AI_AGENT` set in the runner's env (spawned runs use a clean env, in-process runs inject one).
  `git diff --check`: clean; script and auth.json LF in index and worktree. No production, no network, no Supabase
  call; the pinned CLI binary was only searched as bytes. CI check status not read here (`gh` not permitted in this
  session): AC28's "required checks green" is for git-release / the merge-gate.

## Scope

`git diff --name-status origin/main...HEAD`: `rules/database-and-deploy.md` (M), `scripts/prod-auth.mjs` (A),
`supabase/production/auth.json` (A), `tests/integration/prod-auth.test.ts` (A), `specs/4f/threat-model.md` (A),
`tasks/decisions/2026-12-03-4f-agents-no-production-access.md` (A), `tasks/4f/TASK_BRIEF.md` (A),
`specs/4f/security-gate.md` (A). All within the brief's Allowed paths (`tasks/**` always allowed). No migration,
`supabase/tests`, seed, `config.toml`, `.github/**`, `package.json`/lockfile, `verify.sh` or `bootstrap-check.sh`
change; `tests/integration/auth-config.test.ts` unchanged. No new dependency: the script imports only `node:` modules.
Protected paths touched: `scripts/**`, `rules/**` (and `tasks/decisions/**` counts as code for the gate) -> the person's
`framework-change-approved` label after the last protected-path push.

## Values and units

- **auth.json vs `tasks/decisions.md` row 2026-11-25:** all 16 keys match runs 1-3 (run 1 values; run 2 fixes
  `rate_limit_verify` 5, `rate_limit_token_refresh` 150, `rate_limit_web3` 30; run 3 `rate_limit_otp` 10). Every key
  has `expected` = `target`; types are JSON integers / booleans / one string (row 8 = the CLI's `letters_digits`
  value, Assumption A1). No secret, URL, email or 20-letter run in the file.
- **Units vs the pinned CLI 3.2.0** (`node_modules/@supabase/cli-linux-x64/bin/supabase`, searched as text): every
  `cli_description` occurs verbatim, and each sits on the right config path (e.g. `otp_expiry` email "Number of seconds
  before the email OTP expires." vs the SMS one; `enable_confirmations` email vs phone). "per hour" only on
  `sms_sent`/`anonymous_users`, "per 5 minutes" only where the text says "in a 5 minute interval", "seconds" only on
  `otp_expiry`. All 16 API key names occur in the binary's API schema. The API schema's
  `password_required_characters` enum also allows `""`; the script's AC36 set excludes it (correct).

## Acceptance criteria vs code and tests

| AC | Code (`scripts/prod-auth.mjs` unless named) | Tests | Verdict |
|----|------|-------|---------|
| AC1-AC3, AC6 | `supabase/production/auth.json` | AC1 (+ scan negative control), AC2, AC3 (+ L24 negative control), AC6 | OK |
| AC4 | - (test reads the binary as bytes) | AC4 + negative control | OK (verified independently above) |
| AC5 | `cli_mapping` on rows 8/10 (interpretation 6) | AC5 + negative controls | OK |
| AC7 | `:540-551`; version regex `:256` | 3.3.0, 3.1.9, unreadable; real 3.2.0 control | OK |
| AC8 | `keyState` `:271-278`, refusal `:636-642` | other, missing, null, `"5"`, `1` for true, 5.5; count control | OK |
| AC9, AC36 | `validateAuthFile` `:208-249`, `ALLOWED_KEYS` `:61-78` (= T5 table) | 8 causes; 53 bound edges; forbidden keys | OK |
| AC10, AC12 (flags) | `parseArgs` `:154-176`; guards before it `:507-515` | 9 bad refs, unknown/positional/token flags, CLI entry | OK |
| AC11, AC33 | `:179-192`, `:507-515` | each var x values, CLI entry, negative controls | OK |
| AC12-AC14, AC34 | `:568-608`, `tokenProblem` `:263-268` | env/prompt/no TTY/no setRawMode, shape/format forms, leak search on every run | OK |
| AC15, AC35 | `apiRequest` `:357-402` (single call site), crash handlers `:786-801` | mock flags every URL/method/header; 302, redirect error, timeout, leaky error, CLI crash | OK |
| AC16, AC17 | `:644-656` (exit 3 on pending) | AC16, AC17 | OK |
| AC18 | only managed keys reach `fmt`; AC38 prints a count only | 6 paths + negative control | OK |
| AC19 | TTY check before token `:563`; exact `yes` `:679` | 7 non-yes answers, 3 yes line ends, no TTY, 5 skip flags | OK (see R1) |
| AC20 | body = pending keys only `:701-702`; GET,GET,PATCH,GET | `toStrictEqual` body, order, unknown key never sent | OK |
| AC21 | `:705-739`, no retry | PATCH 500/403, partial re-read | OK |
| AC22 | `:659-669` | AC22 | OK |
| AC23, AC40 | no `child_process`, `node:` only, URLs from `import.meta.url` `:46-48` | readFileSync spy, static scans, decoy files in cwd | OK |
| AC24, AC39 | `decisionBlock` `:326-344` | block last, fields, hashes, no path/user/host | OK |
| AC25 | `failureText` `:123-142` | each status, network, non-JSON | OK |
| AC26 | header `:1-30` | AC26 | OK |
| AC27 | rule 4 + auth row (below) | text + branch diff = only those 2 lines | OK |
| AC28 | - | auth-config unchanged and passing; literal scan | OK here; CI/gitleaks on the final head |
| AC37 | `:684-698` (managed keys, canonical compare, presence) | 3 changes, second GET failing | OK |
| AC38 | `countOtherChanges` `:308-319`; unknown path `:708-720` | count only, re-read 500/429/network/timeout, PATCH timeout + failing re-read | OK (see R2) |
| AC41 | `state.revokeLine` `:491-495`, before the block, `bail` `:786-796` | 10 refusal/failure paths, success paths, CLI crash x2, SIGINT | OK |
| AC29-AC32 | live, the person after merge | - | pending |

**Correctness notes checked:** state classification requires same JSON type before value comparison, so `1`/`true`
and `"5"`/`5` are `unexpected`, a non-integer `5.5` too; `expected` is not bounded (T5) but must share the target's
type. Exit codes: 0 ok/applied/nothing to change, 1 every refusal/failure/abort, 2 usage, 3 pending (check only).
Refusal order: help, agent guard, Node guard, usage, file, CLI version, apply-needs-TTY, token: everything before a
token read or a request, as the ACs require. The CLI version check reads only `package.json` text. The PATCH body is
built from `pending` rows only, which can only hold allowlisted keys within bounds. AC37 compares presence plus a
canonical form, so a key that disappears or changes type also refuses. AC38's count covers added, removed and changed
non-managed fields, names and values never printed. A failed PATCH is `FAILED` even if the re-read is all at target
(interpretation 7): fail safe, accepted.

**Interactive input:** the hidden prompt reads raw, stops at the first `\r`/`\n` and drops the rest of that chunk
(verified here: `<token>\ryes\n` in one chunk -> the `yes` is dropped, the confirm reads EOF, aborted). Echo is
restored in `finally`, in `main`'s `finally`, in `bail` and on `exit`. Ctrl+C at the cooked confirm prompt arrives as
SIGINT -> `Aborted` + reminder. A stray Enter after the token (e.g. a paste with a line end plus Enter) is read as an
empty confirm -> abort (fail closed). Type-ahead: verified that a `yes` typed while the first GET is pending is taken
as the answer and the PATCH is sent (R1).

**devops-cicd interpretations (brief Handoff 1-10):** all acceptable. (1) no block after AC8/abort/AC37: nothing was
recorded or changed, and step 5 tells the person to send the printed table; (2), (3), (4), (5), (6), (7) are within
the ACs' wording; (8) is a real live risk, correctly left to AC32; (9) see R1; (10) followed by qa-test (`newRef`).

**Tests can fail:** negative controls exist for AC1, AC3, AC4, AC5, AC7, AC9, AC14, AC15 (the mock itself), AC18,
AC33, AC34, AC40; every in-process run asserts no token, slice, header value or ref in the output and no AC15/AC35
violation; the mock throws on an unplanned call, so a missing guard (AC37, AC19, AC22) surfaces as an extra call.
qa-test's mutation check (brief Handoff) and the 3 tests that failed before `6229c14` show the suite bites. Only the
three branch-diff tests skip, and only without `origin/main`; one SIGINT test skips on Windows (CI is Linux).

**Rule 4 vs decision file:** `rules/database-and-deploy.md:24` replaces "Agents get read-only database access to
production" with the decision file's text word for word ("Agents never access production, read-only included (no
database connection, no Management API token, no dashboard, no production tools); only CI jobs with their own narrow
credential (like the drift check's read-only `drift_reader` role) and the person do."), then adds the person's
read-only `SELECT`s plus check mode, and auth changes only via `--apply` with a reviewed `auth.json` (AC27 a). The
auth row `:47` names the file and script for the managed keys and the dashboard for the rest, SMTP still mandatory
(AC27 b). Nothing else in the file changes. AGENT_RULES 13 / baseline row 14 left for a later framework PR, as the
decision file says.

## Findings

| # | Severity | File:line | Finding | Owner |
|---|----------|-----------|---------|-------|
| R1 | nit | `scripts/prod-auth.mjs:676-679`; `tasks/4f/TASK_BRIEF.md:443-444`, `:461-463` | Type-ahead (interpretation 9): a `yes` typed before the confirm question (e.g. while the first GET is pending) is read as the answer and the PATCH goes out without the C5 comparison; reproduced in-process. It needs a deliberate `yes`, so not a code change now (no portable flush). Add one line to C5 / step 7: "type nothing until `Type yes to change these <n> keys` appears; if you typed anything early, press Ctrl+C and start again." `tasks/**` only, doesn't stale the gates. | orchestrator |
| R2 | nit | `scripts/prod-auth.mjs:704-739` | A PATCH that **times out or hits a network error** but is followed by a successful re-read is reported as definite `before -> after` rows (`NOT AT TARGET`) with no `production state unknown` line, although the write may still land after the re-read. Threat model T7 says a PATCH timeout is "treated the same way" as a failed re-read; AC38's wording only requires it when the re-read fails, so the code meets the AC. Fail safe (FAILED, exit 1, no retry). Suggest for a later change: also print `MSG.stateUnknown` when `patch.kind` is `timeout` or `network`. Track in `tasks/4f/lessons.md`. | devops-cicd (later) / orchestrator (tracking) |
| R3 | nit | `tests/integration/prod-auth.test.ts` | Untested input paths: hidden-prompt backspace (`\x7f`/`\b`), `\x04` on an empty line, the rest-of-chunk drop (`<token>\ryes\n` must abort, the main type-ahead defence), and the CLI entry's SIGINT after the PATCH (`FAILED: interrupted after the change was sent` + state unknown, `:799-801`). Each was checked by reading (and the chunk drop by a run here); add tests when the file is next touched. | qa-test (later) |
| R4 | nit | `tasks/4f/TASK_BRIEF.md:351`, `:424-426` | Out of scope still lists "The rule 4 sentence ..." and the Handoff note to the person says it is "worth aligning in a later framework PR", but this PR replaces that sentence per the person's decision (card 2026-12-03 11:03 UTC, decision file). Strike or annotate both lines with the decision file so git-release's PR body and the label reflect it. | orchestrator |
| R5 | nit | `tasks/4f/TASK_BRIEF.md:5`, `:461-463` | State still `SPEC_READY` (set `IN_REVIEW`). Step 7 doesn't say what to do after an `--apply` that prints `FAILED` or `production state unknown`; add "send the block and the lines above it to the orchestrator, change nothing, don't re-run `--apply`; run the check mode when asked" (the script's line says it, the steps should too). | orchestrator |
| R6 | info | `scripts/prod-auth.mjs:134` | The timeout text uses `REQUEST_TIMEOUT_MS` (30 s), not the injected `deps.timeoutMs`; only tests inject a different value, so the person always sees the true 30 s. No change needed. | - |

No blocker, no should-fix. The open questions Q1-Q5 stand at their defaults; the live checks AC29-AC32, the
`roles/README.md` / protected-path entry for `supabase/production/**` (Q4) and AGENT_RULES 13 / baseline row 14
alignment are tracked in the brief and the decision file.

Before merge: the person's `framework-change-approved` label after the last protected-path push (`6229c14` changed
`scripts/prod-auth.mjs`); `verify`, `db-check`, `secrets` green on the final head; then `merge-gate` with this file
and `specs/4f/security-gate.md` committed after `6229c14`. R1, R4, R5 are `tasks/**` edits and don't make the gates
stale.
