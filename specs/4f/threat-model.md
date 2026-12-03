# Task 4f threat model: production auth settings as code (`scripts/prod-auth.mjs`)

Author: security (Design), 2026-12-03. Fresh context. No production, Supabase API, Supabase connector, dashboard or
SQL was used; nothing was sent to Supabase.

Inputs read: `rules/AGENT_RULES.md`, `roles/security.md`, `rules/security-baseline.md`,
`rules/database-and-deploy.md`, `ORCHESTRATOR.md` section 3 (and 3a for protected paths), `tasks/4f/TASK_BRIEF.md`
(at `0e93431`), `specs/3/threat-model.md` section 4, `specs/4e/security-gate.md` (format, Q2 reasoning),
`tasks/decisions/2026-11-25-4-step4-choices.md`, `tasks/decisions.md` row 2026-11-25 "Production auth settings",
`.nvmrc` (24.11.0), `package.json` (`supabase` 3.2.0), `scripts/gate-check.sh` (protected-path list, header only).
Pinned CLI 3.2.0 read as text only (the installed Linux binary `node_modules/@supabase/cli-linux-x64/bin/supabase`,
searched with `grep -a`; nothing executed):

- Token format the CLI accepts: `^sbp_(oauth_|v0_)?[a-f0-9]{40}$` (error text "Invalid access token format. Must be
  like `sbp_0102...1920`.").
- Permission map for the two calls: `v1-get-auth-service-config: {fga: [["auth_config_read"]], oauthScope:
  "auth:read"}` and `v1-update-auth-service-config: {fga: [["auth_config_write","project_admin_write"]], oauthScope:
  "auth:write"}`.
- API base `https://api.supabase.com`.

Not verified by an agent (the person checks on the dashboard page): whether "Access Tokens" offers an expiry and
fine-grained permissions for personal access tokens, and whether `project_admin_write` is needed in addition to, or
instead of, `auth_config_write`.

---

## 1. Assets

| Asset | Who may access it |
|-------|-------------------|
| Supabase personal access token (PAT) | Only the person, only for the minutes of one run. If the dashboard can't scope it, a PAT can do everything the person's account can, in every organization and project (reset the DB password, read secrets, delete the project). Never an agent, never CI, never a file, history, chat or screenshot. |
| Production auth configuration (the GET response) | The person, through the script, sees only the 16 managed keys. The full response also holds secrets (SMTP password, OAuth provider secrets, hook secrets, CAPTCHA secret): **even a read-only token reads them.** |
| The 16 managed values (rate limits, OTP length/expiry, password policy, sign-up switches) | Readable by anyone (public repo; same values as `config.toml`). Writable only by the person's `--apply` after a reviewed merge. They are baseline row 9's and row 8's production controls: weakening them is the attack. |
| `supabase/production/auth.json` and `scripts/prod-auth.mjs` on `main` | Changed only by a reviewed PR. `scripts/**` is protected (label); `supabase/production/**` is **not** protected today. |
| Project ref | Not a secret, but kept out of files and the public record (brief AC1, AC10, AC24); it narrows targeting and is the second half of every API URL. |
| The decision block | Goes into a public repo: must hold no token, ref, host, file path or user/computer name, and nothing outside the managed keys. |

No user data, roles, payments, uploads, AI or app routes. The script never touches the database.

## 2. Baseline rows

| # | Applies? | Control (details in section 3) | Owner | Abuse test (qa-test) |
|---|----------|--------------------------------|-------|----------------------|
| 1 `/admin` | N/A | No route or UI. | - | - |
| 2 IDOR | N/A | No data access. | - | - |
| 3 Key in the browser | N/A (confirmed) | `scripts/` is not imported by app code; the token env var is not `NEXT_PUBLIC_*`. | - | existing bundle scan in `verify.sh` |
| 4-8, 10-12 | N/A | No prices, input API, payments, single-use items, roles, AI, HTML or uploads. Row 8 note: the managed `mailer_autoconfirm`, `external_anonymous_users_enabled`, `security_manual_linking_enabled` keep sign-up honest; they are covered under row 9's bounds (T5). | - | - |
| 9 Guess the login code | **Yes** | The managed rate limits, OTP length and expiry, password policy are row 9's production controls. Units fixed by the pinned CLI (AC3, AC4, AC7); expected-current guard (AC8, AC37); key allowlist and weakest-allowed bounds in the script (AC36); key-scoped PATCH (AC20). | security, devops-cicd | AC8 (four causes), AC20, AC36 (every bound, forbidden keys), AC37 |
| 13 Secrets | **Yes** | Token only from a hidden prompt or `SUPABASE_ACCESS_TOKEN`, never argv/`.env`/file; strict format; never printed (all paths, crash included); fixed host, no redirects; GET response never echoed; decision block clean. | devops-cicd, security | AC12-AC15, AC18, AC24, AC33-AC35, AC39, AC41 |
| 14 Query your database / production access | **Yes** (production-access part; AGENT_RULES 4, 12-14) | Person-only tool: no agent or CI path to a token; AC11 accident guard; no non-interactive write (AC19); no CLI/`config push` (AC23); fixed endpoint (AC15, AC35); provenance hashes (AC39). | security, devops-cicd, the person | AC11, AC15, AC19, AC23, AC35, AC39, AC40 |

N/A rows match `PROJECT_CONTEXT.md` and the brief. ACs AC33-AC41 are **added by security** in the brief (section I).

## 3. Threats and controls

### T1. Token input path

| Path | Risk | Decision |
|------|------|----------|
| Command-line argument | Visible in the process list to same-user processes (Windows `Win32_Process.CommandLine`), saved in shell history (PowerShell PSReadLine history file on disk, Git Bash `~/.bash_history`). | **Forbidden** (AC12: any token-like flag exits 2). |
| `.env` file / config file | A file on disk that outlives the run, may be committed or synced. | **Forbidden** (AC12, AC23: no `.env`, no file read except `auth.json` and the CLI's `package.json`). |
| Pipe / redirected stdin | Echo can't be controlled; tends to come from a file or a history line. | **Forbidden** (AC12: refuses when stdin is not a TTY and the env var is empty). |
| Hidden prompt | Only the person at a real terminal; nothing persists except the clipboard (T3). | **The path in the person's steps.** Echo off; the terminal mode is restored on every exit (normal, error, Ctrl+C). Only the trailing line end is trimmed; anything else non-token (inner spaces, control or escape characters such as bracketed-paste markers) is refused without echo (AC13, AC34). |
| `SUPABASE_ACCESS_TOKEN` | (1) Setting it puts the token in shell history (PowerShell `$env:...=` lines; PSReadLine may or may not scrub lines containing "token", unverified, don't rely on it). (2) It stays in the window after the run and is **inherited by every later child process** of that window, including an agent CLI started there. (3) `setx` or the System dialog would persist it in the registry for every future process. (4) An old long-lived token the person set for the CLI would be used silently. | **Allowed but not used in the person's steps.** The script names the source (AC12) and ends with a reminder to clear it (AC41). The person's steps must say: use the prompt; never `setx`. |

Process listing: argv then holds only the ref (not a secret). The env var, when used, is readable by same-user
processes for the life of the window, hence AC41. The token stays in the Node process's memory as an immutable string
for the few seconds of the run; accepted (can't be zeroed in JS, the process exits).

### T2. Token in output, crash output and Node settings

- **Never printed or written:** AC14 searches every path's stdout+stderr for the token, any 8-character slice and the
  header value; the script writes no file.
- **Crash output:** Node's default handler prints `err.stack`, `err.cause` and `util.inspect` of thrown objects. An
  undici `TypeError: fetch failed` carries a `cause` (socket/DNS error) but not the request headers; a mocked or future
  error might. **Control (AC35):** the script never prints an error object, `stack`, `cause`, a `Request`/`Response`
  object or a response body; every failure maps to a fixed `FAILED:` text; `uncaughtException` and
  `unhandledRejection` handlers print `FAILED: unexpected error (<error name>)` (the constructor name only) and exit 1.
- **Node settings that leak or weaken TLS (gap, AC33):** `NODE_DEBUG` (debug logging of `http`/`net`/`tls`/`fetch`
  internals, read at start-up), `NODE_TLS_REJECT_UNAUTHORIZED=0` (TLS not verified: the token goes to anyone in the
  path), `NODE_OPTIONS` (`--require`/`--import` load code before the script, `--inspect` opens a debugger that can read
  memory) and `process.execArgv` (same flags given to `node` directly). The script refuses when any is set, naming the
  variables, not their values, before reading a token. `NODE_EXTRA_CA_CERTS` and proxy variables are not refused
  (corporate setups need them; TLS is still verified against a CA the person's machine already trusts); residual R4.

### T3. Token scope, lifetime, revocation (brief Security item a)

- **Least token:** per the pinned CLI's permission map, check mode needs `auth_config_read`; apply mode (GET, PATCH,
  GET) needs `auth_config_read` + `auth_config_write`, and the map lists `project_admin_write` together with
  `auth_config_write` for the PATCH. If the dashboard offers permissions: check run = auth config read only; apply run =
  auth config read + write (+ project admin write only if the API refuses without it, AC25's 403 text). If it offers
  project or organization restriction: this project only. If it offers an expiry: the shortest. **If it offers none of
  these, the token is a full-account key** for its lifetime: the steps below are then the only limit.
- **Even a read-only token is sensitive:** the auth config GET returns secrets of the project (section 1). Revoke after
  a check run too.
- **Lifetime:** create it right before the run, revoke it right after (brief steps 2 and 6, AC31). The dashboard shows
  a token's value once; it is never saved (no password manager entry, no note).
- **Clipboard (Windows):** copying the token puts it in the clipboard, in **clipboard history (Win+V)** if that is on,
  and in **cloud clipboard sync** across the person's devices if that is on. Revocation makes all copies dead; until
  then, any program or connected agent with clipboard access can read it. Condition C3 below.

### T4. Who can run it; AC11 is a speed bump (brief Security item c)

- AC11 refuses when `CI`, `GITHUB_ACTIONS`, `AI_AGENT` or `CLAUDECODE` is set. Any process that can start the script
  can also unset those variables, so this is **an accident guard, not a security boundary.** It stops an agent or a
  workflow from running a copied command by mistake; it stops nobody who means to.
- **The real controls:** (1) no token exists outside the person's prompt for more than the minutes of a run, and it is
  revoked after (T3); agents and CI have no Supabase access token (4e removed the old ones, decision 4ed);
  (2) AGENT_RULES 12-14: agents never use production tools and never handle secrets; (3) apply needs a person at a
  real terminal typing `yes` (AC19; no skip flag, no piping); (4) no `.github/` file references the script (AC11).
- **Residual (R1):** an agent running on the person's own PC with the person's rights (a local agent CLI, Remote
  Control, computer use with screen/keyboard/clipboard access) is inside the same trust boundary as the person while
  the token exists. Condition C3: no such session is connected while the token exists, and no agent is started from
  the window that held `SUPABASE_ACCESS_TOKEN`.

### T5. Integrity of `auth.json` and the script (malicious or mistaken PR)

Attacks a PR could carry: lower a rate limit's strength (`rate_limit_verify` 5 -> 1000), weaken the password policy
(`password_min_length` 6), turn on autoconfirm, anonymous sign-ins or manual linking; **add** a key the script then
sends: `hook_custom_access_token_uri` / `hook_send_email_uri` pointing at an attacker (mint tokens, read every login
code), `smtp_host` (receive every login code), `site_url` / `uri_allow_list` (redirect login links), `jwt_exp`;
change the endpoint or add a second request in the script.

| Target | Control today | Gap | Decision |
|--------|---------------|-----|----------|
| `scripts/prod-auth.mjs` (endpoint, logic) | `scripts/**` is protected: the person's `framework-change-approved` label after the last protected push, plus security gate and review. Host pinned in code, no base-URL flag or env (AC15). | none | Keep. AC35 adds an origin and path assertion before every request, so a later edit can't send elsewhere without failing tests. |
| `supabase/production/auth.json` (values, key list) | Security gate + review (agents) + the person reads `current -> new` before `yes`. | **Not a protected path:** a PR changing only `auth.json` merges without the person's label, and the person's last line of defense is reading a table under time pressure. | **AC36:** the script holds the allowlist of API key names it may ever send (the 16) and, for each, the weakest allowed `target`. A managed key outside the list, or a `target` weaker than its bound, is `REFUSED: auth.json is not valid`. Weakening or a new key therefore needs a `scripts/**` change, i.e. the person's label. **Q4 recommendation:** add `supabase/production/**` to the protected paths in a later framework PR. |
| The file actually used at run time | The person runs from `main` after `git pull`. | A local edit (or a stale checkout) would be applied with no trace. | **AC39:** the decision block records the first 12 hex of the sha256 of both `auth.json` and the script; the orchestrator compares both with `main` at the merge commit before committing the decision file. **AC40:** the file path is fixed relative to the script (`import.meta.url`), no flag or env var changes it, the working directory doesn't matter. |

**AC36 bounds (weakest allowed `target`, equal to today's values; tightening is always allowed):**

| Key | Allowed `target` |
|-----|------------------|
| `rate_limit_sms_sent` | integer 1..30 |
| `rate_limit_anonymous_users` | integer 1..30 |
| `rate_limit_token_refresh` | integer 1..150 |
| `rate_limit_otp` | integer 1..10 |
| `rate_limit_verify` | integer 1..5 |
| `rate_limit_web3` | integer 1..30 |
| `password_min_length` | integer 12..72 |
| `password_required_characters` | the `letters_digits` string of AC2, or a stricter set string found in the pinned CLI 3.2.0 (devops-cicd copies them from the CLI; AC4's test proves they are in it) |
| `password_hibp_enabled` | `true` |
| `mailer_autoconfirm` | `false` |
| `security_update_password_require_reauthentication` | `true` |
| `mailer_otp_exp` | integer 60..900 |
| `mailer_otp_length` | integer 6..10 |
| `external_anonymous_users_enabled` | `false` |
| `security_manual_linking_enabled` | `false` |
| `external_phone_enabled` | `false` |

Lower bounds of 1 (rate limits) and 60 s (OTP expiry) stop a lock-out by a zero value. A future legitimate loosening
(e.g. `rate_limit_token_refresh` for scale, phone sign-up) changes the bound in the script: label, gate, review.
`expected` is not bounded (it records reality).

### T6. Expected-current check: clobbering dashboard changes, time-of-check to time-of-use

- **Purpose:** AC8 refuses in every mode when production holds a value nobody expected. This stops (1) clobbering a
  change made in the dashboard (by the person, by Supabase changing a default, or by someone with dashboard access),
  and (2) the L24 failure (a value written in the wrong unit is "unexpected" on the next run). The REFUSED text tells
  the person not to edit `auth.json` to match: an unexplained production value must not be laundered into the file.
  Review rule (for code-reviewer and the security gate): a PR that changes `expected` must cite the decision file whose
  block shows that value as `after`.
- **Time of check to time of use (gap, AC37):** the person may wait minutes at the `yes` prompt; a dashboard change in
  that window would be overwritten by the PATCH without being seen. The Management API has no conditional write
  (no `If-Match`) known to us. **AC37:** after `yes`, one more GET; if any managed key differs from the first GET, the
  script prints `REFUSED: production changed while waiting for yes; nothing was changed` and sends no PATCH. The
  remaining window is the milliseconds between that GET and the PATCH; accepted (R2).
- **Scope of the guard:** only managed keys. A PATCH that, unexpectedly, resets fields outside the body (not the
  behavior seen in runs 1-3, but not documented by an agent-readable source) would be invisible. **AC38:** after an
  apply, the script compares the non-managed part of the before and after responses (in memory) and prints only
  `other settings changed during the run: <n>` (a count, no names or values); `n > 0` makes the result `FAILED` and
  tells the person to check the dashboard.

### T7. Partial PATCH and re-read failures

- AC21 covers a non-2xx PATCH (still re-reads) and a re-read that shows keys not at target. No retry, ever (a retry
  could double-apply after a timeout that actually succeeded, and hides problems).
- **Gap (in AC38):** the re-read itself can fail (network, 429, 5xx) after a PATCH that may or may not have been
  applied. Then the `after` column is `unknown`, the result is `FAILED`, and the script says `production state unknown:
  run the check mode again before anything else`. A PATCH that times out (AC35's timeout) is treated the same way.
- Partial application by the API (some keys taken, some not) shows as keys not at target in the re-read; the block
  records it; the next step is the orchestrator's (fix in a PR, then `--apply` again). The AC8 guard on the next run
  treats a half-applied key as `at target` or `pending`, never `unexpected`, so the fix run isn't blocked by it.

### T8. Output that lands in a decision file (brief Security item d)

The decision block (AC24) is pasted into chat, then committed to a **public** repo. It may hold: UTC time, mode,
result, CLI version, the two file hashes (AC39), the 16 keys with unit, before, after. The values are public already
(`config.toml` holds the same numbers; rate limits can be found by probing). It must not hold: the token, the ref,
`api.supabase.com` or any host or URL, a file system path (Windows paths carry the user name), the computer or user
name, or any field outside the managed keys (AC18 covers names and values). AC39 extends AC24's "contains no" list
with paths and user/computer names. AC30 (the orchestrator checks the block before committing) stays.

### T9. Requests: host, path, redirects (brief Security item b)

- **Host pinned:** base URL is the constant `https://api.supabase.com`; the request URL is built with `new URL` and
  asserted before every call: origin exactly `https://api.supabase.com`, path exactly `/v1/projects/<ref>/config/auth`
  (AC35). The ref is `^[a-z]{20}$` (AC10), so it can't inject `/`, `..`, `?`, `#`, `@` or a host.
- **Redirects:** the Fetch standard (and Node 24's undici) drops `Authorization` on a cross-origin redirect, but the
  script must not rely on it: every call uses `redirect: 'error'`, so no redirect is ever followed and a 3xx is a
  `FAILED` (AC35). The token is sent only in `Authorization: Bearer` (AC15).
- **Timeouts:** each request has a timeout (`AbortSignal.timeout`, 30 s suggested); a timeout is a `FAILED` with no
  retry (T7).
- **Response body:** never printed (AC25); only managed keys are read out of a parsed JSON object; a non-object body
  is `FAILED: <short reason>`.

### T10. Dependency surface

- No new npm package (brief Definitions; AGENT_RULES 8). **AC40:** the script imports only `node:` built-ins; it reads
  `node_modules/supabase/package.json` for AC7 with `fs.readFileSync` + `JSON.parse` and never `import`s, `require`s
  or executes anything from `node_modules` (loading the `supabase` package would run its code). No `child_process`
  (AC23). Global `fetch` is Node's built-in undici.
- The person's step 1 runs `npm ci`, which runs dependencies' install scripts on the person's PC. That is the same
  exposure as every development session on that PC (pinned lockfile, `npm audit` in the gates), not new in 4f; the
  script itself needs `node_modules` only for the version file. Accepted (R3).

### T11. Units and keys drift across CLI versions

- AC3/AC4 record and prove the units and key names against the pinned CLI 3.2.0; AC7 refuses when another CLI version
  is installed. A CLI upgrade therefore forces a re-check PR (and a `cli_version` bump) before the script runs again.
- **Residual (R5):** the Management API is a server, not versioned with the CLI. If Supabase changed a field's meaning
  server-side while the number stayed the same, neither AC7 nor AC8 would notice. A renamed or removed key is caught
  (missing = `unexpected`, AC8, fail closed). The row-9 production measurement (`specs/3/threat-model.md` 4.5,
  P1-revised) is what proves the effective limit; this script proves the configured value.
- Type confusion (`"5"`, `1` for `true`) is `unexpected` (AC8); AC36 checks types too.

## 4. The rule 4 contradiction (agents and production)

- `rules/database-and-deploy.md` rule 4: "Agents get read-only database access to production".
- `rules/AGENT_RULES.md` 13: "Database tools you're given for production are read-only" (implies agents may be given
  some); `rules/security-baseline.md` row 14: "Agents never get write access to production" (silent on read).
- Decision item 3 (2026-11-25): only the **person (never an agent)** runs read-only verification `SELECT`s; the
  orchestrator's practice and this brief: agents never call production.

**Security's view: the stricter reading is the rule (fail closed): agents get no production access at all,** read
included: no production database connection, no Management API token, no dashboard, no production MCP tools.
Reasons: a read-only DB role still reads user data (emails, to-dos) into an agent's context and its provider's logs; a
read-only Management API token reads the project's secrets (T3); "read-only" tools that can write are exactly the
AGENT_RULES 13 hazard. CI automation with its own narrow credential (4e `drift_reader`, catalog only) is automation,
not an agent, and stays allowed.

**Recommendation (the person decides; security doesn't edit rulebooks):** since AC27 already edits rule 4 under the
person's label, replace that sentence in the same edit with "Agents get no access to production (no database
connection, no Management API token, no dashboard); the person runs read-only verification." and align AGENT_RULES 13
and baseline row 14 in a later framework PR. **Not a blocker** for 4f: the script gives agents no access either way.
If the person keeps the sentence for now, AC27's new sentence must not repeat or rely on it.

## 5. Answers to the brief's open questions (security's view)

- **Q1 (not-managed list):** agree with the default. Added constraints for later PRs: secrets (`smtp_pass`,
  `security_captcha_secret`, any `*_secret`, hook secrets) **never** go in `auth.json`, managed or not; they stay in the
  dashboard. Non-secret SMTP and URL keys (`smtp_host`, `smtp_port`, `smtp_user`, `site_url`, `uri_allow_list`,
  `rate_limit_email_sent`, `smtp_max_frequency`, CAPTCHA on/off and provider) can become managed only by adding them to
  the script's allowlist (AC36; label). Note for that PR: AC1 forbids email addresses in the file, and
  `smtp_admin_email` / sender are email addresses; that PR decides (keep them dashboard-only is simplest).
- **Q2 (check-only keys):** agree with "not in 4f" (their production values were never read; guessing them would make
  AC29 refuse). Ask for the follow-up PR right after AC29, with `security_sb_forwarded_for_enabled` = `false` first
  (`specs/3/threat-model.md` 4.3: IP forwarding must stay off), then `disable_signup`,
  `mailer_secure_email_change_enabled`; added to the AC36 allowlist with bounds `false`/`false`/`true`.
- **Q3 (where decision item 3 is written):** agree with this PR (AC27). Add the rule 4 sentence fix from section 4 to
  the same edit (recommended), so the rule doesn't contradict itself next to the new text.
- **Q4 (ownership of `supabase/production/**`):** devops-cicd via Allowed paths is fine for 4f. Security recommends the
  later framework PR also adds `supabase/production/**` to the protected paths (`scripts/gate-check.sh`
  `PROTECTED_SPEC`), so a change to production values needs the person's label. Until then AC36 is the compensating
  control.
- **Q5 (`expected` after an apply):** agree. The follow-up PR changes `expected` only to the `after` values of a
  committed decision block whose two hashes (AC39) match `main` at the time of the run.

## 6. Conditions for the person's steps (orchestrator puts them into "After merge" before the steps are used)

- **C1 (step 2/3):** use the hidden prompt. Do not set `SUPABASE_ACCESS_TOKEN`; never `setx` it. If an old
  `SUPABASE_ACCESS_TOKEN` is already set on the PC (the script says `token: from SUPABASE_ACCESS_TOKEN`), stop, remove
  it (`Remove-Item Env:SUPABASE_ACCESS_TOKEN`; and from System > Environment Variables if it is persistent), revoke
  that token, start a fresh window.
- **C2 (step 2):** pick the shortest expiry and the least permissions offered (T3); this project only if offered. If
  the page offers none, the token is a full-account key: create it immediately before step 3, revoke immediately
  after.
- **C3 (steps 2-6):** while the token exists, no agent session is connected to the PC with screen, keyboard or
  clipboard access (Remote Control, computer use, a local agent CLI), and no agent is started from the run's window.
  After revoking: clear clipboard history (Win+V > Clear all) if it is on; close the terminal window.
- **C4 (step 4):** paste only the block starting `<!-- prod-auth.mjs result -->`, not a screenshot (the window title
  and prompt show the path and user name).
- **C5 (step 7, `--apply`):** before typing `yes`, compare the `current -> new` rows with the merged PR's diff of
  `auth.json`; any extra row or a different value: type anything else and tell the orchestrator.

## 7. Residual risks (accepted unless the person says otherwise)

| # | Risk | Why accepted |
|---|------|--------------|
| R1 | A process or agent with the person's rights on the PC during the token's minutes can read it. | Same trust boundary as the person; C3 narrows it; revocation ends it. |
| R2 | Milliseconds between AC37's GET and the PATCH. | No conditional write in the API; window is negligible. |
| R3 | `npm ci` install scripts on the person's PC. | Pre-existing; lockfile pinned; not loaded by the script (AC40). |
| R4 | `NODE_EXTRA_CA_CERTS` / proxies on the PC. | TLS is still verified against CAs the PC already trusts; refusing would break corporate setups. |
| R5 | Server-side semantic change of a field with the same number. | Caught only by the production row-9 measurement; key renames/removals are caught (AC8). |
| R6 | Whether gitleaks 8.30.1's default rules recognise `sbp_` tokens is not verified. | Tests generate fixture tokens at run time; proposal: a `.gitleaks.toml` rule for `sbp_(oauth_\|v0_)?[a-f0-9]{40}` in a later security task (protected path, not in 4f's scope). |

## 8. Handoff notes for builders

- **devops-cicd:** AC33-AC41 (brief section I) are part of the build. Put the AC36 allowlist and bounds in one frozen
  object at the top of the script with a comment pointing here. Restore the terminal mode in a `finally` and on
  `SIGINT`. Read the CLI version file and `auth.json` with paths from `import.meta.url`. No `console.error(err)`
  anywhere. Add the AC35 assertion as a single function every request goes through.
- **qa-test:** fixture tokens match `^sbp_[a-f0-9]{40}$`, generated per run. AC35 tests: a mock that throws an error
  whose `message`, `stack` and `cause` contain the token (and a mocked `Request` object as `cause`) leaks nothing; a
  302 with `Location` is `FAILED` with no second call; every call's `init.redirect` is `'error'` and has a `signal`.
  AC36: one test per bound edge (allowed edge passes, one step weaker refuses) and per forbidden key
  (`hook_custom_access_token_uri`, `smtp_host`, `site_url`, an unknown key). AC33: each variable alone, names in the
  output, values never (use a value containing the fixture token). AC40: a static test that every import specifier
  starts with `node:`.
- **code-reviewer / security gate:** a PR that changes `expected` cites a decision file (T6, Q5); a PR that changes an
  AC36 bound is a protected-path change and needs the person's label.
