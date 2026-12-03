Result: PASS

# Security gate: task 4f (production auth settings as code, `scripts/prod-auth.mjs`)

- **Role:** security (gate), 2026-12-03. Fresh context, judged from the repo only.
- **Branch:** `ci/4f-prod-auth-as-code`, HEAD `6229c14`, PR #27. Diff `git diff origin/main...HEAD`:
  `scripts/prod-auth.mjs` (new, 807 lines), `supabase/production/auth.json` (new),
  `tests/integration/prod-auth.test.ts` (new), `rules/database-and-deploy.md` (2 lines),
  `tasks/decisions/2026-12-03-4f-agents-no-production-access.md` (new), `specs/4f/threat-model.md`, `tasks/4f/**`.
  No app code, no migration, no workflow, no `package.json`/lockfile change, no new dependency, no env var reaching
  the client.
- **Inputs read:** `roles/security.md`, `rules/AGENT_RULES.md`, `rules/security-baseline.md`, `ORCHESTRATOR.md` 3a,
  `tasks/4f/TASK_BRIEF.md` (ACs, Security rows, Handoffs incl. devops-cicd fix AC41), `specs/4f/threat-model.md`
  (T1-T11, C1-C5, R1-R6), the script line by line, `auth.json`, the rules diff and the decision file, the security
  ACs of the test file.
- **Run here (once, no network, no production, no real token):** Node 24.11.0,
  `npx --no-install vitest run tests/integration/prod-auth.test.ts tests/integration/auth-config.test.ts`:
  `Test Files 2 passed (2)`, `Tests 267 passed (267)` (prod-auth 246, auth-config 21).
- **Not run here:** `npm audit` (needs the network; this diff adds no dependency and changes no manifest), gitleaks
  (not installed; CI `secrets` job runs it), Supabase advisors and verify.sh RLS check (no DB change; nothing to
  read). CI status of `6229c14` was not read (no network); `verify`, `db-check`, `secrets` must be green (AC28).
- **Protected paths:** `scripts/**` and `rules/**` changed: the person's `framework-change-approved` label is needed
  after the last protected push (`6229c14`). Agents never add it.

## Applicable rows

| Row | Control (file:line) | Abuse test | Result |
|-----|---------------------|------------|--------|
| #13 secrets (token) | Token only from the hidden prompt or `SUPABASE_ACCESS_TOKEN` (`prod-auth.mjs:568-601`); any other flag is "unknown option (not shown)" and exit 2 (`:154-176`, `:518-522`, value never echoed); no `.env`/file read except `auth.json`, the CLI `package.json` and the script itself (`:528`, `:543`, `:556`). Format `^sbp_(oauth_\|v0_)?[a-f0-9]{40}$` after trimming only the line end; whitespace and C0/C1 control chars (incl. bracketed-paste ESC) refused (`:263-268`); raw value dropped (`:603`). Token only in `Authorization: Bearer` (`:369`). No error object, `stack`, `cause`, Request/Response or body is ever printed: `apiRequest` returns only `{kind,status}` (`:376-401`), `main` catch prints `errorName` only (`:740-742`, `:756-765`), crash handlers likewise (`:797-798`). AC33 Node guards (`:184-192`, checked at `:511-515` before the token). AC41 reminder from `state.revokeLine` (`:491-495`, `:574`, `:600`), printed by `bail()` only when it equals one of the two fixed `MSG` texts (`:790`). | `AC14 + AC25: GET %s: plain FAILED line ...` (401/403/404/429/500/network/invalid JSON), `AC14 (CLI entry): spawned runs write no file`, `AC35: a thrown error whose message, stack and cause hold the token (cause: a Request) leaks nothing`, `AC35 (CLI entry): an %s error holding the token prints only its name`, `AC33: %s refuses, naming it without its value` (values hold the token), `AC33 (CLI entry) ...`, `AC34: %s (prompt and env var) is refused, never sent, never shown`, `AC13`, `AC12` (5 token-argument forms, pipe, `.env` in cwd ignored), `AC41 ...` incl. `AC41 (CLI entry)` uncaught/rejection and SIGINT; every in-process run asserts no token, no 8-char slice, no `Bearer <token>`, no ref | PASS |
| #13 secrets (response, record) | Only managed keys are read out of the GET (`:619`, `:722-728`); non-managed fields only counted (`:307-319`, prints a number at `:732`). Decision block (`:326-344`): time, mode, result, CLI version (validated `^[0-9A-Za-z.+-]{1,40}$`, `:256`), two 12-hex hashes, 16 rows of key/unit/before/after. No ref, host, URL, path, user or computer name. `auth.json`: no token, password, secret, URL, email or ref (read in full; the only `@` and 20-letter runs in the diff are the password character sets). | `AC18: non-managed fields (names and values) never appear ...` + negative control, `AC24: the block is last ...`, `AC39: the block holds the script's sha256 (12 hex) and no path, user or computer name`, `AC1` (secret/email/URL/ref scan + negative control), `AC28` literal scan | PASS |
| #13 echo restore | Raw mode on only around the hidden read and off in its `finally` (`:582-593`); again in `main`'s `finally` (`:743-752`); CLI entry `restoreEcho` in `bail()` before printing (`:787`), on `exit` (`:802`) and after `main` (`:804`). Ctrl+C in raw mode is a char, handled as abort before any token (`:434-437`, `:595-598`). | `AC35: Ctrl+C at the hidden prompt aborts, sends nothing, and restores echo`, `AC35: an internal throw ... echo is restored`, `AC35: echo is restored after a failed request and after a refusal`, `AC41 + AC35 (CLI entry): Ctrl+C (SIGINT) while the request is pending` (Linux; real-terminal echo proven with the fake TTY only, as qa-test notes) | PASS |
| #9 production auth controls | Allowlist of the 16 keys with weakest-allowed bounds, frozen, equal to the threat model T5 table (`:51-78`; checked: every bound matches T5, password sets are `letters_digits` or the two stricter CLI sets). `validateAuthFile` refuses a key outside the list (`:235`) and a target outside its bound (`:245`), before any request; types restricted (`:242-244`). Expected-current guard in every mode (`:271-278`, `:636-642`): AC8 refusal, no PATCH, no prompt. Pre-PATCH re-read compares every managed key (`:685-698`, AC37). PATCH body = only the pending keys with their target (`:701-704`), so only allowlisted, in-bound values are ever sent. Exactly one PATCH, no retry; re-read failure = `unknown` + `FAILED` (`:708-720`); non-managed change count > 0 = `FAILED` (`:731-735`). CLI version guard (`:547-551`). | `AC36: the script's allowlist is exactly the 16 keys of AC2, with the T5 bounds`, `AC36: %s target %j allowed=%s` (53 edges), `AC36` forbidden keys `hook_custom_access_token_uri`, `hook_send_email_uri`, `smtp_host`, `site_url`, `jwt_exp`, unknown key, `AC36: a weaker target refuses in main too`, `AC8` (other value, missing, `null`, `"5"`, `1` for true), `AC20: the PATCH body never holds an at-target, not-managed or unknown key`, `AC37` (3 changes; second GET failing), `AC38`, `AC21`, `AC7` | PASS |
| #14 production access | AC11 accident guard before anything else (`:43`, `:179-181`, `:507-510`; any value, even empty); no `.github/` file names `prod-auth` (grep: none). Apply needs a TTY before the token/GET (`:563-566`) and exact `yes` (`:676-682`); no skip flag. Host pinned (`:39`), URL built from the constant (`:348-350`) and asserted (origin, exact path, no query/hash, ref pattern, method) in the one request function (`:357-368`); `redirect: "error"` and `AbortSignal.timeout(30 s)` on every call (`:40`, `:370`); 3xx and redirect errors are `FAILED`, no second call. Imports only `node:fs`, `node:crypto`, `node:url`, `node:process` (`:32-35`); no `child_process`, no `import()`/`require`; files located from `import.meta.url` (`:46-48`); CLI version read as text (`:252-260`). | `AC11: %s set (any value, even empty) refuses before the token`, `AC11 (CLI entry)`, `AC11: no file under .github/ references prod-auth`, `AC19` (7 non-yes answers, no TTY in-process and CLI, 5 skip flags), `AC15` + negative control, `AC35: every request asserts origin and path; a bad ref never reaches fetch`, `AC35: a 302 with Location is FAILED, not followed`, `AC35: a redirect error and a timeout are FAILED, exit 1, no retry`, `AC23`, `AC40` + negative control, `AC40 (CLI entry): a decoy auth.json and CLI package in the working directory are not used` | PASS |
| #1-#8, #10-#12 | No route, UI, data access, payment, single-use item, role, AI, HTML or upload. #3: `scripts/` is not imported by app code; the token var is not `NEXT_PUBLIC_*`. | - | N/A (matches threat model section 2) |

## Line-by-line notes on `scripts/prod-auth.mjs`

- **argv:** only the ref (not secret) is accepted; a bad or duplicate ref, positional args and every other flag
  print fixed texts only. `--help` is answered before AC11/AC33 (prints only usage): harmless.
- **env:** `SUPABASE_ACCESS_TOKEN` is used only when non-empty and announced (`:570-574`); AC41 reminder follows on
  every exit after it was read, including crash and SIGINT (fix `6229c14`).
- **output/error objects:** the only values printed are fixed `MSG` texts, HTTP status numbers, counts, managed-key
  values (via `fmt`, JSON form, shortened at 120 chars) and the constructor name (`^[A-Za-z0-9_]{1,40}$`).
  `isTimeout` reads `e.name` inside `try` (`:404-410`); `Number(res.status)` inside `try`.
- **SIGINT:** after the PATCH was sent, prints `interrupted after the change was sent` + `state unknown` (`:799-801`;
  `state.patchSent` set before the PATCH, `:703`). Before: `Aborted`.
- **AC37:** compares with `canonical`, presence included, so a key that disappears or changes type is caught.
- **AC8 / Q5 review rule:** in this PR `expected` = `target` = the AC2 values for all 16 keys; no `expected` change
  needs a decision file.

## Rule 4 edit (`rules/database-and-deploy.md`)

- Exactly two lines change (rule 4 and the "Auth emails, rate limits, CAPTCHA" row), as AC27 requires.
- The replaced sentence matches `tasks/decisions/2026-12-03-4f-agents-no-production-access.md` word for word in
  substance: agents never access production, read-only included (no database connection, no Management API token, no
  dashboard, no production tools); only CI jobs with their own narrow credential (like `drift_reader`) and the person
  do; the person (never an agent) runs read-only `SELECT`s and the script's check mode.
- Nothing is weakened: "nobody changes production by hand", the write-tool ban and the emergency exception are
  unchanged; the new path (person + reviewed `auth.json` + `--apply`) is narrower than the dashboard it replaces.
  CI's narrow credential was already the 4e state.

## Threat model conditions and residual risks

- **C1-C5** are in the brief's "After merge, the person's steps" (`TASK_BRIEF.md`, "Security conditions"), worded as
  in the threat model section 6. Holds.
- **R1-R6** unchanged by the build; still accepted as written. R2's window is the code between `:685` and `:704` (no
  awaits other than the two requests).

## Findings (none blocking)

| # | Severity | File:line | Finding | Owner |
|---|----------|-----------|---------|-------|
| 1 | Low | `scripts/prod-auth.mjs:184-192` | AC33 list doesn't include `NODE_DEBUG_NATIVE` (read by Node 24.11). Its categories are native internals; the request headers live in JS undici, covered by `NODE_DEBUG`. Not shown to leak; add it to the refused list in a later change for defence in depth. | devops-cicd (later task) |
| 2 | Low | `scripts/prod-auth.mjs:240`, `:295`, `:340` | `unit` (from `auth.json`) goes into the decision block with only `\|` escaped; a newline in a unit would break the block's table. Repo-controlled and reviewed, no secret path. Suggest refusing control characters in `unit` in `validateAuthFile`. | devops-cicd (later task) |
| 3 | Info | `rules/AGENT_RULES.md` 12-13, `rules/security-baseline.md` row 14 | Still to align with the new rule 4 (12: "only through migrations ... applied by automation"; 13: "tools you're given for production are read-only"). Already recorded in the decision file. | the person (later framework PR) |
| 4 | Info | `scripts/gate-check.sh` `PROTECTED_SPEC` | `supabase/production/**` still not protected (Q4); AC36 is the compensating control and holds. | the person / security (later framework PR) |
| 5 | Info | `.gitleaks.toml` | R6: no explicit `sbp_` rule; tests build fixture tokens at run time; no `sbp_`+40-hex literal in the diff (grep). | security (later task) |

## Verdict

Every applicable row (9, 13, 14) has its control in the code and its abuse tests present and passing (267/267).
No token exposure path found; host and path pinned, redirects refused, timeout set, allowlist and bounds match T5,
expected-current and pre-PATCH re-check present, PATCH key-scoped, CI/agent and Node-option guards before the token,
built-ins only, the block is public-safe. **PASS**, subject to green CI on the final head and the person's
`framework-change-approved` label after `6229c14`.
