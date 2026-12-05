Result: PASS

# Security gate: task 4ic (gate-run fetches the PR head in private repos; org-owned repo FAIL line)

Author: security (Gate), 2026-12-04, fresh context (not the builder's, not code-reviewer's; `specs/4ic/review.md`
not read). Reviewed: `git diff f315329...a997d14` (PR #41, branch `ci/4ic-gate-private-repos`) against
`tasks/4ic/TASK_BRIEF.md`, `specs/4i/threat-model.md` section 4 T8 (items 1-7), T9, F8, F9, residuals R3 and R8, and
`roles/security.md`. No code, test, workflow, setting, label or secret touched; no GitHub write except this push.

## Re-gate at 49be201 (main merged)

security, 2026-12-05, scope: what merge commit 49be201 (main 4fc2aa6 = PR #40, slice 4ib-3) changed in the 4ic work.
PR #40's own content was gated and merged on main (`specs/4ib3/security-gate.md`); it is not re-reviewed here except
where it meets 4ic. Result: **PASS**, no new finding; the table and findings below (at a997d14) still hold.

- **4ic controls unchanged:** blob IDs at 49be201 equal 2d1db9d for `.github/workflows/gate.yml`,
  `scripts/bootstrap-check.sh`, `scripts/gate-check.sh`, `scripts/gate-report.sh`, `ci.yml`, `drift.yml` and the
  4ic tests (`gate-fetch`, `bootstrap-check`, `gate-check`, `gate-spoof`, `pilot-history-gate`). `git diff 2d1db9d
  49be201` touches none of them.
- **Auto-merged files:** `tests/integration/gate-app.test.ts`: main's change only lets the workflow list include
  `template.yml` in the pilot (three files in the template, keyed on `TEMPLATE_VERSION`); 4ic's two added lines are
  intact, and the TM29/token checks still run over every workflow file, `template.yml` included.
  `templates/template-repo/README.md`: 4ic's "Visibility" bullet (gate fetch works in private repos) and main's
  "Placeholder app" bullet both present; no stale "public repo until 4ic" text. `tasks/4i/TASK_BRIEF.md`: Handoff
  entries from both sides kept, no conflict markers in any of the three files.
- **Where 4ib-3 meets 4ic:** `template.yml` (pilot-only, never exported) has no fetch step and no token use: read-only
  `contents: read`, `persist-credentials: false`, no secret, no `github.token`; it runs the exported tests, so
  `gate-fetch.test.ts` now runs in CI inside the template. That test uses only a 127.0.0.1 fixture remote and fake
  tokens, and strips `GIT_*`, `GH_*`, `GITHUB_TOKEN` and proxy vars from its child env, so it cannot reach or print a
  real token there. Manifest: 4ic's `F tests/integration/gate-fetch.test.ts` line kept beside main's new T/P lines.
- **Tests at 49be201** (`db-lock.sh run`, one file at a time, gitleaks 8.30.1 on PATH): gate-fetch 38/38, gate-app
  281/281, export-template 227/227. `node scripts/export-template.mjs HEAD`: PASS (82 files, tree 37efffa); the
  export holds `ci.yml`, `drift.yml`, `gate.yml` only, and its `gate.yml`, `bootstrap-check.sh` and
  `gate-fetch.test.ts` are byte-identical to the pilot's.
- **CI:** at 49be201 `secrets` success, `gate-open` success, `gate-report` success; `gate-run`/`merge-gate` failure
  with gate-check reasons only (this gate stale; `framework-change-approved` label older than the merge push: the
  person re-applies it). gate-run reached gate-check, so the 4ic fetch of the PR head worked on the merged head.
  `verify`, `db-check`, `template-export` were cancelled at 49be201 by the next push (945bd80, review doc only) and
  were still in progress there when this was written; their result is not part of this gate.

Changed paths (all inside the brief's allowed paths): `.github/workflows/gate.yml`, `scripts/bootstrap-check.sh`,
`scripts/template/manifest.txt`, `templates/template-repo/README.md`, `tests/integration/**`, `tasks/4i/**`,
`tasks/4ic/**`. `scripts/gate-check.sh`, `scripts/gate-report.sh`, `ci.yml`, `drift.yml`, `package.json` and
`package-lock.json` are unchanged. Protected paths changed (`.github/**`, `scripts/**`): the person's
`framework-change-approved` label is still needed (not checked here; the merge-gate reads it).

## 1. T8 items 1-7 and T9: control, abuse test, result

| Item | Control (file:line at a997d14) | Abuse test (`tests/integration/...`) | Result |
|------|--------------------------------|--------------------------------------|--------|
| T8.1 token only in the fetch step | `gate.yml:60` `FETCH_TOKEN: ${{ github.token }}` (a name git/gh never read); `Gate` (`:160`) and the post-fetch step (`:73`) have no `env:` token; `github.token` 3 times in the file (fetch, read step `GH_TOKEN`, gate-report `RUNS_READ_TOKEN`); no `secrets.*` in `gate-run` | gate-fetch "AC-E2: the fetch step's env: is exactly ...", "AC-E2/AC-E5: in gate-run only the fetch step and the read step have a token ...", "AC-E2: FETCH_TOKEN appears nowhere in gate.yml outside the fetch step"; gate-check `AC24` (count 3); gate-spoof, gate-app TM29 | pass |
| T8.2 one-shot, URL-scoped helper | `gate.yml:64-67`: `-c credential.helper=` first, then `credential.$GITHUB_SERVER_URL.helper`, helper answers only `get`; `\$FETCH_TOKEN` is escaped so argv holds the literal text and the helper's own shell expands it onto git's credential pipe; `--no-tags --no-recurse-submodules`; `GIT_TERMINAL_PROMPT: "0"` (`:61`); no `set -x`/`GIT_TRACE*`/`GIT_CURL_VERBOSE`/`extraheader`/`base64` | gate-fetch "AC-E2: one git command ...", "AC-E2: $FETCH_TOKEN occurs once in the run block, escaped ...", "AC-E2: the fetch step has no trace ...", "AC-E2: in the whole judge job no GIT_TRACE* ..."; fixture "private remote, the job token -> ... token nowhere in output, argv, .git or HOME; no inherited helper ran" (recording helpers in global config, a `git` argv recorder, base64 search) | pass |
| T8.3 inputs and pin | `PR`, `HEAD_SHA` via `env:` only; `gate.yml:63` `^[1-9][0-9]*$` before any use, else `::error::`, exit 1; fetch failure `::error::`, exit 1 (fail closed); head-SHA pin `:68-70` unchanged | gate-fetch "AC-E5: the PR number is matched ... before anything else", 9 bad `PR` values "no request reaches the remote", "the head-SHA pin still holds", wrong/empty token -> `::error::` | pass |
| T8.4 post-fetch check | `gate.yml:73-82`, no token: `git config --local --get-regexp '^credential\.|extraheader$'`, output discarded, only exit 1 passes (found or unreadable fails); origin URL with `@` fails | gate-fetch "AC-E5: the post-fetch step reads ...", planted `credential.helper`, `credential.<url>.*`, `http.<url>.extraheader`, `http.extraheader`, `extraHeader`, user/token in URL, unreadable config; value never printed | pass (finding L1) |
| T8.5 one code path | No `repository.private`, `visibility` or `github.event.repository` expression in `gate-run` | gate-fetch "AC-E3: one code path ..."; fixture "public remote (no auth) -> the same run block ... no Authorization header is ever sent" | pass |
| T8.6 what a PR controls | Remote URL from the base checkout (`persist-credentials: false`, `:49`), host from `GITHUB_SERVER_URL`, refspec from the validated number; no tags, no submodules; no PR checkout, no PR code run; `timeout-minutes: 5` (`:31`) | gate-check AC23 (no checkout/switch/worktree/reset after the fetch), 4b/4c/4ca/4cb static tests pass unchanged | pass |
| T8.7 forks | Unchanged: base token reads `refs/pull/<n>/head`; fork PRs get no push times; README step 7 keeps "Allow forking" off for private repos | gate-spoof, gate-check (unchanged, pass) | pass |
| T9 org-owned repos | `bootstrap-check.sh:280-292` reads only the repo's own top-level `owner.type` (node JSON parse); `User` PASS, `Organization` FAIL "merge-gate label approval needs a personal-account repo (owner is an organization)", anything else/unreadable FAIL (fail closed); the org-secrets check (`:338`) reuses it with the same logic as before; README step 1 (`README.md:23-27`) says the same | bootstrap-check "personal-account repo (owner User) -> PASS ...", "organization-owned repo ... -> only the owner line FAILs ...", org-owned fork/template FAIL, nested-org-objects PASS, 403/404/500/no code and 14 odd answers FAIL, offline/not signed in unchanged | pass |
| 13 Secrets | No new secret, variable or environment; job permissions unchanged (`contents: read`, `pull-requests: read`); the token is the job's own, auto-masked, expires at job end | as T8.1/T8.2 | pass |
| 1, 2, 4-12 | N/A (no route, UI, data model, payment, upload, AI or client change) | - | - |

## 2. Manual review of the token's exposure

- **argv:** the outer shell receives `\$FETCH_TOKEN` inside double quotes, so git's argv (and `GIT_CONFIG_PARAMETERS`,
  which git exports to its children) holds the literal text `$FETCH_TOKEN`, never the value. Confirmed by the fixture's
  argv recorder.
- **Files and `.git/config`:** the helper is only given with `-c`; nothing calls `git config` to write; the helper
  answers `store`/`erase` with exit 0 and no action. The fixture checks every file under `.git` and HOME and that
  `.git/config` is byte-identical.
- **`FETCH_HEAD` (devops deviation: `--no-write-fetch-head` left out):** checked locally:
  `FETCH_HEAD` holds one line, `<sha>\t\t'refs/pull/1/head' of <remote URL>`. The URL is origin's, which the post-fetch
  step proves has no `@`, and git never puts helper credentials into it. The file stays on the runner (no artifact,
  no upload). No leak; the deviation is accepted. (The stated reason, a static test banning the word "write" in the
  judge job, is a test quirk, not a security reason; harmless.)
- **Logs:** no trace variables; `GIT_TERMINAL_PROMPT=0`; on failure git prints only the URL; the `::error::` line
  carries only the validated `$PR`; Actions masks `github.token` anyway.
- **Inherited helpers:** `-c credential.helper=` (git applies credential config with every matching entry in order,
  so the empty value clears system, global and local helpers, URL-scoped ones included). The fixture's recording
  helpers in an isolated global config never run.
- **Redirects to other hosts:** checked locally with a stub that answers 302 to a different host
  (`127.0.0.1:A` -> `localhost:B`), both before and after the 401 challenge, with the step's exact command:
  host B never received an Authorization header (curl does not carry auth across hosts; the helper is scoped to
  `$GITHUB_SERVER_URL`, so git asks it nothing for host B; the fetch then fails closed). git's default
  `http.followRedirects=initial` applies.
- **Reach from PR code:** no PR code runs in `gate-run`. `FETCH_TOKEN` is in the environment of the fetch step's
  processes only (git, `git-remote-https`, `index-pack` parsing the PR's pack): a packfile parser bug is residual R3,
  already recorded as "now with a read-only, job-scoped token in the same process". Hooks (`reference-transaction`)
  come only from the base checkout's `.git/hooks`/config, which the PR doesn't control. Later steps get no token from
  this step (no `GITHUB_ENV` write).

## 3. Findings

- **L1 (Low, defence in depth; owner devops-cicd; not blocking).** `gate.yml:76` runs
  `git config --local --get-regexp` without `--includes`, so a credential in a file pulled in by `include.path` or
  `includeIf.<cond>.path` is not seen. Verified locally: an `http.<url>.extraheader` in an included file gives
  exit 1 (pass) with `--local`, exit 0 with `--local --includes` or with no file option. This matters because
  `actions/checkout` v6+ persists credentials (when `persist-credentials: true`) in a separate file under
  `RUNNER_TEMP` referenced by `includeIf.gitdir:...path`; T8 item 4's example (no `--local`) would follow includes.
  Today it is not exploitable: `persist-credentials: false` is kept and statically enforced (gate-fetch "AC-E2: ...
  no persist-credentials: true in the file ..."), and the fetch writes no config. Suggested fix in a
  later framework task: add `--includes` and also fail on any `include.path` / `includeif.*` entry, with a fixture
  test for an included extraheader.
- **I1 (Info).** The post-fetch check covers the repo (`--local`) config only, as T8 item 4 and AC-E5 specify; the
  runner's global/system config is not read. The fetch itself ignores inherited helpers (`credential.helper=`), and
  no later step in `gate-run` talks to a remote.
- **I2 (Info).** CI on a997d14 runs `pull_request_target`, i.e. main's `gate.yml`, so the new fetch is not exercised
  in CI until merge; the private-repo proof is AC-E6 / AC-G3 (b) by the person in 4id (residual R8).

## 4. Automated results

- Tests, run here one file at a time through `bash scripts/db-lock.sh run -- npx vitest run <file>` (git 2.43.0,
  node 22): `gate-fetch` 38/38, `gate-check` 85/85, `gate-app` 281/281, `gate-spoof` 299/299,
  `pilot-history-gate` 29/29, `bootstrap-check` 187/187.
- CI check runs on a997d14 (REST, read at review time): `secrets` success, `db-check` success, `gate-open` success,
  `gate-report` success, `Supabase Preview` skipped, `verify` in progress; `gate-run` failure and App `merge-gate`
  failure for the expected reasons only (`specs/4ic/security-gate.md` and `specs/4ic/review.md` missing, no
  `framework-change-approved` label yet). The fetch step of main's `gate.yml` succeeded.
- Secret scan: CI `secrets` success; the diff adds no key, token or URL with userinfo (test tokens are random at run
  time).
- `npm audit`: not applicable (no dependency change).
- Supabase advisors / RLS: not applicable (no database change).

## 5. Manual diff review (role checklist)

No new route, no client-trusted value, no SQL, no `dangerouslySetInnerHTML`, no new env var reaching a client, no
LLM output, no upload. No `${{ }}` in the new `run:` blocks; event values arrive through `env:`. The README changes
(personal-account repos only; "works in public and private repos" while keeping the paid-plan note) match T9/F9 and
the 4ib-1 handoff.
