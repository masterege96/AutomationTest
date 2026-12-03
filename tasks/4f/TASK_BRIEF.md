# Task 4f: production auth settings as code (L24)

| Field | Value |
|-------|-------|
| State | DONE (PR #27, `2fe2656`; AC32 open until the first apply) |
| Owner role | devops-cicd (build: `scripts/prod-auth.mjs`, `supabase/production/auth.json`, the Q3 rules text); qa-test (tests: `tests/integration/**`) |
| Branch | `ci/4f-prod-auth-as-code` |
| Worktree | `../wt-4f-devops-cicd` |
| Depends on | 4e (DONE, merged); base `origin/main` at `5e60e33` |

## Request

Orchestrator, step 4 plan row 4f (`tasks/4/PLAN.md`), with the person's decision
`tasks/decisions/2026-11-25-4-step4-choices.md` item 3: "`supabase/production/auth.json` (values, no secrets) and
`scripts/prod-auth.mjs`, which the person runs (current -> new, confirm with "yes", re-read). The rules allow the
**person** (never an agent) to run read-only verification `SELECT`s against production."

Plan row 4f: "key-scoped Management API PATCH, units taken from the pinned CLI schema, refuses when a current value
isn't the expected one (default or last applied), shows current -> new, waits for "yes", re-reads and prints the
result for `tasks/decisions/`. Never `supabase config push`."

Sources: `tasks/lessons.md` L24; `tasks/decisions.md` row 2026-11-25 "Production auth settings" (runs 1-3);
`tasks/2b/TASK_BRIEF.md` dashboard checklist items 1-22; `tasks/3/TASK_BRIEF.md` release checklist R1-R10;
`specs/3/threat-model.md` section 4; `supabase/config.toml` `[auth*]`; the pinned Supabase CLI 3.2.0.

## Goal

The production auth settings that were applied by hand-run scripts in runs 1-3 live in the repo as one reviewed values
file. The person can check at any time, read-only, that production still has exactly those values (a drift check for
auth settings), and can apply a reviewed change to only the keys in that file, seeing every value with its unit before
typing "yes". The script never runs in CI or from an agent, never prints or stores the token, and refuses to change
anything when production holds a value nobody expected.

## Definitions (used by every AC)

- **The file**: `supabase/production/auth.json`. **The script**: `scripts/prod-auth.mjs` (Node 24, the pinned `.nvmrc`
  version; built-in `fetch` and `readline` only, no new dependency).
- **The endpoint**: `https://api.supabase.com/v1/projects/<ref>/config/auth`, `GET` (read) and `PATCH` (write). Named in
  the pinned CLI 3.2.0 as `v1GetAuthServiceConfig` / `v1UpdateAuthServiceConfig`. The base URL is fixed in the script.
- **Ref**: the production project ref, exactly 20 lowercase letters (`^[a-z]{20}$`, as in 4e's L12 check). Passed by
  the person as `--project-ref <ref>`; never hard-coded, never in the file, never in the script's output.
- **Token**: a Supabase personal access token, read from a hidden prompt or from the env var `SUPABASE_ACCESS_TOKEN`
  (AC12). Never an argument.
- **Managed key**: a key listed in the file's managed list. Each managed key has: the API key name, `expected` (the
  value production should hold now: last applied or known default), `target` (the value wanted), `unit` (text shown
  to the person), `cli_config_path` (the `config.toml` path the pinned CLI maps to this key, or `null` when there is
  none) and `cli_description` (the pinned CLI schema's description, verbatim, or `null`), plus a `source` note
  (2b checklist item, run number).
- **Key states** (computed per managed key from the GET response):
  - `at target`: current equals `target`.
  - `pending`: current equals `expected`, and `expected` differs from `target`.
  - `unexpected`: current equals neither `expected` nor `target`, or the key is missing, `null`, or of a different
    JSON type than `target`.
- **Check mode**: the default when no mode flag is given, or `--check`. Only GETs. **Apply mode**: `--apply`.
- **Decision block**: the block the script prints at the end of every successful read (check and apply), made to be
  pasted into a `tasks/decisions/` file (AC24).

## Acceptance criteria

Every AC from AC1 to AC28 is tested without production and without a network: Vitest tests under
`tests/integration/` run the real script with a mocked `fetch` (no real request can leave the process; an unmocked
call fails the test) and fixture tokens generated at run time (gitleaks scans history). Live ACs (AC29-AC32) are the
person's, after merge.

### A. The values file

- [ ] **AC1 (location, no secrets):** Given the branch, When `git diff --name-status origin/main` is listed, Then
  `supabase/production/auth.json` is added, it is valid JSON, and it contains no token, password, secret, key, SMTP
  credential, URL with credentials, email address or project ref (no 20-lowercase-letter run next to `.`, `@`, `:` or
  `/`). No file under `supabase/migrations/`, `supabase/tests/`, `supabase/seed.sql` or `supabase/config.toml` changes.
- [ ] **AC2 (exactly the keys of runs 1-3):** Given the file, Then its managed list holds exactly these 16 keys, each
  with `expected` = `target` = the value below (the value last applied, `tasks/decisions.md` row 2026-11-25), and the
  `unit` shown:

  | # | API key | Value | Unit (as shown) | `cli_config_path` | 2b item | Run |
  |---|---------|-------|-----------------|-------------------|---------|-----|
  | 1 | `rate_limit_sms_sent` | 30 | per hour | `auth.rate_limit.sms_sent` | 3 | 1 |
  | 2 | `rate_limit_anonymous_users` | 30 | per hour per IP | `auth.rate_limit.anonymous_users` | 4 | 1 |
  | 3 | `rate_limit_token_refresh` | 150 | per 5 minutes per IP | `auth.rate_limit.token_refresh` | 5 | 1, fixed in 2 |
  | 4 | `rate_limit_otp` | 10 | per 5 minutes per IP (sign-ups and sign-ins) | `auth.rate_limit.sign_in_sign_ups` | 6 | 3 |
  | 5 | `rate_limit_verify` | 5 | per 5 minutes per IP (OTP / magic link verifications) | `auth.rate_limit.token_verifications` | 7 | 1, fixed in 2 |
  | 6 | `rate_limit_web3` | 30 | per 5 minutes per IP | `auth.rate_limit.web3` | 8 | 1, fixed in 2 |
  | 7 | `password_min_length` | 12 | characters | `auth.minimum_password_length` | 10 | 1 |
  | 8 | `password_required_characters` | `abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789` | character sets (letters and digits) | `auth.password_requirements` (`letters_digits`) | 11 | 1 |
  | 9 | `password_hibp_enabled` | true | on/off (leaked-password check) | `null` (dashboard-only) | 12 | 1 |
  | 10 | `mailer_autoconfirm` | false | on/off; false = "Confirm email" on | `auth.email.enable_confirmations` (inverted) | 13 | 1 |
  | 11 | `security_update_password_require_reauthentication` | true | on/off | `auth.email.secure_password_change` | 14 | 1 |
  | 12 | `mailer_otp_exp` | 900 | seconds | `auth.email.otp_expiry` | 15 | 1 |
  | 13 | `mailer_otp_length` | 6 | characters | `auth.email.otp_length` | 16 | 1 |
  | 14 | `external_anonymous_users_enabled` | false | on/off | `auth.enable_anonymous_sign_ins` | 18 | 1 |
  | 15 | `security_manual_linking_enabled` | false | on/off | `auth.enable_manual_linking` | 19 | 1 |
  | 16 | `external_phone_enabled` | false | on/off | `auth.sms.enable_signup` | 20 | 1 |

  Numbers are JSON integers, on/off values JSON booleans, row 8 a JSON string.
- [ ] **AC3 (units from the pinned CLI, recorded):** Given the file, Then it records `cli_version: "3.2.0"`, and every
  managed key whose `cli_config_path` is not `null` has a `cli_description` copied verbatim from the pinned CLI 3.2.0
  config schema (e.g. row 5: "Number of OTP or magic link verifications that can be made in a 5 minute interval per IP
  address."). The `unit` text agrees with it: "per hour" only where the description says "per hour", "per 5 minutes"
  only where it says "in a 5 minute interval", "seconds" only where it says "Number of seconds" (L24).
- [ ] **AC4 (units proven against the pinned CLI):** Given the installed pinned CLI (`supabase` 3.2.0 and its
  platform binary package in `node_modules`), When the test runs, Then for every managed key with a `cli_description`
  the exact text is found in the pinned CLI, and the API key name is found in it as well; a text or key name missing
  fails the test with the key's name. (How the test reads the CLI is qa-test's choice; it never runs a CLI command
  that contacts Supabase.)
- [ ] **AC5 (same values as local and CI):** Given the file and `supabase/config.toml`, Then for every managed key
  whose `cli_config_path` is set in `config.toml`, the `target` equals the `config.toml` value after the CLI 3.2.0
  mapping (row 8: `letters_digits` -> the string above; row 10: inverted boolean). A key whose path isn't set in
  `config.toml` (row 16) or has none (row 9) is listed in the test as "no local value", by name. A future difference
  between local and production must be written into the file as an `exception` note on that key, which the test
  accepts only when present.
- [ ] **AC6 (not managed, listed):** Given the file, Then it has a not-managed list naming, without values, at least:
  custom SMTP and its keys (2b item 1, R2), `rate_limit_email_sent` (item 2, after SMTP), `smtp_max_frequency`
  (item 17, with SMTP), CAPTCHA (item 9, R5, task 3b), `site_url` and the redirect allow list (item 21, R3), email
  templates (R4), each with its reason and checklist item (Q1). The script never sends a not-managed key.

### B. Refusals and guards (fail closed)

- [ ] **AC7 (CLI version):** Given the installed `supabase` package version is not the file's `cli_version`, When the
  script starts in any mode, Then it prints `REFUSED: Supabase CLI <installed> is installed, auth.json units were
  checked against <cli_version>; re-check the units first` and exits 1 before any request. Same when the version can't
  be read.
- [ ] **AC8 (unexpected value, any mode):** Given a GET response in which any managed key is `unexpected`, When the
  script runs in check or apply mode, Then it prints a table of every managed key (key, unit, expected, target,
  current, state), then `REFUSED: production holds values nobody expected (<n> keys). Nothing was changed. Tell the
  orchestrator; don't edit auth.json to match.`, sends no PATCH, prompts for nothing and exits 1. One test per cause:
  other value, missing key, `null`, wrong type (e.g. `"5"` for 5, `1` for true).
- [ ] **AC9 (file errors):** Given a file that is not valid JSON, has a duplicate managed key, a managed key that is
  also not-managed, a `target` or `expected` of a different JSON type than the other, or a missing `unit`, Then the
  script prints `REFUSED: auth.json is not valid: <reason>` and exits 1 before any request.
- [ ] **AC10 (ref):** Given `--project-ref` missing, or not matching `^[a-z]{20}$`, Then it prints
  `usage error: --project-ref must be the 20-letter project ref (Project Settings > General)` without echoing the given
  value, and exits 2 before reading a token. Unknown flags, or `--check` with `--apply`, exit 2 the same way.
- [ ] **AC11 (never CI, never an agent):** Given any of the env vars `CI`, `GITHUB_ACTIONS`, `AI_AGENT`, `CLAUDECODE`
  is set (any value), When the script starts, Then it prints `REFUSED: prod-auth.mjs is run by the person on their own
  computer, not in CI or by an agent` and exits 1 before reading a token. (A guard against accidents, not a security
  boundary; security notes this.) No file under `.github/` references `prod-auth`.

### C. The token

- [ ] **AC12 (input):** Given `SUPABASE_ACCESS_TOKEN` is set and not empty, Then the script uses it and says
  `token: from SUPABASE_ACCESS_TOKEN`. Otherwise, when stdin is a terminal, it asks `Supabase access token (input
  hidden):` with echo off. When stdin is not a terminal and the env var is empty, it prints `REFUSED: no terminal for a
  hidden prompt; run it in PowerShell or cmd, or set SUPABASE_ACCESS_TOKEN` and exits 1 (it never reads a token from a
  pipe with echo on). The script reads no `.env` file and accepts no token argument (any `--token`-like flag: exit 2).
- [ ] **AC13 (format, nothing printed):** Given an empty token or one containing whitespace or a control character,
  Then it prints `REFUSED: the token is empty or has spaces or line breaks` and exits 1, without the value.
- [ ] **AC14 (never shown, never stored):** Given each test of this brief run with a generated fixture token, When its
  combined stdout and stderr are searched, Then the token, any 8-character slice of it and the `Authorization` header
  value appear nowhere; this includes the 401, 403, 404, 429, 500, network-error, invalid-JSON and PATCH-failure
  paths. The script writes no file (tests compare a temp working directory's file list before and after).
- [ ] **AC15 (only the endpoint):** Given every mocked call of every test, Then each URL is exactly the endpoint with
  the given ref, each method is `GET` or `PATCH`, the token is sent only as `Authorization: Bearer <token>`, and no
  base-URL flag or env var exists.

### D. Check mode (read-only drift check for auth settings)

- [ ] **AC16 (all at target):** Given every managed key is `at target`, When the script runs with no mode flag, Then it
  makes exactly one GET and no PATCH, prints one line per managed key (key, unit, current, `at target`), the
  not-managed reminder line `not managed by auth.json: <names>`, `No change sent (check mode).` and the decision block,
  and exits 0.
- [ ] **AC17 (pending change):** Given at least one key `pending` and none `unexpected`, Then check mode prints the
  same table with `pending: <expected> -> <target>` for those keys, `<n> change(s) pending; run with --apply to apply
  them.`, sends no PATCH and exits 3.
- [ ] **AC18 (the response stays private):** Given a GET response that also holds non-managed fields with
  secret-looking values (fixture SMTP password, external provider secret, hook secret, `site_url`), When the script
  runs in either mode, Then none of those fields' names or values appear in the output; only managed keys are printed.

### E. Apply mode

- [ ] **AC19 (current -> new, then "yes"):** Given some keys `pending` and none `unexpected`, When `--apply` runs, Then
  it prints a table of only the `pending` keys as `key | unit | current -> new` (plus a count of keys already at
  target), then asks `Type yes to change these <n> keys in production:`. Only the exact input `yes` (after trimming the
  line end) continues; anything else (`y`, `YES`, empty, end of input) prints `Aborted. Nothing was changed.`, sends no
  PATCH and exits 1. When stdin is not a terminal, apply mode refuses before the GET (`REFUSED: --apply needs a
  terminal to confirm`), so "yes" can't be piped. There is no flag that skips the question.
- [ ] **AC20 (key-scoped PATCH, then re-read):** Given the person typed `yes`, Then exactly one PATCH is sent whose JSON
  body holds exactly the `pending` keys with their `target` values (never an `at target`, not-managed or unknown key),
  then one more GET. The script prints, for each managed key, `before -> after` and `OK` when after equals `target`,
  and exits 0 only when every managed key is `at target` after the re-read.
- [ ] **AC21 (failed or partial write):** Given the PATCH returns a non-2xx status, or the re-read shows any managed key
  not at `target`, Then the script still re-reads (when the PATCH failed), prints `FAILED: <n> keys not at target` with
  the before/after table, prints the decision block marked `result: FAILED`, and exits 1. No retry.
- [ ] **AC22 (nothing to do):** Given every key `at target`, When `--apply` runs, Then it prints `Nothing to change.`,
  asks nothing, sends no PATCH, prints the decision block and exits 0.
- [ ] **AC23 (never config push):** Given the script, Then it never runs the Supabase CLI or any child process (no
  `supabase config push`, no `child_process`), and never reads `supabase/config.toml`.

### F. Output for the decision file

- [ ] **AC24 (decision block):** Given a successful read in either mode, Then the last lines are a Markdown block
  starting `<!-- prod-auth.mjs result -->` that holds: the UTC date and time, mode, `result:` (`no change`, `applied`,
  `pending` or `FAILED`), the CLI version, the first 12 hex characters of the file's sha256, and a table `key | unit |
  before | after` for all managed keys. It contains no ref, no token, no host name and no field outside the managed
  keys (AC14, AC18 apply to it).
- [ ] **AC25 (errors are plain):** Given HTTP 401 or 403, Then the script prints `FAILED: the token was refused (HTTP
  <code>): check that it is valid, not expired, and allowed to <read|change> auth settings`; 404: `FAILED: project not
  found (HTTP 404): check --project-ref`; 429: `FAILED: rate limited by the Management API (HTTP 429): wait a minute`;
  other non-2xx, a network error or a non-JSON body: `FAILED: <short reason>` with no response body. Each exits 1.

### G. Docs, rules, no regression

- [ ] **AC26 (header comment):** Given the script, Then its header comment says: who runs it (the person, on their own
  computer; never an agent, never CI); the two modes and exit codes (0 ok, 1 refused/failed/aborted, 2 usage, 3
  pending); how to pass the ref and the token; that it changes only the managed keys; to revoke the token after each
  run; where the result goes (a `tasks/decisions/` file). It points to this brief's "After merge" for the steps.
- [ ] **AC27 (rules text for decision item 3, Q3):** Given `rules/database-and-deploy.md`, Then only two places change:
  (a) rule 4 gains one sentence allowing the person (never an agent) to run read-only `SELECT`s against production to
  verify a change, and stating that production auth settings change only through the person running
  `scripts/prod-auth.mjs --apply` with a reviewed `supabase/production/auth.json`; (b) the "Auth emails, rate limits,
  CAPTCHA" row, Supabase-hosted column, names `supabase/production/auth.json` + `scripts/prod-auth.mjs` for the managed
  keys and the dashboard for the rest (custom SMTP still mandatory for real users). Nothing else in the file changes.
  This is the person's file: the `framework-change-approved` label approves the exact text (AGENT_RULES 18a).
- [ ] **AC28 (CI):** The PR's required checks `verify`, `db-check`, `secrets`, `merge-gate` are green on the final
  head; `tests/integration/auth-config.test.ts` still passes unchanged; gitleaks finds nothing in the file or the
  tests.

### H. Live checks after merge (the person; recorded by the orchestrator in a decision file)

- [x] **AC29 (first check run green):** After the person's steps 1-4 below, check mode against production prints 16
  managed keys, all `at target`, `No change sent (check mode).`, exit 0. This also confirms the values of runs 1-3,
  which so far are recorded only "as reported" (`tasks/decisions.md`). If it refuses (AC8), nothing changes; the
  orchestrator and the person decide per key from the printed table.
- [x] **AC30 (no secret in the record):** The decision block the person pastes holds no token, ref or host; the
  orchestrator checks it before committing the decision file.
- [x] **AC31 (token revoked):** The person revokes the token right after the run; the decision file says so.
- [ ] **AC32 (first apply, when one is due):** Not now: production already matches the file, so there is no change to
  apply. The first real `--apply` (e.g. the email rate limit after SMTP, or `mailer_otp_length` 8 if the person picks
  R6 (b)) is the live proof of the write path; its decision file records the block. Until then the write path is
  proven by AC19-AC22 with a mocked API only.

### I. Added by security (Design, 2026-12-03; `specs/4f/threat-model.md`)

Tested like AC1-AC28: Vitest, mocked `fetch`, generated fixture tokens (format `sbp_` + 40 hex), no network.

- [ ] **AC33 (Node settings, added by security):** Given any of `NODE_DEBUG` (not empty), `NODE_OPTIONS` (not empty),
  `NODE_TLS_REJECT_UNAUTHORIZED` (set to anything but `1`) or a non-empty `process.execArgv`, When the script starts,
  Then it prints `REFUSED: Node settings that can expose the token are set (<names>); run it in a fresh window
  without them`, naming the variables (`execArgv` for flags), never their values, and exits 1 before reading a token.
  Spawned test runs unset these except in the AC33 tests.
- [ ] **AC34 (token format, added by security):** Given a token (prompt or env var) that does not match
  `^sbp_(oauth_|v0_)?[a-f0-9]{40}$` (the pinned CLI 3.2.0's own check), after trimming only the line end, Then it
  prints `REFUSED: that is not a Supabase access token (sbp_...)` without the value, sends no request and exits 1.
  (Covers a pasted DB password, JWT or service key, and bracketed-paste or escape characters.)
- [ ] **AC35 (requests and crash output, added by security):** Given every request, Then it goes through one function
  that asserts the URL's origin is exactly `https://api.supabase.com` and its path exactly
  `/v1/projects/<ref>/config/auth`, and passes `redirect: 'error'` and a timeout signal. A 3xx, a redirect error or a
  timeout is `FAILED: <short reason>`, exit 1, no retry. The script never prints an error object, `stack`, `cause`,
  `Request`/`Response` object or response body; `uncaughtException` and `unhandledRejection` print `FAILED: unexpected
  error (<error name>)` and exit 1; the terminal's echo is restored on every exit, including Ctrl+C.
- [ ] **AC36 (key allowlist and weakest values, added by security):** Given `auth.json`, Then every managed key is in
  the script's fixed allowlist (the 16 keys of AC2) and its `target` is within the script's bound for that key
  (threat model T5 table: e.g. `rate_limit_verify` 1..5, `password_min_length` 12..72, `mailer_autoconfirm` `false`).
  Otherwise `REFUSED: auth.json is not valid: <key> is not allowed` / `<key> target is weaker than allowed`, exit 1
  before any request. Loosening a bound or adding a key is a change to the script (protected path).
- [ ] **AC37 (re-read before the write, added by security):** Given the person typed `yes`, Then the script GETs once
  more before the PATCH; if any managed key differs from the first GET, it prints `REFUSED: production changed while
  waiting for yes; nothing was changed`, sends no PATCH and exits 1. (Request order in apply: GET, GET, PATCH, GET;
  AC20's "exactly one PATCH" stands.)
- [ ] **AC38 (outside the file, unknown state, added by security):** Given an apply, Then the script compares the
  non-managed fields of the first and the final GET in memory and prints only `other settings changed during the run:
  <n>`; `n > 0` makes the result `FAILED`. Given the re-read fails (any error or non-2xx) after a PATCH was sent or
  timed out, Then `after` is `unknown` for every key, the result is `FAILED`, and it prints `production state unknown:
  run the check mode again before anything else`; exit 1, no retry.
- [ ] **AC39 (provenance, clean record, added by security):** Given the decision block (AC24), Then it also holds the
  first 12 hex characters of the sha256 of `scripts/prod-auth.mjs`, and it contains no file system path, user name
  or computer name. The orchestrator compares both hashes with `main` before committing the decision file (adds to
  AC30).
- [ ] **AC40 (dependencies and fixed paths, added by security):** Given the script, Then every import specifier starts
  with `node:`; the CLI version for AC7 is read from `node_modules/supabase/package.json` with `fs.readFileSync` and
  `JSON.parse` (nothing from `node_modules` is imported, required or run); `auth.json` and that file are located from
  `import.meta.url`, so neither the working directory nor any flag or env var changes which files are used.
- [ ] **AC41 (env var leftover, added by security):** Given the token came from `SUPABASE_ACCESS_TOKEN`, Then every run
  that read the token (success, refusal, failure) prints `The token is still set in this window:
  close it, or run Remove-Item Env:SUPABASE_ACCESS_TOKEN (PowerShell) / set SUPABASE_ACCESS_TOKEN= (cmd). Revoke the
  token now.`; given it came from the prompt, `Revoke the token now (Dashboard > Access Tokens).` The line comes
  right before the decision block (AC24's block stays last), or last when no block is printed.

## Security rows that apply

From `rules/security-baseline.md`; confirmed by security in Design, 2026-12-03 (`specs/4f/threat-model.md` section 2;
answers to items a-d in its T3, T9, T4, T8). Rows 1-8 and 10-12: N/A (no route, UI, data, payment, upload or AI).
AC33-AC41 are added by security (section I).

- [ ] **Row 13 (secrets):** controls AC1, AC12-AC15, AC18, AC24, AC30, AC31, AC33, AC34, AC35, AC39, AC41.
  **Abuse tests:** AC14 (fixture token, its 8-character slices and the header value appear in no output of any path:
  401/403/404/429/500, network error, invalid JSON, PATCH failure, crash); AC35 (a thrown error whose message, stack
  and `cause` hold the token leaks nothing; a 302 is `FAILED` with no second request); AC33 (`NODE_DEBUG`,
  `NODE_TLS_REJECT_UNAUTHORIZED=0`, `NODE_OPTIONS`, `execArgv` each refused, values never printed); AC34 (a non-`sbp_`
  secret, e.g. a JWT-shaped string, is refused and never sent); AC18 (secret fields of the GET response never
  printed); AC39 (the block holds no ref, host, path or user name).
- [ ] **Row 9 (guess the login code):** the managed rate limits, OTP length and expiry and password policy are row 9's
  production controls. Controls AC3, AC4, AC7, AC8, AC20, AC36, AC37, AC38. **Abuse tests:** AC8's four causes; AC20
  (no key outside the pending set is ever in the PATCH body); AC36 (each bound: the allowed edge passes, one step weaker
  is refused; `hook_custom_access_token_uri`, `smtp_host`, `site_url` and an unknown key in the managed list are
  refused); AC37 (production changed between the first GET and `yes`: no PATCH).
- [ ] **Row 14 / production access (AGENT_RULES 4, 12-14):** controls AC11 (accident guard only, not a boundary: the
  real control is that no agent or CI ever holds a token, threat model T4), AC15, AC19, AC23, AC35, AC39, AC40.
  **Abuse tests:** AC11 (each env var refuses before a token is read; no `.github/` file names `prod-auth`); AC19
  (`yes` piped, `y`, `YES`, empty, EOF: no PATCH); AC15/AC35 (every request's origin and path are the pinned ones,
  `redirect: 'error'`); AC23/AC40 (no `child_process`, only `node:` imports, no module loaded from `node_modules`).
- **Items a-d (answered in the threat model):** (a) least token: GET needs `auth_config_read`; PATCH needs
  `auth_config_write`, listed together with `project_admin_write` in the pinned CLI's permission map; the dashboard's
  offer is unverified; even a read token reads project secrets, so revoke after a check too (T3, conditions C1-C3).
  (b) no redirect is ever followed (`redirect: 'error'`), no error object is ever printed (AC35). (c) confirmed: AC11
  is a speed bump; AGENT_RULES 12-14 and "no token outside the person's prompt" are the control. (d) the block is
  public-safe with AC24 + AC39; AC30 stays.
- **Person's steps:** the orchestrator adds threat model conditions C1-C5 (prompt not env var, never `setx`, least and
  shortest token, no agent connected to the PC while the token exists, clear clipboard history, paste text not a
  screenshot, compare `current -> new` with the PR before `yes`) to "After merge" before the steps are used.
- **Merge-gate note:** `scripts/**` and `rules/**` are protected paths: the PR needs the person's
  `framework-change-approved` label, applied after the last push that changed a protected file (agents never add it,
  AGENT_RULES 18a). `supabase/production/**` is not a protected path; AC36 makes weakening a value or adding a key a
  `scripts/**` change (label) until it is (Q4).

## Scope

**Allowed paths** (verify.sh fails the task if anything else changes). `tasks/**` is always allowed.

```
# devops-cicd (build)
scripts/prod-auth.mjs
supabase/production/auth.json      # new; values only (not in the ownership map yet, Q4)
rules/database-and-deploy.md       # AC27 only; the person's text, approved via the label
# qa-test (tests and fixtures)
tests/integration/**
# security (Design)
specs/4f/threat-model.md
# orchestrator (the person's decision on rule 4, card 2026-12-03 11:03 UTC)
tasks/decisions/2026-12-03-4f-agents-no-production-access.md
```

Ownership within the task: devops-cicd builds the script, the file and the AC27 text; qa-test writes
`tests/integration/**` (suggested `tests/integration/prod-auth.test.ts`).

**Tests the PC runs** (decision 2026-11-26: only the touched tests, one test job at a time; the full suite runs on
GitHub CI): `npx vitest run tests/integration/prod-auth.test.ts tests/integration/auth-config.test.ts`. No local
Supabase stack is needed. Temp files go in a per-run temp dir (`fs.mkdtemp`), never a fixed `/tmp` path (L4d.3).

**Out of scope:**

- Running the script against production, creating or revoking a token: the person only (steps below). Agents never
  call the Management API or production (AGENT_RULES 12-13).
- Changing any production value. The file's `target` equals `expected` for all 16 keys; a change is a later PR.
- The not-managed settings (AC6): SMTP, the email rate limit, CAPTCHA (task 3b), site URL / redirect URLs, email
  templates, Auth IP forwarding (R10). Also keys never applied by a run: `mailer_secure_email_change_enabled`,
  `disable_signup`, `security_sb_forwarded_for_enabled` (Q2).
- 2b item 22 / R6 (the live `verify` burst measurement) and the row 9 decision in threat model 4.5.
- `package.json` (protected; no npm script, no dependency), `supabase/config.toml`, `.github/**`,
  `scripts/verify.sh`, `scripts/bootstrap-check.sh`, `roles/**`, `AGENTS.md`, migrations.
- `roles/README.md` ownership entry for `supabase/production/**` (the person's file; Q4).
- (Superseded: the rule 4 sentence "Agents get read-only database access to production" is replaced in this PR, per
  the person's decision `tasks/decisions/2026-12-03-4f-agents-no-production-access.md`.)

## Inputs

- `tasks/decisions.md` row 2026-11-25 "Production auth settings": runs 1-3, 16 keys, values "as reported to the
  orchestrator from the person's script output". AC2 is built from it; AC29 confirms it.
- **Pinned CLI 3.2.0, read by product-spec on 2026-12-03 (no Supabase contact):** `node_modules/supabase` is only a
  launcher (`dist/supabase.js`) that starts the platform binary `@supabase/cli-<os>-<arch>/bin/supabase` (Linux x64:
  ~140 MB; Windows: `@supabase/cli-windows-x64`). The config schema, its descriptions and the config-to-API mapping are
  compiled into that binary; there is no schema file to read, and `supabase config convert --dry-run` points to the
  remote `https://supabase.com/schemas/config/v1.json`. Hence AC3 (recorded in the file) + AC4 (proven by a test) +
  AC7 (version check at run time) instead of reading the schema at run time.
  - Descriptions found: `email_sent` "Number of emails that can be sent per hour."; `sms_sent` "Number of SMS messages
    that can be sent per hour."; `anonymous_users` "Number of anonymous sign-ins that can be made per hour per IP
    address."; `token_refresh` "... refreshed in a 5 minute interval per IP address."; `sign_in_sign_ups` "Number of
    sign up and sign-in requests that can be made in a 5 minute interval per IP address."; `token_verifications`
    "Number of OTP or magic link verifications that can be made in a 5 minute interval per IP address."; `web3`
    "Number of Web3 logins that can be made in a 5 minute interval per IP address."; email `otp_expiry` "Number of
    seconds before the email OTP expires."; email `otp_length` "Number of characters used in the email OTP.";
    `minimum_password_length` "Passwords shorter than this value will be rejected as weak."; email
    `enable_confirmations`, `secure_password_change`, `enable_manual_linking`, `enable_anonymous_sign_ins` have
    descriptions too (devops-cicd copies the exact texts).
  - Mapping found (config path -> API key): `auth.rate_limit.sign_in_sign_ups` -> `rate_limit_otp`,
    `token_verifications` -> `rate_limit_verify`, `auth.email.enable_confirmations` -> `mailer_autoconfirm` (unit
    "inverted boolean"), `auth.sms.enable_signup` -> `external_phone_enabled`, `auth.password_requirements` ->
    `password_required_characters` with `letters_digits` =
    `abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789`, `auth.email.max_frequency` ->
    `smtp_max_frequency` ("seconds -> duration string"). `password_hibp_enabled` is an API key with no config path.
  - Token permissions named in CLI 3.2.0 help: `auth_config_read`, `auth_config_write`.
- **Assumption A1 (row 8):** production returns `password_required_characters` as the CLI's `letters_digits` string.
  The decisions row says "letters+digits" without the raw value; if AC29 refuses only on row 8, it is this assumption.
- `specs/3/threat-model.md` 4.1 says the Management API's units are "not stated"; L24 and the CLI descriptions above
  settle it for the managed keys. Burst (30) is not a setting and isn't managed.
- Example tests: `tests/integration/auth-config.test.ts` (reads `config.toml`, section-aware parser; AC5 can reuse
  its approach), `tests/integration/drift-workflow.test.ts` and `verify-fixes.test.ts` (spawn a script, temp dirs,
  generated fixture secrets, "nothing leaks" searches).
- `rules/database-and-deploy.md` rule 4 and the "Auth emails, rate limits, CAPTCHA" row (AC27).
- No `specs/4f/schema.md` (no migration). `specs/4f/threat-model.md` from security (Security rows a-d).

## Destructive change?

- [x] No (a values file equal to production today, a person-run script, a rules text and tests; no data or schema
  change; the script writes only the listed keys and only after "yes")
- [ ] Yes

## Open questions

None blocks the build; the defaults apply unless the person says otherwise before the gates.

- **Q1 (not-managed settings):** list SMTP, email rate limit, CAPTCHA, URLs and templates in the file as "not
  managed" (names and reasons, no values), or add them as managed keys with no value yet? **Default:** a not-managed
  list (AC6); each moves to the managed list in the PR that sets it (SMTP first, R2).
- **Q2 (check-only keys never applied):** also manage `security_sb_forwarded_for_enabled` = false (R10 "keep IP
  forwarding off"), `mailer_secure_email_change_enabled` = true and `disable_signup` = false (config.toml values) so the
  check covers them? Their production values were never read. **Default:** not in 4f (the file = what runs 1-3
  applied); a later PR adds them after one check run shows their values.
- **Q3 (where decision item 3 is written):** **Default:** in this PR, `rules/database-and-deploy.md` rule 4 and the
  auth row (AC27), drafted by devops-cicd, approved by the label. Alternative: a separate framework PR.
- **Q4 (ownership of `supabase/production/**`, carried from 4e Q4):** **Default:** devops-cicd via this brief's Allowed
  paths; the `roles/README.md` entry in a later framework PR.
- **Q5 (after an apply, `expected` in the file):** **Default:** the follow-up PR that adds the decision file also sets
  `expected` = `target` for the applied keys (until then check mode shows them `at target`, so nothing breaks).

## Handoff notes for others

- **devops-cicd:** write a "contract for qa-test" Handoff entry before the build (how tests inject the mocked `fetch`,
  a fake terminal for the prompt and the "yes", the exit codes, the exact output lines), as in 4e. Copy
  `cli_description` texts from the pinned CLI, never from the docs site. Never run the script against production,
  never with a real token.
- **qa-test:** generate fixture tokens and refs at run time; AC14 searches every output for the token and its slices;
  the mocked `fetch` throws on any URL or method not allowed by AC15. Spawned runs unset `CI`, `GITHUB_ACTIONS`,
  `AI_AGENT`, `CLAUDECODE` except in the AC11 tests.
- **security:** threat model before the build (Security rows a-d).
- **The person (rules, not this task):** `rules/database-and-deploy.md` rule 4 says "Agents get read-only database
  access to production", while decision item 3 and the orchestrator's practice say agents never call production.
  Done in this PR after the person's card answer (`tasks/decisions/2026-12-03-4f-agents-no-production-access.md`);
  AGENT_RULES 12-13 and baseline row 14 still need aligning in a later framework PR.
- **Orchestrator:** after AC29-AC31, record the decision file with the pasted block; add `Closes: L24` in
  `tasks/4f/lessons.md` (L24's second question, a post-deploy record for docs-only tasks, stays open or moves).

### After merge, the person's steps (plain words)

**Security conditions (orchestrator, from `specs/4f/threat-model.md` section 6, C1-C5), for every run:**

- **C1:** paste the token only at the hidden prompt. Don't set `SUPABASE_ACCESS_TOKEN`, never `setx` it. If the script
  says `token: from SUPABASE_ACCESS_TOKEN`, stop: remove it (`Remove-Item Env:SUPABASE_ACCESS_TOKEN`, and from System >
  Environment Variables if it's persistent), revoke that token, open a fresh window.
- **C2:** pick the shortest expiry and the fewest permissions the page offers. If it offers neither, make the token
  right before step 3 and revoke it right after.
- **C3:** while the token exists, no agent is connected to your PC (the orchestrator stops its Remote Control session
  first and you check it's gone), and no agent is started from that window. After revoking, clear clipboard history
  (Win+V > Clear all) if it's on, and close the window.
- **C4:** send only the text block starting `<!-- prod-auth.mjs result -->`, never a screenshot.
- **C5 (`--apply` only):** before typing `yes`, compare every `current -> new` row with the merged PR's change to
  `auth.json`; anything extra or different: type anything else and tell the orchestrator. Type nothing until the
  question appears; if you typed early, press Ctrl+C and start again.

1. **Get the code.** On your computer: `git checkout main`, `git pull`, `npm ci` (the script checks that the pinned
   Supabase CLI 3.2.0 is installed).
2. **Make a short-lived token.** The old access token was revoked in 4e, so make a new one for this run only:
   Supabase Dashboard > your account > Access Tokens > Generate new token, named e.g. `prod-auth 2026-12-03`. If the
   page offers an expiry, pick the shortest; if it offers permissions, pick only auth config read (add auth config
   write only for an `--apply` run). Copy it once; don't save it anywhere.
3. **Run the check (changes nothing).** Open PowerShell (or cmd) in the repo folder, not Git Bash (Git Bash can't hide
   the input). Run `node scripts/prod-auth.mjs --project-ref <your project ref>` and paste the token at the hidden
   prompt.
4. **Green looks like:** 16 lines `at target`, then `No change sent (check mode).`, then a block starting
   `<!-- prod-auth.mjs result -->`. Copy that block into the chat for the orchestrator (it holds no token and no ref).
5. **If it says `REFUSED: production holds values nobody expected`:** change nothing (not in the dashboard either);
   send the printed table to the orchestrator. Any other `REFUSED` or `FAILED` line says what to fix (token, ref,
   terminal).
6. **Revoke the token right away:** Dashboard > Access Tokens > Revoke. Close the terminal window.
7. **Later, for a change:** a reviewed PR changes a `target` in `auth.json`. After it merges, repeat steps 1-2 (with
   write permission), run the same command with `--apply`, read the `current -> new` table, type `yes` only if it
   matches the PR, send the block to the orchestrator, revoke the token. If `--apply` prints `FAILED` or
   `production state unknown`: change nothing in the dashboard, revoke the token, send the block; the orchestrator
   plans the next check run.

---

## Handoff (each role appends; never delete earlier entries)

### product-spec, 2026-12-03

- **Changed:** `tasks/4f/TASK_BRIEF.md` (new).
- **Verified:** read `tasks/4/PLAN.md` row 4f, decision `2026-11-25-4-step4-choices.md` item 3, `tasks/decisions.md`
  row 2026-11-25 (runs 1-3), L24, the 2b checklist (items 1-22), task 3 R1-R10, threat model 3 section 4,
  `supabase/config.toml` `[auth*]`, `rules/database-and-deploy.md`, `roles/README.md`, on `5e60e33`. Read the pinned
  CLI 3.2.0 (help texts; descriptions and mapping by searching the installed Linux binary's text; `config convert
  --dry-run` to stdout only; no Supabase contact). `bash scripts/lessons.sh`: 6 open; relevant to 4f: L24 (this task
  fixes it), L4e.2 (agent-detection env vars; used by AC11, the script runs no CLI), L4d.3 (no fixed `/tmp` paths in
  tests). No test suite or verify.sh run.
- **Left to do:** security Design (threat model); devops-cicd contract for qa-test, then build (AC1-AC27); qa-test
  tests; gates; the person's steps and AC29-AC31 after merge.
- **Next role must know:** the CLI schema is inside a platform binary, not a file (Inputs); units are recorded in the
  file and proven by AC4, with the AC7 version check at run time. All 16 keys have `expected` = `target`: this PR
  changes nothing in production.

### orchestrator, 2026-12-03 (SPEC_READY)

- Threat model `specs/4f/threat-model.md` written by security (0ace959); AC33-AC41 added; C1-C5 put into "After merge"
  above. Open questions Q1-Q5: defaults stand, with security's notes (threat model). Rule 4 wording ("Agents get
  read-only database access to production"): asked the person on a card, 2026-12-03; AC27's edit follows the answer.
- Build next: devops-cicd (`scripts/prod-auth.mjs`, `supabase/production/auth.json`, rules text for AC27), then qa-test
  (`tests/integration/**`, mocked fetch only, fixture tokens `sbp_` + 40 hex). Tests run in the cloud checkout; the
  person's PC runs nothing for 4f until the live steps.

### devops-cicd, 2026-12-03 (build)

- **Changed:** `scripts/prod-auth.mjs` (new), `supabase/production/auth.json` (new), `rules/database-and-deploy.md`
  (AC27: rule 4 and the "Auth emails, rate limits, CAPTCHA" row only), `tasks/decisions/2026-12-03-4f-agents-no-production-access.md`
  (new), this entry.
- **Rule 4 (the person's decision, card 2026-12-03 11:03 UTC, relayed by the coordinator):** the sentence "Agents get
  read-only database access to production" is replaced, in the same AC27 edit, with "Agents never access production,
  read-only included (...); only CI jobs with their own narrow credential (like the drift check's read-only
  `drift_reader` role) and the person do." Decision file above. AGENT_RULES 13 and baseline row 14 are not touched
  (later framework PR). The label approves the exact text (AGENT_RULES 18a).
- **CLI texts:** every `cli_description`, the config-path -> API-key mapping and the three password sets were copied
  from the pinned binary `node_modules/@supabase/cli-linux-x64/bin/supabase` (searched as text, never executed): the
  schema is in it as JS, e.g. `token_verifications:sr.annotate({default:...,description:"Number of OTP or magic link
  ..."})`. Row 8's description is "Password character requirements."; row 16's is the deprecated
  `auth.sms.enable_signup` text ("Deprecated: use `auth.sms.enabled` instead. ..."), copied as is. All 16 API key names
  occur in the binary. `JSON.stringify(<each PASSWORD_SETS value>)` occurs in the binary byte for byte (the symbols set
  contains two backslashes and a `"`, so search the JSON form, not the raw value).
- **Verified:** ESLint clean on the script. `--help` (exit 0); with `CLAUDECODE` set: AC11 refusal (exit 1); with
  agent/Node vars unset: `--token x` and a bad ref -> exit 2, nothing echoed; stdin `/dev/null` -> AC12 no-terminal
  refusal and AC19 `--apply needs a terminal` (exit 1); non-`sbp_` env token -> AC34 + AC41 env line; `NODE_DEBUG`
  and `node --no-warnings` -> AC33 naming `NODE_DEBUG` / `execArgv`. In-process with a mocked fetch (scratchpad only,
  no network, fixture `sbp_`+40 hex): check all at target (exit 0, one GET, block last), pending (exit 3), unexpected
  other value / `"6"` for 6 (exit 1, no block), 401/302/thrown error/non-JSON (exit 1, AC25 texts), apply `yes` (GET,
  GET, PATCH `{"rate_limit_verify":4}`, GET; exit 0, `applied`), `y`, EOF, changed before PATCH (AC37), PATCH 500
  (re-read, `FAILED: 1 keys not at target`), re-read timeout (`unknown`, state unknown line), other field changed
  (`other settings changed during the run: 1`, FAILED), Ctrl+C at the hidden prompt, a token with a space. No output
  held the token, an 8-char slice of it, `smtp_pass`/`site_url`/hook secret fixtures, the ref or the host. Every
  validateAuthFile cause of AC9/AC36 returns the expected reason; a 3.3.0 CLI package -> AC7 refusal.
  `bash scripts/verify.sh --no-db` (agent vars unset): `FAIL 2/17`: (1) scope: `specs/4f/threat-model.md` (security's
  commit 0ace959 on this branch, not in Allowed paths; orchestrator to decide/allow), (2) `npm run test:e2e` (no local
  stack/env in this checkout). typecheck, lint, test, build, secret scan PASS. gitleaks not installed here.
- **Contract for qa-test (injection interface):** `import { main, ... } from "../../scripts/prod-auth.mjs"`. Importing
  runs nothing (the CLI entry runs only when the file is `process.argv[1]`). `main(deps)` returns `Promise<exitCode>`,
  never throws. `deps`: `argv` (args after the script path), `env` (object; pass a clean one, e.g. `{}` or
  `{ SUPABASE_ACCESS_TOKEN: tok }`), `execArgv` (pass `[]`; default is the test runner's `process.execArgv`, which
  AC33 refuses), `fetch` (mock: called as `fetch(urlString, { method, headers: { Authorization, Accept,
  Content-Type? }, body?, redirect: "error", signal })`; return `{ status, text: async () => string }`; throw an error
  named `TimeoutError` for a timeout), `stdin` (e.g. a `PassThrough` with `isTTY = true` and `setRawMode = vi.fn()`;
  without `setRawMode` the hidden prompt counts as "no terminal"), `stdout` (`{ write(s) }`; ALL output goes here,
  nothing to stderr), `now` (`() => Date`), optional `authJsonText`, `cliPackageJsonText`, `scriptBytes` (file
  contents instead of the fixed paths, for AC7/AC9/AC36 and pending/apply scenarios), `timeoutMs`, `state`.
  Input: the hidden prompt reads raw chars up to `\r`/`\n` (rest of that chunk dropped; `\x03` = abort, `\x7f`/`\b` =
  backspace, `\x04` on empty = EOF); write the token after `Supabase access token (input hidden): ` appears on stdout,
  and the confirm line after `Type yes to change these <n> keys in production: ` appears (stdin is paused between
  reads; `stdin.end()` = EOF). Exports for unit tests: `parseArgs`, `agentEnvSet`, `riskyNodeSettings`,
  `validateAuthFile`, `cliVersionFrom`, `tokenProblem`, `keyState`, `classify`, `fmt`, `countOtherChanges`,
  `decisionBlock`, `endpointUrl`, `apiRequest`, `failureText`, `readLine`, `errorName`, `sha12`, constants
  `ALLOWED_KEYS` (frozen bounds), `PASSWORD_SETS`, `MSG` (every output text), `EXIT` `{OK:0,FAIL:1,USAGE:2,PENDING:3}`,
  `API_ORIGIN`, `REF_PATTERN`, `TOKEN_PATTERN`, `AGENT_ENV_VARS`, `AUTH_JSON_URL`, `CLI_PACKAGE_JSON_URL`. The CLI
  refusal paths (AC10-AC13, AC19, AC33, AC34) can also be spawned (`node scripts/prod-auth.mjs ...`) with the four
  agent vars unset; the crash handlers (`uncaughtException`/`unhandledRejection` -> `FAILED: unexpected error
  (<Name>)`) and SIGINT are only in the CLI entry; `main` maps internal throws to the same text.
- **Exact strings (beyond those quoted in the ACs, which are used verbatim):** check table header `key | unit |
  current | state`, rows `<key> | <unit> | <current> | at target` or `... | pending: <expected> -> <target>`; values
  shown as JSON (`5`, `true`, `"abc..."`), absent = `missing`. AC8 header `key | unit | expected | target | current |
  state`. Apply: `key | unit | current -> new`, `<m> key(s) already at target`; result `key | unit | before -> after |
  result` with `OK` / `NOT AT TARGET` / `unknown`. Usage: AC10's ref text for a missing/bad/duplicate ref; `usage
  error: unknown option or argument (not shown); ...` for unknown flags, positional args and any `--token`;
  `usage error: --check and --apply can't be used together`; each followed by `usage: node scripts/prod-auth.mjs
  --project-ref <ref> [--check | --apply]`. Other failures: `FAILED: unexpected redirect (HTTP <3xx>), not followed`,
  `FAILED: the Management API answered HTTP <code>`, `FAILED: no answer within 30 s (timed out)`, `FAILED: network
  error or redirect (no usable answer)`, `FAILED: the answer was not a JSON object`. AC7 unreadable: `<installed>` =
  `(version unreadable)`. Block: `<!-- prod-auth.mjs result -->`, `- time: YYYY-MM-DD HH:MM:SS UTC`, `- mode:`,
  `- result:`, `- cli_version:`, `- auth.json sha256: <12 hex>`, `- prod-auth.mjs sha256: <12 hex>`, the table, then
  `<!-- end prod-auth.mjs result -->` (last line).
- **Interpretations / gaps:** (1) The decision block is printed only for check results, apply "nothing to change",
  `applied` and post-write `FAILED`; not after an AC8 refusal, an abort (`y`/EOF) or an AC37 refusal (nothing to
  record; AC24's "successful read" read as "a run that reached a result"). (2) `No change sent (check mode).` is
  printed in check mode also when changes are pending (before the AC17 count line). (3) AC41's line sits right before
  the block, or last; it is also printed after an AC13/AC34 token refusal, not after Ctrl+C at the prompt (no token
  read). (4) `--help` is answered before the AC11/AC33 guards (prints only usage). (5) The not-managed reminder uses
  human names (`custom SMTP`, ...), not API key names, so AC18's `site_url` check holds; the API names are in each
  entry's `keys` (with `mailer_subjects_*`/`mailer_templates_*` prefix patterns) and drive AC9's "both" check.
  (6) `cli_mapping` (`letters_digits`, `inverted`) on rows 8 and 10 is an extra field for AC5. (7) After a PATCH that
  failed, the result is FAILED even when the re-read shows all at target (`FAILED: 0 keys not at target`).
  (8) AC38 risk: if the real API changes some non-managed field on every PATCH (e.g. a timestamp), every apply will
  report FAILED; only the first live `--apply` (AC32) can show it. (9) Type-ahead: a `yes` typed before the prompt
  sits in the terminal buffer and is read; no flush is possible portably. (10) Test tip: don't use a ref that is a
  substring of the password character string (e.g. `abcdefghijklmnopqrst`), or the "no ref in output" search
  false-positives; generate random refs.
- **Left to do:** qa-test (`tests/integration/prod-auth.test.ts`); the orchestrator on the scope failure for
  `specs/4f/threat-model.md`; gates; the person's label for `scripts/**` and `rules/**`.

### qa-test, 2026-12-03

- **Changed:** `tests/integration/prod-auth.test.ts` (new, 246 tests), this entry. No `specs/4f/test-plan.md`: not in this
  brief's Allowed paths, so the coverage map is below. `scripts/prod-auth.mjs` and `auth.json` not touched.
- **How:** in-process `main(deps)` per the devops-cicd contract (mocked `fetch` that records every call and flags any
  URL/method/header outside AC15/AC35; global `fetch` stubbed to throw; fake TTY = `PassThrough` + `setRawMode` spy;
  clean `env`, `execArgv: []`). CLI entry spawned with `node`, an env holding only PATH/HOME/TEMP-type vars and a fresh
  `fs.mkdtemp` cwd; crash/SIGINT/end-to-end runs use a temp wrapper that replaces `globalThis.fetch`, sets
  `process.argv[1]` and imports the script. Fixture tokens `sbp_` + 40 hex and 20-letter refs generated per run (ref
  checked not to be a substring of the password sets, the script or auth.json). Every in-process run asserts: no token,
  no 8-char token slice, no `Bearer <token>`, no ref in the output (AC14, AC10), and no AC15/AC35 violation.
- **Verified:** `npx --no-install vitest run tests/integration/prod-auth.test.ts tests/integration/auth-config.test.ts`
  (Node 24.11.0): ` Test Files  1 failed | 1 passed (2)` / `      Tests  3 failed | 264 passed (267)` (prod-auth: 243
  pass, 3 fail = the bug below; auth-config: 21 pass). `tsc --noEmit` and ESLint clean on the new file. Mutation check
  (temporary edits to the script, reverted with `git checkout`, tree clean): `redirect: "follow"`, PATCH body = all
  rows, AC37 guard off, `rate_limit_verify` bound 1..6, error message appended to the crash line, AC11 guard off, block
  time format changed: each one made extra tests fail.
- **Bug found (owner devops-cicd), AC41 on the CLI entry's own exits:** `bail()` in the CLI entry
  (`scripts/prod-auth.mjs`, the `uncaughtException`/`unhandledRejection`/`SIGINT` handlers, ~lines 786-799) prints only
  `FAILED: unexpected error (<Name>)` or `Aborted. Nothing was changed.` and exits; the AC41 reminder is held in
  `main`'s local `revokeLine`, so a crash or Ctrl+C (SIGINT, e.g. at the cooked-mode `Type yes` prompt or while a request
  is pending) **after the token was read** ends without `The token is still set in this window: ...` /
  `Revoke the token now (Dashboard > Access Tokens).` AC41 requires it on every run that read the token. Failing tests:
  `AC41 (CLI entry): after an uncaught error once the token was read, the reminder is the last line`, the same for
  `rejection`, and `AC41 + AC35 (CLI entry): Ctrl+C (SIGINT) while the request is pending: Aborted, then the reminder
  last`. Suggested fix: keep the reminder in `state` (e.g. `state.revokeLine`, set where `revokeLine` is set) and have
  `bail` print it after its line. No token leaks on these paths (asserted).
- **AC coverage (test names start with the AC):** AC1 (JSON, secret/email/URL/ref scan + negative control, branch diff:
  auth.json added, no migrations/tests/seed/config.toml), AC2 (16 keys, values, units, paths, item/run, types), AC3
  (+ negative control), AC4 (descriptions, 16 API key names and the 3 password sets searched in
  `node_modules/@supabase/cli-<os>-<arch>[-musl]/bin/supabase[.exe]` as bytes, binary package 3.2.0; negative control),
  AC5 (config.toml mapping incl. `letters_digits`/inverted, "no local value": `password_hibp_enabled`,
  `external_phone_enabled`; exception note accepted; negative controls), AC6, AC7 (3.3.0, 3.1.9, unreadable x2, both
  modes; real 3.2.0 passes), AC8 (other value, missing, null, `"5"`, `1` for true, 5.5; check and apply; count),
  AC9 (8 causes; real file passes), AC10 (9 bad-ref forms, unknown flag, positional, both modes, base-URL flag; CLI
  entry), AC11 (4 vars x 5 values incl. empty, in-process and CLI entry; no `.github/` file names `prod-auth`), AC12
  (env, hidden prompt with raw mode on/off, no TTY, no `setRawMode`, pipe + `.env` in cwd ignored, 5 token-argument
  forms), AC13 (6 prompt + 3 env forms), AC14 (every run + 401/403/404/429/500/network/invalid JSON for prompt and env;
  CLI runs write no file; no write/child-process imports; negative control), AC15 (+ env base-URL vars ignored, only 4
  env vars read; negative control on the mock), AC16, AC17, AC18 (6 paths; negative control), AC19 (table, count,
  prompt, 7 non-yes answers, 3 yes line ends, no TTY in-process and CLI, 5 skip flags), AC20, AC21 (PATCH 500/403,
  partial re-read), AC22, AC23 (readFileSync spy: only auth.json, CLI package.json, the script; never config.toml),
  AC24, AC25, AC26, AC27 (rule 4 and auth row texts; branch diff = only those 2 lines), AC28 (auth-config.test.ts
  unchanged and run; no token/JWT/key literal in auth.json or the test file, negative control), AC33 (6 cases, values
  hold the token; negative controls; CLI entry `--no-warnings` and `NODE_DEBUG`), AC34 (7 bad forms x prompt/env; 3 good
  forms with line ends), AC35 (apiRequest asserts origin/path for 5 bad refs + bad method; one `fetchImpl(` call
  site; 302; redirect error; timeout; error with token in message/stack/cause=Request; internal throw; Ctrl+C at the
  prompt; echo restored; CLI uncaught/rejection print only the name), AC36 (allowlist = AC2 keys = T5 bounds, frozen;
  53 edge cases: each allowed edge passes, one step weaker and below-min refuse, 4.5, the 3 password sets; 6 forbidden
  keys and 2 weaker targets via `main`), AC37 (3 changes, second GET failing), AC38 (other fields count, re-read
  500/429/network/timeout -> `unknown`, PATCH timeout), AC39 (script and auth.json hashes, injected `scriptBytes`, no
  path/home/user/host), AC40 (only `node:` imports, no `import()`/`require`, URLs from `import.meta.url`; decoy
  auth.json and CLI package in cwd not used, end-to-end CLI run exit 0), AC41 (env/prompt line before the block, last
  on 10 refusal/failure paths, absent when no token was read; CLI entry exits: failing, bug above).
- **Not covered:** AC29-AC32 (live, the person). AC28's "required checks green on the final head" and the gitleaks
  run itself (CI; gitleaks isn't installed here; the static literal scan stands in). Conditional skips:
  the AC1/AC27/AC28 git-diff tests skip only when `origin/main` is missing (CI uses fetch-depth 0; they ran here);
  the SIGINT test skips on Windows (no POSIX signals); CI is Linux. AC4 needs the platform binary in `node_modules`
  (fails, not skips, without it). Real-terminal echo and Ctrl+C in raw mode are proven with the fake TTY only.
- **Notes:** (1) A non-integer target (4.5) is refused as `target has an unsupported type`, not "weaker"; accepted as a
  refusal. (2) The confirm prompt is followed directly by the next output line (the real terminal echoes the Enter);
  the tests split there. (3) devops-cicd interpretation (1) (no block after an AC8 refusal, abort or AC37) is what the
  tests assert. (4) `vitest.config.ts` "ESM syntax in a file loaded as CommonJS" warning is pre-existing.
- **Left to do:** devops-cicd fixes the AC41 CLI-entry bug (then these 3 tests pass unchanged); security gate.

### devops-cicd, 2026-12-03 (fix AC41)

- **Changed:** `scripts/prod-auth.mjs` only. The AC41 reminder now lives in `state.revokeLine` (set once the token is
  read, cleared once printed before the decision block), not a local in `main`. The CLI entry's `bail()`
  (uncaughtException, unhandledRejection, SIGINT) prints its own line, then that reminder as the last line. It prints
  only when the value is one of the two fixed `MSG` texts, so nothing token-derived is ever printed.
- **Verified:** `npx --no-install vitest run tests/integration/prod-auth.test.ts tests/integration/auth-config.test.ts`:
  `Test Files  2 passed (2)`, `Tests  267 passed (267)`. ESLint clean. Tests not edited.

### git-release (orchestrator), 2026-12-03

- **Gates:** security PASS (`af3ed2f`, findings 1-5 not blocking), review APPROVE (`b3ea103`, R1-R6 nits). Both ran
  the two test files on Node 24.11.0: 267/267 passed. Both gate files are committed after `6229c14`, the last
  protected-path change.
- **Nits applied here (tasks/** only, gates stay current):** R1 (type nothing before the confirm question, in C5), R4
  (rule 4 sentence marked as replaced by this PR), R5 (State IN_REVIEW; step 7 says what to do after FAILED or
  "production state unknown"). R2, R3 and security findings 1-5 go to `tasks/4f/lessons.md` L4f.1.
- **verify.sh:** not run locally (the full suite runs on GitHub CI).

## Blocked (fill in only when BLOCKED)

- **Missing:**
- **Who must provide it:**
