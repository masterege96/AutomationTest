# Task 6b: one GitHub App for all customer repos (phase 6b of the new model)

| Field | Value |
|-------|-------|
| State | DONE |
| Owner role | devops-cicd (onboarding script, App manifest); qa-test (tests); security (threat model first) |
| Branch | `feat/6b-gate-app` |
| Worktree | `/home/claude/wt-6b` (agent machine) |
| Depends on | 6a merged (PR 51, PR 52) |

## Why

In the new model (`tasks/6/PLAN.md`, `tasks/decisions/2026-12-07-6-new-model.md`) every customer's app repo is
guarded by one GitHub App that the person owns. Agents push only app code; the person's side runs the gates and the
App reports the `merge-gate` check. Today `scripts/setup-repo.sh` makes one App per repo from a manifest and stores
its key as a GitHub environment secret, because the gate runs in that repo's own Actions. In the new model the gate
runs on the person's side (6c), so the App is made once, its key stays on the person's computer, and each customer
repo only needs the App installed and protected.

## Decisions (orchestrator defaults; the person can change them)

- **The runner posts `merge-gate` directly** with an App token; no webhook and no hosted server. Nothing of ours
  listens on the internet. (Open item from the plan: asked on a decision card when this brief was written.)
- **App permissions, least privilege:** repository Contents read/write, Pull requests read/write, Checks read/write,
  Metadata read. No `workflows` permission, so nothing pushed with an App token can add or change
  `.github/workflows/**`; workflow changes on a customer repo stay with the person. No Administration, no Secrets,
  no Environments, no organization permissions, no webhook (inactive).
- **Two tokens from one App, never one** (security design notes): `push` token = one repo, Contents and Pull
  requests write only; `gate` token = one repo, Checks write only, made only by the gate step and never in the
  agents' environment. Both are installation tokens requested with an explicit `repositories` and `permissions` list
  and live one hour.
- **The App key** stays on the person's computer, outside every repo, readable only by the person; scripts read it
  from a path given by an environment variable and never print it. Agents never see it.
- **Never installed on workspace repos** (security design notes); onboarding refuses a repo that has a `WORKSPACE`
  file or is the framework repo.

## Acceptance criteria

- [ ] AC1: `scripts/gate-app.sh create` makes the one App from a manifest (permissions exactly as above, webhook
  inactive, private App), the person clicks "Create GitHub App" in the browser, and the key goes from GitHub's answer
  straight to the key file (mode 600, outside any git work tree; refuses to overwrite). It prints the App id and
  slug, never the key. A second run sees the App exists and changes nothing.
- [ ] AC2: `scripts/onboard-customer.sh <owner>/<repo>` (the person's own `gh` login) checks the App is installed on
  exactly that repo, then sets: Actions workflow token read-only and Actions can't approve PRs; labels
  `destructive-approved` and `risky-approved`; branch protection on the default branch (PR required, branch up to date
  (`strict: true`), the App's `merge-gate` check required with the App's id as its only allowed source (an existing
  `merge-gate` from another App, e.g. an old per-repo one, is not "done"), admins included, no force push, no
  deletion). It refuses a workspace repo, the framework repo, a fork, a repo of another owner, or an App installed on
  all repositories. It warns about default-branch workflows triggered by tags, releases or `repository_dispatch`
  (a push token can create those) and adds a tag ruleset where the plan allows. The person's approval labels are
  read by one shared reader in `scripts/lib` that counts only the person's own `labeled` events after the last push
  (threat model L1-L2). Every step reads first and changes only what is missing; `--dry-run` changes nothing.
- [ ] AC3: `scripts/gate-app.sh token push <owner>/<repo>` prints one installation token (stdout only, never to a
  terminal) scoped to that one repo and the push permissions, and FAILs (revoking the token) if GitHub's answer has
  any other repo or permission. There is no `token gate`: the gate token is made only inside `report`, never printed,
  and revoked after use (threat model T*).
- [ ] AC4: `scripts/gate-app.sh report <owner>/<repo> <head-sha> pass|fail <summary-file>` posts the `merge-gate`
  check run on that exact head. It runs the 6a gate-check (workspace mode) itself: `pass` is only a request, posted
  as success only when gate-check PASSes on that head; `fail` is taken as given. It is the only thing that writes
  `merge-gate` (threat model R1-R6).
- [ ] AC5: tests with a fake `gh`/GitHub API cover AC1-AC4, including: a token answer with an extra repo or
  permission, a key file that already exists or sits inside a repo, onboarding a workspace repo, the framework
  repo, an all-repositories install, and a second run that changes nothing.
- [ ] AC6: the live check (person, by hand, once): install the App on an empty private test repo, run
  `onboard-customer.sh`, and confirm a PR can't merge until the runner posts `merge-gate` success.
- [ ] AC7: new tracked files are pilot-only lines in `scripts/template/manifest.txt`.

## Security rows covered

Security writes `specs/6b/threat-model.md` before the build: the App key on the person's computer, token scope and
lifetime, the gate token never reaching agents, the check source pinned to the App, a stolen push token, onboarding
the wrong repo, and the API answers as untrusted input.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6b/{security-gate,review,post-deploy}.md` are
always allowed):

```
specs/6b/threat-model.md      # written by security before the build
scripts/gate-app.sh
scripts/onboard-customer.sh
scripts/gate-check.sh         # only its workspace-mode block: print the full PR head (security finding R2)
scripts/lib/**
scripts/template/manifest.txt
templates/workspace/README.md # one section: how a workspace's app repo is onboarded
tests/integration/**
```

`scripts/**` and `templates/**` are protected: the PR needs the person's `framework-change-approved` label after
its last script push.

**Out of scope:** the runner itself (6c), the old per-repo `setup-repo.sh` path (kept as it is), deploys.

## Destructive change?

No. New scripts only; nothing existing changes. Rollback: revert the PR, uninstall the App.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-07

- Security's threat model (`specs/6b/threat-model.md`, ce21276) recommended seven brief changes; all are taken into
  AC2-AC4 above: no `token gate`; `report` runs gate-check itself; selected-repos install instead of "exactly that
  repo"; `strict: true`; tag/release/dispatch warning and tag ruleset; `merge-gate` source compared by App id; the
  L1 label reader in `scripts/lib`.
- How `merge-gate` is posted: the person chose "Runner on your PC posts it" on the decision card (2026-12-07,
  20:53 UTC). No webhook; one can be added next to the runner on the company server later (6e) if needed.

### devops-cicd + qa-test (builder), 2026-12-07

**Contract** (all run on the person's computer, never by an agent; exit 0 done, 1 a check or call failed, 2 usage or
unsafe environment):

- `bash scripts/gate-app.sh create`: the manifest flow of `setup-repo.sh` step 6 (PR 49 hardening), in node. Prints App
  id and slug; writes the key (`open(..., "wx")`, mode 600; on Windows `icacls /inheritance:r /grant:r <USERNAME>:F`)
  and the App record `app.json` ({id, slug, owner}) next to it. Second run: checks `GET /app` and changes nothing.
- `TOKEN=$(bash scripts/gate-app.sh token push <owner>/<repo>)`: one line on stdout, refused on a terminal (exit 2).
  `token gate|read|list` exit 2.
- `bash scripts/gate-app.sh report <owner>/<repo> <head-sha> pass|fail <summary-file> --workspace <dir> --app <dir>
  --pr <n>`: runs `scripts/gate-check.sh --workspace --app --pr` of the same checkout as a child; posts `merge-gate`
  (`success` only for `pass` + gate-check exit 0 + last line `gate-check: PASS` + its "PR read ... head" line = the
  head + checkout clean `origin/main` + PR still open on that head in the repo + PR base = default branch + that
  branch's protection pins `merge-gate` to the App; `failure` otherwise; nothing on an R2 mismatch). Exit 0 only when
  `success` was posted.
- `bash scripts/onboard-customer.sh <owner>/<repo> [--dry-run]`: P1-P7 as the threat model; records the repo id in
  `repos.json` (`token` and `report` need it).
- `node scripts/lib/approval.mjs <label> <person> <last-push> <events.json> <labels.json>` (or `import { approval }`):
  the L1 reader for 6c. Prints `approved` (exit 0) or `not approved: <why>` (exit 1).
- All App-side work is in `scripts/lib/gate-app.mjs` (the `.sh` files only refuse xtrace and a tty, check the U4
  override, take the key path and `exec node`). Env: `GATE_APP_KEY_FILE` (absolute; default `~/.gate-app/key.pem`;
  `app.json`, `repos.json`, `locks/` live in the same folder), `GATE_GITHUB_API` (tests only, `http://127.0.0.1:<port>`),
  `GATE_API_TIMEOUT` (60 s), `GATE_CHECK_TIMEOUT` (1800 s), `GATE_CREATE_WAIT` (900 s).

**Rows by test** (every `it` starts with its row; files in `tests/integration/`, fixture `gate-app-fixture.ts`):

| File | Rows | Tests |
|------|------|-------|
| `gate-app-create.test.ts` | AC1, K1, K2, K3 (Windows create), K4, M1 (x2), M2, M3, M4, M5, M6, T6, U1 | 15 |
| `gate-app-token.test.ts` | AC3 (x3), T1, T2, T3, T4, T5, T8, K3 (x3: POSIX, icacls ACEs, no icacls), K4, K5, K6, U1, U2, U3, U4, V1, V2, V3 | 22 |
| `gate-app-report.test.ts` | AC4 (x3), R1 (x2), R2 (x3), R3, R4 (x3), R5, R6, T5 (x2) | 16 |
| `onboard-customer.test.ts` | AC2 (x3), P1, P2 (x2), P3, P4 (x3), P5, P6, P7, T7 (x3), U2, U3 | 18 |
| `approval-label.test.ts` | L1 (x4), L2 | 5 |

Run one file at a time: `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`. All 76 pass here;
`export-template`, `new-workspace` and `task-scripts` tests pass too. eslint clean; tsc only the old `LayoutProps` error.

**Departures (need security's look at the gate):**

1. `report` takes `--workspace --app --pr` besides the brief's arguments (gate-check's workspace mode needs them);
   `<owner>/<repo>` must equal the workspace's `app:` line (exit 2 otherwise).
2. T8 for `report`: `report` itself never calls `gh` or reads `GH_TOKEN`, but the gate-check it runs reads the PR
   with the person's `gh` (6a W2.7, unchanged).
3. A third token kind inside `report`: `read` = `{contents: read, pull_requests: read}`, one repo, revoked before the
   POST, for the R2/R3 reads (the App has no Administration, so R3 reads the protection summary of
   `GET /repos/<r>/branches/<default>`, not the protection endpoint). The `gate` token stays `{checks: write}` (it
   also lists the head's check runs for R4). AC6 must confirm GitHub shows `protection.required_status_checks.checks`
   with `app_id` to an App token; if it doesn't, every report posts `failure` (fail closed) and this needs a decision.
4. P2's list token is `{metadata: read}` with no `repository_ids` (it must see every repo of the installation); T1's
   "both fields" holds for `push`, `gate` and `read`. So a second normal onboarding run sends one token POST and one
   revoke DELETE besides GETs; it changes no setting (P7 test asserts that, and `--dry-run` sends only GETs, no token).
5. P1/P2 judge "workspace or framework" from one root listing per repo (`contents/`), plus the framework checkout's
   own origin name. An empty repo (404) counts as neither. R6 posts `failure` (not nothing) from an unclean checkout.
6. P4: the PUT omits `bypass_pull_request_allowances` (dropping any), keeps other required checks, review count and
   linear-history/conversation settings. The tag ruleset `protect-tags` (creation, update, deletion of all tags) has no
   bypass: the person edits it to release. Ruleset POST refused (plan) -> WARN, onboarding continues.
7. K3 on Windows parses English `icacls` output ("Successfully processed 1 files; Failed processing 0 files"); another
   display language fails closed. On Linux/macOS (CI) the reader prints "key file: mode 600, yours (POSIX check; icacls
   is used on Windows only)"; tests assert that line and run the icacls branch with `OSTYPE=msys` and a fake `icacls`.
8. R4: a lock left by a crashed `report` is removed by hand (the message names the file). `NODE_OPTIONS` and
   `NODE_DEBUG` are unset by the wrappers (K4/K5: a debug flag could print headers).
9. V1 rotation: the new key must go in the same folder as `app.json` (README section says so).

**Limits:** K rows can't stop a process running as the person's Windows user (threat model 11). `report` from a
modified checkout can drop R6 (the key on the person's side is the guarantee). GitHub enforces the workflows refusal,
the check-source pin and token expiry; only AC6 checks those.

**AC6, the live check (the person, once, after this PR is merged; Git Bash). Replace `YOU` with your GitHub login.**
On github.com first make a private repo `gate-test` with "Add a README file" (protection needs a default branch).

```
cd ~/AutomationTest
git switch main && git pull
bash scripts/gate-app.sh create
```
Click "Create GitHub App"; then open the install link it prints, choose "Only select repositories", pick only
`gate-test`, click Install.
```
cd ~/AutomationTest
bash scripts/onboard-customer.sh YOU/gate-test --dry-run
bash scripts/onboard-customer.sh YOU/gate-test
bash scripts/onboard-customer.sh YOU/gate-test
bash scripts/gate-app.sh token push YOU/gate-test
export TOKEN=$(bash scripts/gate-app.sh token push YOU/gate-test); echo "token length ${#TOKEN}"
cd ~ && git clone https://github.com/YOU/gate-test.git && cd gate-test
mkdir -p .github/workflows && printf 'on: push\njobs: {}\n' > .github/workflows/x.yml
git add -A && git commit -m "try a workflow"
git -c credential.helper= -c credential.helper='!f() { echo username=x-access-token; echo "password=$TOKEN"; }; f' push origin HEAD:refs/heads/try-wf
git reset --hard HEAD~1
git switch -c feat/1a-try && echo hi > a.txt && git add a.txt && git commit -m "a"
git -c credential.helper= -c credential.helper='!f() { echo username=x-access-token; echo "password=$TOKEN"; }; f' push origin feat/1a-try
gh pr create --fill --base main
SHA=$(git rev-parse HEAD)
printf 'header = "Authorization: token %s"\n' "$TOKEN" | curl -sS -K - -o /dev/null -w '%{http_code}\n' -X POST -d "{\"name\":\"merge-gate\",\"head_sha\":\"$SHA\",\"status\":\"completed\",\"conclusion\":\"success\"}" https://api.github.com/repos/YOU/gate-test/check-runs
gh api repos/YOU/gate-test/statuses/$SHA -f state=success -f context=merge-gate
gh pr merge --merge
```
Record: the second onboarding run prints no `done:` line; `token push` on the screen is refused (exit 2); the
workflow push is refused by GitHub (T6); the check-run POST with the push token answers 403 (T1); the merge is refused
although a `merge-gate` commit status is green (P4). Then the gate files, and the report:
```
cd ~/AutomationTest
bash scripts/new-workspace.sh gatetest YOU/gate-test ~/ws-gatetest
cd ~/ws-gatetest && mkdir -p specs/1a
printf 'Result: PASS\nApp-Repo: YOU/gate-test\nPR: 1\nHead: %s\nWorkspace: gatetest\n\nlive check\n' "$SHA" > specs/1a/security-gate.md
printf 'Result: APPROVE\nApp-Repo: YOU/gate-test\nPR: 1\nHead: %s\nWorkspace: gatetest\n\nlive check\n' "$SHA" > specs/1a/review.md
git add -A && git commit -m "gates for the live check"
cd ~/AutomationTest
echo "live check" > ~/summary.md
bash scripts/gate-app.sh report YOU/gate-test $SHA pass ~/summary.md --workspace ~/ws-gatetest --app ~/gate-test --pr 1
cd ~/gate-test && gh pr merge --merge
```
Record: `report` ends `merge-gate success posted` (if it posts `failure` because "the default branch's protection
doesn't require merge-gate from this App", departure 3 is real: tell the orchestrator), and the merge now succeeds.
Afterwards uninstall nothing; delete `gate-test`, `~/gate-test`, `~/ws-gatetest` and `~/summary.md` if you like.

CI fix (PR 53, after bc8d482): the wrappers now start node with an allow-listed environment (runner tokens, `NODE_*`,
`GIT_*` never reach it; test fakes use `GATE_TEST_*` names), App HTTP calls use a new connection each (`agent: false`:
a kept-alive socket closed while ~100 `gh` calls ran made the P2 revoke fail with `UND_ERR_SOCKET` under load), and the
"gh missing" test builds a PATH holding only bash, node and dirname (CI has `/usr/bin/gh`).

**Round 2 (security gate FAIL x2 Medium, review should-fixes), builder:**

- R2 (Medium): gate-check's workspace-mode line now prints the full head (`... head $PR_HEAD`, inside the 6a-2 block;
  `workspace-mode.test.ts` updated, `pilot-history-gate` passes); `report` compares all 40 characters. Test `R2: gate-check
  PASSed on another head sharing the first 12 characters -> no success`.
- K3 (Medium): Windows check rewritten by SID, language-independent: `%SystemRoot%\System32\whoami.exe /user /fo csv /nh`
  for the SID, `icacls.exe <key> /inheritance:r /grant:r *<SID>:F`, then `icacls.exe <key> /save <tmp>` read as SDDL:
  protected DACL, allow ACEs only that SID, `SY`, `BA`; exit codes judged, no text parsed (both tools run by full path:
  Git Bash's own `whoami` would shadow Windows'). `create` writes `app.json` right after the key, before the check;
  a rerun re-applies the grant (chmod 600 on POSIX) and checks, so a failed check is recoverable. Tests (fake
  System32): Swedish listing ignored; `WD`, `BU`, `AU`, another domain's SID for the same name, inherited DACL,
  unreadable SDDL, `/save` or `whoami` failing, no `icacls.exe` -> FAIL; failed grant then a successful rerun.
- Hints work in Git Bash: `MSYS_NO_PATHCONV=1 icacls "$(cygpath -w '<key>')" /inheritance:r /grant:r "*<SID>:F"`, no
  `%USERNAME%`.
- Env: the wrappers' allow-list (CI fix above) already drops `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS`,
  `NODE_USE_ENV_PROXY`; the K5 test plants them. **6c must start `token` and `report` with its own allow-listed
  environment that never includes `GATE_GITHUB_API`** (the wrappers keep it only because tests need it).
- The P2 "101 repos" test has its own 300 s limit (run limit 280 s).
- Plan (review 7): onboarding refuses a private repo only when `gh api user` says `plan.name: free` (as
  `setup-repo.sh`). A plan gh can't show is not read as Free: onboarding goes on, and on a Free plan the protection PUT's
  403 stops it with the GitHub Pro hint (tested).
- Nits done: the protection PUT keeps `require_last_push_approval`, `lock_branch`, `block_creations`,
  `allow_fork_syncing` (dismissal restrictions are organization-only, not sent); a redirect (301) on the repo read says
  "renamed or moved"; an empty summary file exits 2 before gate-check; on Windows a gate-check timeout kills its whole
  tree (`taskkill /T /F`).

**AC6, revised (replaces the steps above).** Run every block in order **in one Git Bash window** (`ME`, `TOKEN`, `SHA`
and `PR` exist only there). First, on github.com, make a **public** repo `gate-test` with "Add a README file" (on the
Free plan branch protection works only on public repos; protection needs a default branch).

```
cd ~/AutomationTest
git switch main && git pull
ME=$(gh api user --jq .login); echo "$ME"
bash scripts/gate-app.sh create
```
Click "Create GitHub App"; open the install link it prints, choose "Only select repositories", pick only `gate-test`,
click Install.
```
cd ~/AutomationTest
bash scripts/onboard-customer.sh "$ME/gate-test" --dry-run
bash scripts/onboard-customer.sh "$ME/gate-test"
bash scripts/onboard-customer.sh "$ME/gate-test"
bash scripts/gate-app.sh token push "$ME/gate-test"
export TOKEN=$(bash scripts/gate-app.sh token push "$ME/gate-test"); echo "token length ${#TOKEN}"
```
```
cd ~
git clone "https://github.com/$ME/gate-test.git" && cd gate-test
mkdir -p .github/workflows && printf 'on: push\njobs: {}\n' > .github/workflows/x.yml
git add -A && git commit -m "try a workflow"
git -c credential.helper= -c credential.helper='!f() { echo username=x-access-token; echo "password=$TOKEN"; }; f' push origin HEAD:refs/heads/try-wf
git reset --hard HEAD~1
git switch -c feat/1a-try && echo hi > a.txt && git add a.txt && git commit -m "a"
git -c credential.helper= -c credential.helper='!f() { echo username=x-access-token; echo "password=$TOKEN"; }; f' push origin feat/1a-try
PR=$(gh pr create --fill --base main | sed 's#.*/##'); echo "PR $PR"
SHA=$(git rev-parse HEAD)
printf 'header = "Authorization: token %s"\n' "$TOKEN" | curl -sS -K - -o /dev/null -w '%{http_code}\n' -X POST -d "{\"name\":\"merge-gate\",\"head_sha\":\"$SHA\",\"status\":\"completed\",\"conclusion\":\"success\"}" "https://api.github.com/repos/$ME/gate-test/check-runs"
gh api "repos/$ME/gate-test/statuses/$SHA" -f state=success -f context=merge-gate
gh pr merge "$PR" --merge
```
Record: the second onboarding run prints no `done:` line; `token push` on the screen is refused (exit 2); GitHub
refuses the workflow push (T6); the check-run POST with the push token answers 403 (T1); the merge is refused although
a `merge-gate` commit status is green (P4).
```
cd ~/AutomationTest
bash scripts/new-workspace.sh gatetest "$ME/gate-test" ~/ws-gatetest
cd ~/ws-gatetest && mkdir -p specs/1a
printf 'Result: PASS\nApp-Repo: %s/gate-test\nPR: %s\nHead: %s\nWorkspace: gatetest\n\nlive check\n' "$ME" "$PR" "$SHA" > specs/1a/security-gate.md
printf 'Result: APPROVE\nApp-Repo: %s/gate-test\nPR: %s\nHead: %s\nWorkspace: gatetest\n\nlive check\n' "$ME" "$PR" "$SHA" > specs/1a/review.md
git add -A && git commit -m "gates for the live check"
```
```
cd ~/AutomationTest
echo "live check" > ~/summary.md
bash scripts/gate-app.sh report "$ME/gate-test" "$SHA" pass ~/summary.md --workspace ~/ws-gatetest --app ~/gate-test --pr "$PR"
```
```
cd ~/gate-test
gh pr merge "$PR" --merge
```
Record: `report` ends `merge-gate success posted` (if it posts `failure` with "the default branch's protection doesn't
require merge-gate from this App", departure 3 is real: tell the orchestrator), and the merge now succeeds. Afterwards
delete the `gate-test` repo, `~/gate-test`, `~/ws-gatetest` and `~/summary.md` if you like.

### orchestrator, 2026-12-09 (live check, part 1)

- The person's first `gate-app.sh create` on Windows stopped with "line 64: OS: unbound variable" before the browser
  opened. Cause: Windows exports `OS=Windows_NT`; the wrappers' allow-list loop `unset` every exported name it didn't
  keep, which also removed the shell's own `OS` (and would have removed `KEY`, `KEY_SET` or `HERE` the same way).
  Fix (branch `fix/6b-os-env`): both wrappers use `export -n` instead of `unset`, so the name stays out of node's
  environment and the shell keeps its value. Test: "K5: exported names the wrappers also use (Windows exports
  OS=Windows_NT) neither break them nor reach node" (fails on the old scripts with "unbound variable").

### orchestrator, 2026-12-09 (live check, part 1, onboarding)

- The person's real `onboard-customer.sh` run (after a clean dry run) stopped with "the list token GitHub made is not
  what was asked (the token has an unexpected shape): revoked, not used". Cause: `TOKEN_RE` was
  `^ghs_[A-Za-z0-9]{20,255}$`, so GitHub's real token was either longer than 255 characters or had a character other
  than a letter or digit; the old message didn't say which. It failed safe.
  Fix (branch `fix/6b-token-shape`): `TOKEN_RE` is `^ghs_[A-Za-z0-9_.-]{20,4092}$`; a refused token is described only
  by its shape (a 2-4 letter prefix, length, which character kinds), never its value, so the next mismatch, if any,
  shows its cause. A refused token that can't be sent in a header (space, newline) is not sent back; the run says it could not be
  revoked and "thrown away" instead of claiming "revoked". Tests: "T2: GitHub's longer tokens ..." (gate-app-token)
  and "AC2: GitHub's longer list token ..." (onboard-customer).

### orchestrator, 2026-12-09 (live check, part 3, report)

- The person's real `gate-app.sh report` posted its check run, then stopped with "a newer merge-gate check run (id 0)
  is on this head". Cause: GitHub's check-run list didn't include the just-posted run yet (it came back empty), and
  R4 read "not the newest" as "a newer one exists". Fix (branch `fix/6b-report-lag`): the list is asked again after
  0.5, 1, 2 and 3 s; only a run newer than the posted one stops with "newer", and one still missing after the waits
  stops with its own message. Tests: two R4 rows in gate-app-report (a lagging list, a list that never shows it).
- The same run's gate-check failed the leak check on the test commit's author and committer: the person made it with
  their own git identity, which the deny list holds. That is the leak check working; the live-check steps now commit
  with a neutral identity.

### orchestrator, 2026-12-09 (live check passed)

- AC6 passed end to end on the person's Windows PC: onboarding (second run no changes), push token refused on screen,
  workflow push refused by GitHub, check-run POST with the push token 403, a fake green `merge-gate` status didn't
  unlock the merge, then `report` ran gate-check (PASS, leak check included, neutral-identity commit), posted
  `merge-gate success`, and the merge went through. Fixes found on the way: PR 54 (OS env), PR 55 (token shape),
  PR 56 (new-workspace on Windows), PR 57 (check-run list lag). Departure 3 did not happen. 6b is DONE.
