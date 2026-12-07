Result: PASS

# Task 6b security gate

Reviewer: security, 2026-12-07. Scope: `git diff f659d6a..bc8d482` (PR 53, `feat/6b-gate-app`), threat model
`specs/6b/threat-model.md`, builder handoff in `tasks/6b/TASK_BRIEF.md`. Nothing run against GitHub.

## Automated results

- Abuse tests, one file at a time through `scripts/db-lock.sh`: create 15/15, token 22/22, report 16/16, approval 5/5,
  onboard 18/18 (4 of 5 runs; one run timed out `P2 ... page 2 of 101 repos` under load, Finding 5).
- Mutation check (each control removed, its file re-run; restored afterwards): head-prefix compare, R2 PR head, revoke on
  mismatch, `repository_ids`, Host check, R3 protection pin, R6 clean checkout, R4 newest run, xtrace refusal, U4 (both
  layers together), L1 `actor.type`, P4/P5 `strict`, T3 expiry, K6 owner type, P2 `selected`, icacls ACE rule, state check,
  gate-check last line, `finally` revoke, P1 WORKSPACE and fork, PR closed, PR base: **every one turns a test red**.
  Layered controls that only go red with both layers removed: U4 (wrapper + node), tty (wrapper + node), K1 (`.git`
  walk + `git rev-parse`), M1 single use (`done` + server close), `esc` in `say` (messages escape on their own).
- `npm audit --audit-level=high`: exit 0 (1 low; no dependency change in this diff). Secret scan: gitleaks not
  installed here; manual grep of the diff finds no PEM or `ghs_` value (tests make throwaway keys at run time). CI's
  gitleaks job is the proof.
- Rows K1-K6, M1-M6, T1-T8, P1-P7, R1-R6, L1-L2, U1-U4, V1-V3: control present (`scripts/lib/gate-app.mjs`,
  `scripts/lib/approval.mjs`, wrappers) and an abuse test named by row in the five test files (handoff table).

## Round 2 (3611ac4, after 5b6f466; reviewed `git diff bc8d482..3611ac4`)

Findings 1-5 are fixed and verified; the round 1 FAIL is cleared.
- F1: gate-check's PR line now prints the full head (`scripts/gate-check.sh:335`). The line is inside `ws_gate`, in the
  6a-2 workspace block, and `pilot-history-gate` (29/29) still pins the single-repo code. `report` compares all 40
  characters (`gate-app.mjs` runGate). Test: `R2 ... sharing the first 12 characters`. Restoring the 12-character
  compare turns 2 tests red.
- F2: the user's SID comes from `System32\whoami.exe /user /fo csv /nh`, the key is granted with `*SID:F`, and the
  check reads the SDDL from `icacls /save`. The DACL must be protected, and every allow entry must be that SID, SY or BA.
  Results are judged by exit codes, so the display language doesn't matter. `app.json` is now written before the check,
  and a rerun tightens the key and recovers. Removing the protected-DACL rule or the SID rule turns tests red.
- F3: the hints use `MSYS_NO_PATHCONV=1` and `*<SID>`.
- F4: both wrappers now start node with an allow-listed environment. Test K5 plants GITHUB_TOKEN, ACTIONS_RUNTIME_TOKEN
  and the NODE_* variables and checks they're gone. HTTP calls now use `node:https` with `agent: false`: redirects
  aren't followed and TLS is verified. Nothing in `scripts/` reads `GATE_TEST_*`.
- F5: P2 test budget raised. Review's items (the plan is refused only when it's `free`, a 403 on the protection PUT
  is handled, protection fields are kept, an empty summary is refused, Windows taskkill /T) were checked and add no
  new risk.
- Tests, one file each: create 15/15, token 23/23, report 17/17, onboard 19/19, workspace-mode 27/27,
  pilot-history-gate 29/29.

6. **Low (new), `scripts/gate-app.sh:54`, `scripts/onboard-customer.sh:46`: exported bash functions pass the
   allow-list.** `compgen -e` doesn't list `BASH_FUNC_*%%`, so an exported function, for example `gh`, still reaches
   node and the gate-check bash it starts. This needs control of the person's environment, which already allows PATH
   to be changed, so the allow-list isn't widened beyond what PATH already gives. Fix later: build node's environment
   with `env -i` from the list, or exit 2 when any `BASH_FUNC_` variable is set.

## Findings (round 1)

1. **Medium, R2: `report` binds gate-check's PASS to a 12-hex prefix, not the exact head.** `scripts/lib/gate-app.mjs:538,543`
   (prefix of `scripts/gate-check.sh:335`). A prompt-injected agent with a push token makes two commits A (clean) and
   B (unreviewed) sharing 12 hex digits (a 48-bit birthday search, seconds of work), and swaps the PR head between the
   runner reading `<head-sha>`=B and gate-check running on A, then pushes B again before the R2 re-read: gate-check PASSes
   on A, the re-read sees B = argument, `success` is posted on B. Fix: compare all 40 characters (gate-check prints the
   full `PR_HEAD` in its "PR read" line, a one-line 6a change the orchestrator adds to scope, or `report` reads the
   bound `Head:` of the gate files); test: a fake gate-check reading a head with the same 12-char prefix -> no `success`.
2. **Medium, K3 / departure 7: the Windows ACL check depends on English `icacls` output, and `create` then orphans the
   key.** `gate-app.mjs:216-233,465-472`. On a Swedish Windows the summary line and the names (`NT INSTANS\SYSTEM`,
   `BUILTIN\Administratörer`) differ, and icacls writes the OEM code page (a name with å/ä/ö won't match). Every reader
   fails closed, and `create` stops after writing the key but before `app.json`, so the next `create` refuses ("key
   without record") while the App exists on GitHub: AC6 can't be done. `who.endsWith("\\<user>")` also accepts the same
   user name in any other domain. Fix (Git Bash only, no PowerShell): take the user's SID from `whoami /user /fo csv /nh`
   (regex `S-1-5-21(-[0-9]+)+`); grant with `icacls <file> /inheritance:r /grant:r *<SID>:F`; check with
   `icacls <file> /save <tmp in the key folder>` (UTF-16LE SDDL, language-independent), require a protected DACL
   (`D:P`), every allow ACE's SID in {that SID, `SY`, `BA`} and judge success by icacls' exit code only; delete the
   temp file. Write `app.json` before the ACL check so a failed check is re-runnable. Tests: a fake icacls writing a
   Swedish listing / an SDDL with `WD` or another `S-1-5-21-...` SID -> FAIL; only the user's SID -> PASS.
3. **Low: the "what to do" hints can't work in Git Bash.** `gate-app.mjs:252,469`: `"%USERNAME%:F"` is not expanded by
   bash, and Git Bash rewrites `/inheritance:r` and `/grant:r` as paths. Fix: `MSYS_NO_PATHCONV=1 icacls "$(cygpath -w
   '<key>')" /inheritance:r /grant:r "*<SID>:F"` (or `"$USERNAME:F"`).
4. **Low, U4/K5: environment that weakens TLS is not dropped.** `scripts/gate-app.sh:47`, `onboard-customer.sh:88`
   unset `NODE_OPTIONS`/`NODE_DEBUG` (and a non-existent `NODE_EXTRA_CA_CERTS_DEBUG`) but keep
   `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`: a leftover setting sends the JWT over an
   unverified or extra-CA TLS link. Agents can't set the person's environment (they never run as that user, threat model
   11), and `GATE_GITHUB_API` can only point at loopback, so this needs a second mistake. Fix: unset those three in both
   wrappers (or exit 2 when `NODE_TLS_REJECT_UNAUTHORIZED=0`); 6c's runner starts `report`/`token` with an allow-listed
   environment that never carries `GATE_GITHUB_API`.
5. **Low: flaky test.** `tests/integration/onboard-customer.test.ts:90` failed once in five runs (101 fake `gh` spawns in
   a `describe.concurrent`); fail-closed, but CI may go red. Fix: run that test serially or raise its budget.

## Departures and open questions

1. `report` needs `--workspace --app --pr`: **accepted** (`<owner>/<repo>` must equal the workspace's `app:` line).
2. gate-check inside `report` uses the person's `gh`: **accepted**; `report` itself never calls `gh` (T8 holds), and its
   own R2/R3 reads use the App's read token, so two independent reads must agree.
3. Third `read` token and `GET branches/<default>`: **accepted**: explicit repo and `{contents, pull_requests: read}`,
   answer checked, revoked before the POST; a missing `checks`/`app_id` field posts `failure` (fail closed). AC6 decides.
4. Listing token without `repository_ids`: **accepted**: `{metadata: read}` only, answer checked (`selected`, exact
   permissions), revoked in `finally`; push/gate/read tokens are still one-repo, so a later install change can't widen them.
5. Workspace/framework detection by root listing and origin name: **accepted**; an empty repo counts as neither, which is
   safe because tokens never reach beyond their one repo; onboarding re-checks the whole list on every run.
6. Protection rewritten without bypass lists; tag ruleset without bypass: **accepted** (the stricter direction; releases
   need the person to edit the ruleset, documented).
7. Crashed `report`'s lock removed by hand: **accepted**: a stale lock only blocks (fail closed); the message names the file.
8. Builder's departure 7 (English icacls): **not accepted**, Finding 2.

## Manual review notes

The key is read only inside node from its path; it is never in argv, env, a temp file or a message (unexpected errors
print only `e.name`). JWT: RS256, `iat` -60 s, `exp` +540 s, checked with `GET /app` (id, owner, `User`) before any
token. Every token request has explicit `repository_ids` (except the listing token, departure 4) and `permissions`; answers are
checked and revoked on mismatch; the gate and read tokens are revoked in `finally` and never printed. Manifest flow:
16-byte `state`, exact `Host`, hex code, one answer then closed, owner and permission checks drop the PEM. Values from
GitHub are pattern-checked and printed through `esc()`. Accepted limits: a process running as the person's Windows user
can read the key (6c); the check run's text carries gate-check's output (local paths) to the customer's repo.

Owner of the fixes: devops-cicd (Findings 1-4), qa-test (tests for 1, 2 and Finding 5). Re-gate after the fix.

## Orchestrator note, 2026-12-07

The branch was rewritten with the person's OK to drop a made-up test token from history (gitleaks). Commit af3934f has exactly the tree of the reviewed fd73011 (3611ac4 plus two changes: the planted token in gate-app-token.test.ts is built at run time, and two failure hints name /c/Windows/System32/whoami.exe, review round 2 nit). Security Low 6 (exported bash functions reach node) is left for the 6c runner, which starts these commands with a clean environment.
