Result: APPROVE

# Code review: task 5a (PR 49, branch feat/5a-setup-repo), round 2

Head reviewed: `eda48f9` (round 1 reviewed `a0aefe1`, also APPROVE). This round reviews `a0aefe1..eda48f9`. Reviewer:
code-reviewer, 2026-12-07.

## Checks done

- `bash -n scripts/setup-repo.sh`: OK. Export of `eda48f9`: PASS, tree `0cd292f28db2ac24de4c3b59eccfe3b964cac7c4`.
- `tests/integration/setup-repo.test.ts` (through db-lock): 19/19 passed. Three tests are new: an App owned by another
  account, gh's message from inside `$(...)`, and a source scan for here-strings.
- Round 1 AC findings still hold: the delta touches only `setup-repo.sh`, its two test files and the brief.

## Round 1 findings: status

1. should-fix 1 (gh error text lost in `$(...)`): **fixed.** `api` sends stderr to `API_ERR_FILE`, which is made
   once and removed by an EXIT trap, and `$(api_err)` reads that file. No `$API_ERR` uses remain. There is a test
   (HTTP 404 text shown from `REPO_JSON=$(api ...)`).
2. should-fix 2 (REPO case): **fixed.** `REPO` is set from `full_name` before any name comparison. No test (see 2 below).
3. should-fix 3 (a re-run after a failed bootstrap commit or push): **deferred.** The brief's Handoff records it as a
   follow-up.
4. should-fix 4 (cmd.exe splits the URL at `&`): **fixed** with `rundll32 url.dll,FileProtocolHandler "$1"`. That is
   the standard way and needs no cmd parsing. Still untested (tests force `OSTYPE=linux-gnu`).
5-10. Nits: deferred to the follow-up, as the brief records.

## Security changes in this round

- The conversion answer and the key are now piped with `printf '%s' ... |` and never go through a here-string.
  That is correct: bash older than 5.1, or a here-string larger than the pipe buffer, uses a temp file. Here-strings
  that remain carry only non-secret JSON (`REPO_JSON`, `pols`, `WF`, policy and protection bodies). The source scan
  test guards `CONV` and `APP_PEM`.
- App owner check: `owner.login` from the conversion must equal `ME`, and both come from GitHub, so the case matches.
  If it doesn't, the script stops before the key is stored, clears `CONV`, and says what to delete. There is a test.
- Host check on the local server: the server accepts only `Host: 127.0.0.1:<port>`. That matches what the script
  opens and the manifest's `redirect_url`, so it stops DNS rebinding without breaking the flow.
- Origin is printed as `${REMOTE#*@}`, so the userinfo is dropped. This happens only on the "not a github.com repo"
  path; elsewhere only the regex captures are used.

## New findings

1. **nit: AC1's wording is now out of date.** AC1 still says "identical to `d642f43` except the test owner", but
   `setup-repo.sh` and both test files now differ on purpose (round 2). Add one clause to AC1 (or a line in the
   Handoff naming the round 2 changes as the allowed exceptions), so that the AC6 provenance check doesn't read as a
   failure.
2. **nit: three of the round 2 fixes have no test.**
   - REPO canonicalisation: a remote such as `github.com/Owner/ERP` should end with "installed on owner/erp only".
     The stub matches `repos/<full_name>` exactly, so it would need case-insensitive routes.
   - The Host check: one request with a wrong Host should get 400.
   - The `msys*` `open_url` branch.

   The fixes are small and read correctly, so this is a nit.
3. **nit: `${REMOTE#*@}` removes text only up to the first `@`.** A userinfo with a raw `@` in the password (not
   %-encoded) would still print the rest of it. The case is rare, and `${REMOTE##*@}` (longest match) would be
   stricter.
4. **nit: `API_ERR_FILE` is shared.** A die message reads it right after the failing call, which is correct today. On
   the GATE_APP_ID PATCH-then-POST fallback, the message shows the POST's error, which is the useful one. Keep the
   die's `$(api_err)` right after the call when changing this code.
5. **nit: the CHANGELOG `[0.2.0]` entry doesn't mention the round 2 safety behaviour.** That covers the App owner
   check and the key never touching disk. Optional, since the script is new in 0.2.0 anyway.
