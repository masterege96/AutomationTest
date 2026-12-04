# Task 4ic: gate.yml fetches the PR head in private repos (slice 4ic of task 4i)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (devops-cicd building; drafted by devops-cicd for the orchestrator/product-spec to confirm) |
| Owner role | devops-cicd (`gate.yml` fetch step, post-fetch check, error texts, `bootstrap-check.sh` owner line, README); qa-test (static tests, the auth-requiring remote fixture, org-owned tests) |
| Branch | `ci/4ic-gate-private-repos` (from main at f315329) |
| Worktree | `/home/claude/wt-4ic` (agent machine) |
| Depends on | 4ib-1 and 4ib-2 (merged); independent of 4ib-3 (PR #40) except that both touch `tasks/4i/TASK_BRIEF.md` (Handoff only) |

## Goal

The merge gate's judge (`gate-run`) fetches the PR head in private repositories too, with the job's own read-only
token handed to one `git fetch` only, exactly as `specs/4i/threat-model.md` section 4 T8 requires. Org-owned repos are
told plainly that label approval can't work for them (T9). `gate-check.sh` and `gate-report.sh` are unchanged.

## Acceptance criteria

Copied from `tasks/4i/TASK_BRIEF.md` section E (AC-H1); that brief is the source of truth.

- [ ] **AC-E1:** Given a private repo with the gate set up, When a PR is opened, Then `gate-run` fetches the PR head and
  judges it (PASS or FAIL by `gate-check.sh`), instead of failing at the fetch.
- [ ] **AC-E2 (F8):** The fetch uses the `gate-run` job's own `GITHUB_TOKEN` (job permissions unchanged:
  `contents: read`, `pull-requests: read`); no new secret, variable or environment. Only the step "Fetch PR head"
  receives it, through `env:` under a name git and gh don't read by themselves; git gets it from a credential helper
  given with `-c` on that one `git fetch` command, scoped to `$GITHUB_SERVER_URL`, preceded by `-c credential.helper=`;
  the token never appears in a command-line argument, a file, `.git/config`, base64 form or output. The fetch passes
  `--no-tags --no-recurse-submodules`; the step sets `GIT_TERMINAL_PROMPT=0` and no `GIT_TRACE*`/`GIT_CURL_VERBOSE`/
  `set -x`. `persist-credentials: false` stays; no PR code is checked out or run (the existing 4b/4c/4ca/4cb static
  tests still pass, updated only where the fetch step changes).
- [ ] **AC-E3 (F8):** The fetch step has one code path for public and private repos: `gate.yml` contains no
  `repository.private` or `visibility` expression (static test), and a public-repo fixture/static test shows the same
  command.
- [ ] **AC-E4:** The `::error::` texts name the README Phase 0 checklist step instead of "step P3".
- [ ] **AC-E5 (F8):** A step after the fetch, with no token, fails the job if the repo's git config holds any
  `credential.*` or `http.*extraheader` entry, or `remote.origin.url` contains `@`. Static tests: no step other than
  the fetch step has `github.token` or `secrets.*` in its `env:` in `gate-run` except the existing "Read label time and
  push times" step; the `Gate` step has none; `PR` is matched against `^[1-9][0-9]*$` before use. Fixture: a
  private-style remote requiring auth (local `git http-backend` or a stub) fetches with the helper and leaves no
  credential in `.git/config`.
- [ ] **AC-E6 (F8; live, AC-G3 (b)):** In a private throwaway repo, a PR's `gate-run` log shows the fetch succeeding
  and contains no token, and `gate-check.sh` judges the PR. (The person, with git-release, in 4id; see "Needs the
  person".)
- [ ] **AC-E7 (F9):** For an organization-owned repo, `bootstrap-check.sh` prints a FAIL line "merge-gate label
  approval needs a personal-account repo (owner is an organization)" until decision D2 is made, and the README's Phase
  0 step 1 says the same.
- [ ] **README (4ib-1 Handoff note for 4ic):** the template README's "Your copy > Visibility" sentence ("works only in
  a public repo ... until a template version says private repos are supported") is replaced: the gate works in public
  and private repos; the GitHub plan note (protection and environments need a paid plan for private repos) stays.

## Security rows that apply

Gate integrity (S14 family): `specs/4i/threat-model.md` section 4 T8 (design, items 1-7) and T9; findings F8, F9;
residual R3 (git packfile parser) and R8 (private copies proven only in parts). No design change: if the build needs
one, devops-cicd stops and reports before building it.

## Design as built (T8 items 1-7, one by one)

1. Only "Fetch PR head (read only) and pin it to the reported SHA" gets the token: `FETCH_TOKEN: ${{ github.token }}`
   in its `env:`. The `Gate` step has none; the other `github.token` uses stay as they are ("Read label time and push
   times" `GH_TOKEN`, gate-report's `RUNS_READ_TOKEN`).
2. The fetch is one command (quoting as in the file):
   `git -c credential.helper= -c "credential.$GITHUB_SERVER_URL.helper=!f() { test \"\$1\" = get || exit 0; echo username=x-access-token; echo \"password=\$FETCH_TOKEN\"; }; f" fetch --no-tags --no-recurse-submodules origin "+refs/pull/${PR}/head:refs/pr/head"`.
   The command line holds the literal text `$FETCH_TOKEN`; the helper's own shell expands it and hands it to git on
   the credential protocol's pipe. `GIT_TERMINAL_PROMPT: "0"` in the step's `env:`; no trace variable, no `set -x`.
3. `PR` and `HEAD_SHA` come through `env:`; `PR` must match `^[1-9][0-9]*$` before the fetch (else `::error::`, exit
   1). The head-SHA pin is unchanged. A failed fetch prints one `::error::` line and exits 1 (fail closed).
4. The next step, "No credential in the git config (after the fetch)", has no `env:` token. It fails the job if
   `git config --local --get-regexp '^credential\.|extraheader$'` finds any entry or can't be read (any exit code
   but 1; output discarded, never printed: an extraheader value would be a credential) or if
   `git config --get remote.origin.url` contains `@`. (`--no-write-fetch-head`, shown in T8's example, is left out:
   `gate-check.test.ts` bans the word "write" in the judge job, and `FETCH_HEAD` holds only the SHA and the URL.)
5. One code path: no `repository.private`, `visibility` or `github.event.repository` expression decides anything in
   `gate-run`.
6. What a PR controls: only the contents of its own ref. Remote URL, host, refspec and PR number come from the base
   checkout and the event; no tags, no submodules; no hook runs on fetch; `timeout-minutes: 5`
   bounds a huge pack (fail closed). R3 unchanged.
7. Forks: `refs/pull/<n>/head` is in the base repo, so the base token reads it; fork PRs still get no push times and
   can't pass a protected change. README step 7 keeps "for a private repo, 'Allow forking' off".

## Contract for qa-test

- **`gate.yml`, job `gate-run`:**
  - Step "Fetch PR head (read only) and pin it to the reported SHA": `env:` exactly `PR`, `HEAD_SHA`,
    `FETCH_TOKEN: ${{ github.token }}`, `GIT_TERMINAL_PROMPT: "0"`. Run block: the `PR` regex check
    (`::error::PR number is not a positive integer`), the fetch command of item 2 followed by
    `|| { echo "::error::could not fetch the PR head (refs/pull/<n>/head); the gate fails closed, re-run the job"; exit 1; }`
    (with `$PR` in place of `<n>`), then the unchanged head-SHA pin.
  - Next step "No credential in the git config (after the fetch)": no `env:`; messages
    `::error::the repository's git config holds a credential helper or an extraheader after the fetch, or can't be read; the gate fails closed`
    and `::error::the origin remote URL holds a user name or token; the gate fails closed`.
  - `github.token` appears 3 times in the file: `FETCH_TOKEN` (fetch step), `GH_TOKEN` (read step), `RUNS_READ_TOKEN`
    (gate-report). No `secrets.*` in `gate-run`.
- **`::error::` texts (AC-E4):** the two "GATE_APP_ID is missing" texts end `(... in the merge-gate environment, README,
  Phase 0 checklist step 5)` instead of `step P3`. No other text changes.
- **`bootstrap-check.sh` (AC-E7):** the `[settings]` section starts with one new line, from `gh api repos/{owner}/{repo}`
  (`owner.type` of the repository's own top-level owner, parsed as JSON as the org-secrets check already does):
  - `User`: `  PASS  merge-gate label approval: personal-account repo`
  - `Organization`: `  FAIL  merge-gate label approval needs a personal-account repo (owner is an organization)`, fix
    `make the repository under your personal account (README, Phase 0 checklist step 1)`
  - anything else or unreadable: `  FAIL  merge-gate label approval: personal-account repo (could not read: <code>)`,
    fix `gh needs read access to this repository (README, Phase 0 checklist step 1)`.
  Offline mode and "gh not signed in" skip it with the rest of `[settings]` (unchanged). The org-secrets check keeps
  its own logic.
- **README:** step 1 says that an organization-owned repo can't approve a protected change and that
  `bootstrap-check.sh` FAILs for it; "Your copy > Visibility" says the gate works in public and private repos.
- **devops-cicd's updates of existing tests** (only where the fetch step or the new line changes them):
  `gate-check.test.ts` AC24 (token count 3; the fetch step's `FETCH_TOKEN`; the read step found by `GH_TOKEN`), AC23
  fetch regex; `gate-app.test.ts` TM29 (the fetch step's token line); `gate-spoof.test.ts` (read step found by
  `GH_TOKEN`; token steps = fetch and read); `pilot-history-gate.test.ts` TM2 (today's lines mapped back to 2ba244c
  for exactly the 4ic changes); `bootstrap-check.test.ts` `SETTINGS_PASS` gains the owner line, and the org-owned
  case with readable org secrets expects the new FAIL line (one owner lookup).
- **qa-test adds:**
  - Static (AC-E2, E3, E5): token only in the fetch step's `env:` within `gate-run` besides the read step; the helper
    form (`-c credential.helper=` first, `credential.$GITHUB_SERVER_URL.helper`, `$FETCH_TOKEN` only inside the helper
    string); `--no-tags --no-recurse-submodules`; `GIT_TERMINAL_PROMPT: "0"`; no `GIT_TRACE`, `GIT_CURL_VERBOSE`,
    `set -x`, `extraheader`, `base64` or `persist-credentials: true`; no visibility/private expression; the `PR` regex
    before the fetch; the post-fetch step exists, comes right after, has no token.
  - Fixture (AC-E5, AC-E3): a local HTTP git remote that needs Basic auth (`git http-backend` behind a small node
    server, or a stub) holding `refs/pull/1/head`. The fetch step's run block, taken from `gate.yml`, run with
    `GITHUB_SERVER_URL` = the server, `FETCH_TOKEN` = a random value: the fetch succeeds; a wrong or empty token fails
    with the `::error::` line; `.git/config` and the output hold no token, no base64 of it; the post-fetch step's block
    passes after it and fails on a planted `credential.helper`, an `http.<url>.extraheader` and an `@` in the remote
    URL. A remote with no auth (public) takes the same command (AC-E3).
  - `bootstrap-check.sh`: User / Organization / unreadable owner, each in full mode; offline unchanged.

## Scope

**Allowed paths** (`tasks/**` is always allowed):

```
.github/workflows/gate.yml
scripts/bootstrap-check.sh
templates/template-repo/README.md
tests/integration/gate-check.test.ts
tests/integration/gate-app.test.ts
tests/integration/gate-yml.ts
tests/integration/gate-spoof.test.ts
tests/integration/pilot-history-gate.test.ts
tests/integration/bootstrap-check.test.ts
tests/integration/bootstrap-fixture.ts
tests/integration/gate-fetch.test.ts   # qa-test (new): the AC-E5 fixture
scripts/template/manifest.txt          # one F line for the new test file
specs/4ic/**
```

`gate.yml` and `scripts/**` are protected paths: the PR needs the person's `framework-change-approved` label.
`scripts/gate-check.sh` and `scripts/gate-report.sh` are not touched.

## Needs the person

- AC-E6 / AC-G3 (b): a private throwaway repository made from the template (a free plan is enough for this part), the
  workflows enabled, and one PR opened there; then the `gate-run` log is read for the fetch line, no token, and
  gate-check's verdict. It can only happen once the template exists (4id) or with a copy of this branch's `gate.yml`
  and scripts pushed to such a repo by the person.

## Handoff (each role appends; never delete earlier entries)

### devops-cicd, 2026-12-04 (build, and contract for qa-test above)

- **Built:** `gate.yml` fetch step and post-fetch check (design items 1-7 above, no design change); the two
  `::error::` texts name README step 5; `bootstrap-check.sh` [settings] owner line (AC-E7), its owner lookup reused by
  the org-secrets check (one call); README step 1 (org-owned repos) and "Your copy > Visibility" (public and private).
  `gate-check.sh` and `gate-report.sh` untouched.
- **Manual end-to-end check (scratch, not committed):** a local `git http-backend` behind a node server that needs
  Basic auth (`x-access-token:<random>`), holding `refs/pull/7/head`. The fetch step's run block taken from
  `gate.yml`: a plain clone without credentials fails (auth required); with the right `FETCH_TOKEN` the fetch
  succeeds, `refs/pr/head` is the PR sha, the token is in neither the output nor `.git/config`; a wrong token prints
  the `::error::` line, exit 1; `PR=7;id` is refused before the fetch. The post-fetch block passes on that clone and
  fails on a planted `credential.helper`, an `http.<url>.extraheader` and a `user:pass@` remote URL.
- **Tests run here** through `db-lock.sh run`, one file at a time: gate-check 85/85, gate-app 281/281, gate-spoof
  299/299, pilot-history-gate 29/29, bootstrap-check 160/160; unchanged and passing: pilot-history-bootstrap 15/15,
  drift-workflow 127/127, verify-fixes 123/123, export-template 227/227, bootstrap-new-project 436/436,
  task-scripts 35/35.
- **For qa-test:** the "qa-test adds" list in the contract; the new test file needs an F line in
  `scripts/template/manifest.txt` (it is a framework test).
- **Needs the person:** the `framework-change-approved` label on the PR (`gate.yml`, `scripts/**`); AC-E6 / AC-G3 (b)
  as in "Needs the person" above.

### qa-test, 2026-12-04 (tests for the contract above)

- **Added:** `tests/integration/gate-fetch.test.ts` (new; F line in `scripts/template/manifest.txt`): 11 static checks on
  `gate-run` (AC-E2, E3, E5) and 27 fixture tests. Fixture: `git http-backend` behind a node server on 127.0.0.1, under
  `/private/` Basic auth `x-access-token:<random>` required, under `/public/` none, holding `refs/pull/1/head`; the
  fetch and post-fetch run blocks are taken from `gate.yml` and run with `bash --noprofile --norc -eo pipefail`; an
  isolated global config holds recording credential helpers (generic and server-scoped) that must never run, and a
  `git` wrapper records every argv. Covered: right token fetches and pins (token not in output, argv, any file under
  `.git` or HOME, no base64 form; `.git/config` byte-identical); wrong and empty token give the `::error::` fetch line;
  the public remote takes the same block and never gets an Authorization header (AC-E3); 9 bad `PR` values are refused
  before any request; HEAD_SHA pin; the post-fetch check passes after the fetch, fails on planted `credential.helper`,
  `credential.<url>.*`, `http.<url>.extraheader`, `http.extraheader`, mixed-case `extraHeader`, a user/token in the
  origin URL and an unreadable config, never prints the value, and passes other `http.*` settings.
- `tests/integration/bootstrap-check.test.ts`: 27 new tests (AC-E7): User PASS (one owner lookup), Organization FAIL
  with the step 1 fix, org-owned fork/template of a personal repo FAIL, personal repo with nested org objects PASS,
  unreadable 403/404/500/no code, 14 readable-but-not-User/Organization answers FAIL (could not read), offline and
  "gh not signed in" unchanged.
- **Runs (db-lock, one file each):** gate-fetch 38/38, bootstrap-check 187/187.
- **Negative controls (scratch copy, restored):** 12 mutations of `gate.yml` (token expanded by the outer shell, no
  `credential.helper=` reset, no `--no-tags`, token in Gate's env, post-check printing entries, unreadable config
  passing, no PR regex, helper persisted to `.git/config`, a `repository.private` `if:`, URL check off, fetch failure
  not fatal, helper not URL-scoped) and 4 of `bootstrap-check.sh` (organization PASS, unreadable PASS, nested parent
  owner read, case-insensitive match): each made at least one new test fail.
- **Bugs found:** none.
