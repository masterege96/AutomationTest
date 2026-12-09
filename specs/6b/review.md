Result: APPROVE

## Fix review (b5df869, branch fix/6b-report-lag)

Date: 2026-12-09.

### Findings

- Correct: retries the list at 0, 0.5, 1, 2, 3 s (6.5 s total, matches the message); breaks on `newest >= posted.id`; `>` gives the old "newer" stop, `!==` after the loop gives the new "not listed" stop. Numeric id comparison, both sides validated by `isId`.
- Tests prove it: `listLag = 2` drops the posted run from the first two reads and expects success (fails on origin/main with "id 0"); `listLag = 99` expects exit 1 with the new message and no "newer" claim (also fails on origin/main). The existing "newer run (id 999999)" R4 test still passes. Fixture lag decrements per list read (per page), which is fine for one-page lists.
- Nits, non-blocking: the lag tests don't themselves assert token revocation after the wait (covered by the T5 tests); the "6.5 s" in the message is a literal that would drift if the wait list changes.

### What I ran

- `git diff origin/main..HEAD`; `npx vitest run tests/integration/gate-app-report.test.ts` (19/19) and `gate-app-token.test.ts` (25/25) via `scripts/db-lock.sh`; ran the two new tests against origin/main's gate-app.mjs: both fail, as they should.

## Earlier reviews

Result: APPROVE

## Fix review (c0a77e6, branch fix/6b-token-shape)

Scope: `git diff cc603d4..c0a77e6`, which answers the review of cc603d4, and the whole `git diff origin/main..HEAD`
(gate-app.mjs TOKEN_RE and tokenShape, the revoke path in mint, the fixture token swap, two new tests, threat-model
T2, and the brief note).

Earlier findings, all resolved:
- (must) Brief note: it now gives the old rule exactly (`^ghs_[A-Za-z0-9]{20,255}$`). The cause is stated as one of
  two things (longer than 255 characters, or a character other than a letter or digit), and the note says the old
  message didn't say which. It no longer states a guess as fact. The 2-4 letter prefix and the 4092 cap match the code.
- (must) Threat-model T2: the control now gives `^ghs_[A-Za-z0-9_.-]{20,4092}$` with the date and reason, says a
  refused token is shown only by its shape, and covers the case where a token can't go in a header. The abuse-test
  column names the new test.
- (nit) Test: the space and newline cases now require no DELETE, "could not be revoked" and "thrown away, not used".
  Every other case requires exactly one DELETE and "revoked, not used". It no longer accepts either outcome.
- (nit) The quote exclusion is gone from `sendable`. A quote is legal in a header value, so a quoted token is now
  revoked, and the test expects that (1 DELETE). TOKEN_RE still refuses quotes, so a quote can never reach the git
  credential helper.
- (nit) The message is now `(... unexpected shape: prefix ghs, N characters, uses ...)`, with no nested brackets.
- (nit) The tokenShape prefix is now 2-4 letters.
- (nit) The fixture swap can still overwrite an entry. It was left unchanged on purpose, and no test reuses a value.

Correctness of the whole change:
- TOKEN_RE `^ghs_[A-Za-z0-9_.-]{20,4092}$` gives at most 4096 characters, the same bound as the revoke path. Any
  token it accepts is header-safe and credential-helper-safe: no whitespace, quote or control character.
- tokenShape prints the prefix (only when it is 2-4 letters followed by `_`), the length, and which character kinds
  appear in the rest. No secret characters appear. The test checks that "S3cr3tPart" never shows, and failedClean
  checks that stdout is empty and SECRET_MARKS finds nothing.
- mint: a token is sent back to be revoked only when it is printable ASCII with no space (`[\x21-\x7e]{1,4096}`).
  Otherwise the run says it could not be revoked and reports "thrown away". revoke() already catches API errors. The
  message goes through `say`, which escapes it.
- Fixture: a patched token takes over the real token's record, so it can be used and its revocation is seen. The
  onboard AC2 test relies on this when it asserts that every token is revoked.

Must-fix: none.

Nits (no change required):
1. `scripts/lib/gate-app.mjs` tokenShape: if a malformed token has no real prefix but starts with 2-4 letters and
   `_`, those letters are shown. This leaks very little and is acceptable.
2. The fixture swap can overwrite an entry (carried over, see above).

What I ran (PATH=/opt/node22/bin:$PATH, at c0a77e6):
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/gate-app-token.test.ts`: 25/25 pass.
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/onboard-customer.test.ts`: 20/20 pass.
- `npx eslint scripts/lib/gate-app.mjs tests/integration/gate-app-fixture.ts tests/integration/gate-app-token.test.ts
  tests/integration/onboard-customer.test.ts`: clean.
- Mutations (each reverted afterwards; the working tree is clean). Restoring the old TOKEN_RE makes the new T2 test
  fail. Making `sendable` always true makes it fail with "expected [DELETE] to have a length of 0 but got 1".

## Earlier reviews

Result: APPROVE

## Fix review (14540e9, branch fix/6b-os-env)

Diff `origin/main..14540e9`: in both wrappers, `unset "$v"` becomes `export -n "$v"` in the allow-list loop, the
comment is updated, a test is added to gate-app-token.test.ts, and the orchestrator added a note to the brief.

Correctness (checked with bash 5.2, set -uo pipefail):
- `export -n` takes the name out of node's environment and keeps the shell's value. Planted OS, KEY, KEY_SET, HERE,
  REPO_RE, BASH, SHELLOPTS and BASHOPTS (the last two are readonly) all exit 0, none reaches `env`, and `$OS`/`$BASH`
  keep their values. The old `unset` would also have broken on an exported `BASH`.
- Names that are not valid identifiers (Windows `ProgramFiles(x86)`, `CommonProgramFiles(x86)`, `=C:`) are never
  listed by `compgen -e`, so `export -n` never runs on them and nothing fails under set -u. They do still reach node,
  exactly as they did with `unset`. This is harmless: node, git and gh read no such names, and none can be NODE_* or
  GIT_*. Also, the script has no `set -e`, so a failed `export -n` could never abort it.
- No other line can break this way. After the loop the only expansions are HERE, OS, KEY_SET, KEY, BASH and the
  arguments. All of them are set by the script or by bash itself, and `export -n` keeps them.

Tests: gate-app-token 24/24 and onboard-customer 19/19 pass. Mutation: with origin/main's gate-app.sh, the new test
fails at runtime ("line 64: HERE: unbound variable"), not only at the source grep.

Nits (no change required):
1. `scripts/gate-app.sh:49`, `scripts/onboard-customer.sh:41` (devops-cicd): "Every other exported variable is taken
   out" overstates it. Names that aren't identifiers (e.g. `ProgramFiles(x86)`) pass through. Worth adding one
   clause when this is next touched.
2. `tests/integration/gate-app-token.test.ts` (qa-test): only the source grep covers onboard-customer.sh, with no
   runtime case for it. `(await import("node:fs")).readFileSync` and `spawnSync("mkdir")` could use the already
   imported `readFileSync` and `mkdirSync`.

Earlier rounds: round 2 review of PR 53 (merged as 6b764b0), `git show 6b764b0:specs/6b/review.md`.
