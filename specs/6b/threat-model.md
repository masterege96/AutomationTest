# Task 6b threat model: one GitHub App for all customer repos

Author: security (Design), 2026-12-07. Base: `feat/6b-gate-app` at `f0acc37` (brief only). Nothing run against GitHub.
Inputs read: `roles/security.md`, `rules/security-baseline.md`, `tasks/6b/TASK_BRIEF.md` (decisions, AC1-AC7),
`tasks/6/PLAN.md` (security design notes, rules that carry over), `specs/6/security-gate.md` (findings 2 and 5, note 1),
`specs/6a/threat-model.md` (style; W2 gate binding, W2.4 base branch left to 6b, W2.8), `scripts/setup-repo.sh`
(manifest flow and its PR 49 hardening), `scripts/lib/workspace.sh` (`WS_APP_RE`, `ws_pr_fields`, safe git),
`scripts/gate-check.sh` (workspace mode header, owner-only label rule of task 4c).

**What this task protects.** After 6b one App, owned by the person, is the only source of the `merge-gate` check on
every customer repo, and the only source of the tokens agents push with. Its private key is the root of the whole
model: whoever holds it can mint a token that posts `merge-gate` success on any customer repo it is installed on.
Everything GitHub sends back (manifest conversion, installation and token answers, repo and PR JSON) and every repo
name typed or recorded is **untrusted input**. Ratings: **High** = an agent or a stranger can merge ungated code, or
the key or a gate token leaves the person's side; **Medium** = needs a second mistake; **Low** = fails closed only.

## 1. Assets

| Asset | Who may access / change it |
|-------|----------------------------|
| B1. The App private key (PEM), one file on the person's Windows PC (Git Bash) | The person and the gate step of the 6c runner. Never an agent, never a repo, never printed, logged, put in argv, env or a temp file. |
| B2. The App's other secrets in the manifest answer (`client_secret`, `webhook_secret`) | Nobody: discarded in memory, never stored. |
| B3. `gate` installation token (Checks write, one repo, 1 h) | Only inside `gate-app.sh report`, in memory. Never printed, never in any agent's environment. |
| B4. `push` installation token (Contents + Pull requests write, one repo, 1 h) | Minted by the person's side and handed to the agents of that one customer. Never logged, never written into a git config or remote URL. |
| B5. The App id and slug (not secret, but trusted) | Recorded on the person's side outside every repo; read back from GitHub and compared before use. |
| B6. Branch protection of each customer repo's default branch (the `merge-gate` pin to the App id) | The person's own `gh` login only (Administration is never an App permission). |
| B7. The person's recorded approval for risky merges (`destructive-approved`, `risky-approved` labels) | Added only by the person; agents' tokens can technically add a label (P-L1), so it counts only from the person's own events. |
| B8. Workspace repos and the framework repo | Never reachable with an App token: the App is never installed on them. |

No route, UI, DB, upload, AI call or end-user data. Baseline rows 1, 2, 4-12: **N/A**. Row 3 (secret split) and row 13
(secrets in Git): **yes** (B1-B4). Row 14 (agents never write production): **yes** (token scope, check pin). Gate
integrity (S14 family, 6a W2): **yes** (R rows). Rows are numbered K, M, T, P, R, L, U, V; every abuse test goes in
`tests/integration/` (owner qa-test) and runs with `gh` replaced by a fake on `PATH`, and the scripts' HTTPS calls
sent to a fake GitHub API on `127.0.0.1` (see U4 for the only allowed override), in `mktemp -d` homes and repos. No
test uses a real key: tests generate a throwaway RSA key in the temp dir.

## 2. K. The App private key on the person's PC (AC1, AC3, AC4; High)

NTFS has no POSIX mode: in Git Bash `chmod 600` does almost nothing and `stat` reports a made-up mode. The honest
guarantee is narrower than "readable only by the person": **any process running as the person's Windows user can read
the file.** The real control is that no agent process ever runs as that user on that PC (6c); the rows below are what
6b can enforce on top.

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| K1 | Key file lands inside a repo and gets committed or pushed | The key path comes from one env var (e.g. `GATE_APP_KEY_FILE`), absolute, no default inside any repo. `create` and every reader resolve it (`realpath` of the parent, `cd -P`) and FAIL if the parent dir or any ancestor is inside a git work tree (`git -C <dir> rev-parse --is-inside-work-tree` succeeds, or a `.git` file/dir exists in any ancestor), or is inside the framework, a workspace or an app clone. Also FAIL if the path is under a cloud-sync folder that the script can name (`OneDrive`, `Dropbox`, `Google Drive`, `iCloudDrive` segments). | Key path inside a temp git repo, inside a subdir of one, under a dir named `OneDrive`, relative path, empty var -> exit non-zero, no file written. |
| K2 | `create` overwrites an existing key (losing the working App) or follows a planted symlink | Written once with an exclusive create (`open(..., "wx")` / `O_CREAT|O_EXCL`, which also refuses an existing symlink) under `umask 077`; any existing file, dir or symlink at the path -> FAIL before the browser opens. Parent dir must not be a symlink. | Existing file, existing symlink to `/tmp/x`, symlinked parent -> FAIL, target unchanged, no browser/local server started. |
| K3 | Others on the PC (or an inherited ACL) can read the key | POSIX (Linux/macOS, tests): mode exactly `600`, owner = current uid, else readers FAIL. Windows (`$OSTYPE` msys/cygwin): after writing, `icacls <winpath> /inheritance:r /grant:r "<USERNAME>:F"`; readers run `icacls` and FAIL if any ACE grants read to `Everyone`, `Users`, `Authenticated Users` or a SID/user other than the current user, `SYSTEM` and `Administrators`; `icacls` missing or unparseable -> FAIL (fail closed; the person fixes it by hand, the message says how). | POSIX: mode `644`, `640`, other owner -> FAIL. Fake `icacls` on PATH printing an `Everyone:(R)` ACE, and one exiting 1 -> FAIL; printing only the user, SYSTEM, Administrators -> PASS. |
| K4 | Key printed, logged or left in a temp file | The PEM goes from the conversion JSON straight into the key file by the same node process (never a shell variable, never a here-string or `<<<`, which bash may spool to a temp file: PR 49 rule). Readers load it inside node from the path; it never passes through bash. `set -x` is refused (`case $- in *x*) exit 2`), errors never include a response body of `/app-manifests/*/conversions` or `/access_tokens`. | Run `create` and `token push` under `bash -x` -> exit 2 before any secret is read. Fake conversion with a marker PEM: grep all stdout, stderr, the temp dir and `$TMPDIR` afterwards -> marker absent except in the key file. |
| K5 | Key reaches an agent through argv or the environment | The key's content is never an argument or env value of any process; the JWT and installation tokens are never in argv either (no `curl -H "Authorization: ..."`, no `gh api -H` with a token; HTTP done in node with the value in memory, or `curl -K -` reading headers from stdin). `GATE_APP_KEY_FILE` is consumed and `unset` before any child that isn't the script's own node helper. | Fake `node`/`curl` wrappers on PATH that log their argv and env: no PEM line, no `eyJ` JWT, no `ghs_` token appears; `GATE_APP_KEY_FILE` absent from every child's env except the node helper. |
| K6 | Key file replaced by a different key (attacker's App) | Before minting anything, the JWT is checked with `GET /app`: answer `id` = recorded App id (B5), `owner.login` = the recorded person's login, `owner.type` = `User`; else FAIL. | Fake `/app` answering another id, another owner, an `Organization` owner -> FAIL, no token minted. |

## 3. M. Making the App from a manifest (`gate-app.sh create`, AC1; High)

Reuse `setup-repo.sh` step 6 (PR 49 hardening) with the differences noted.

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| M1 | Forged callback (CSRF): another page or local process sends a `code` for an App the attacker made | `state` = 16 random bytes (crypto), sent in the form URL and required back exactly; `code` must match `^[0-9a-f]{20,}$` (as today); the server listens on `127.0.0.1` only, on a random free port, answers only when `Host` is exactly `127.0.0.1:<port>` (DNS rebinding), accepts **one** valid answer then closes, times out (15 min). | Callback with wrong/missing `state`, `Host: evil.test`, `Host: localhost:<port>`, a second valid callback after the first, a non-hex code -> refused (400), no conversion call made. |
| M2 | Code exchanged twice, or the half-made App reused | Conversion called once; GitHub's code is single-use and valid 1 h. Any conversion error -> stop and tell the person to delete the half-made App; no retry loop. | Fake conversion returning 404/422 -> exit 1, no key file, message names deletion; the fake counts exactly one POST. |
| M3 | App made under another account (browser signed in as someone else) | `owner.login` of the conversion = `gh api user` login (PR 49), `owner.type` = `User`; else the PEM is dropped (never written) and the person is told to delete that App. | Conversion owner `someone-else`, and owner type `Organization` -> FAIL, key file absent. |
| M4 | App made with wider permissions or events than intended (manifest tampered, or the person edits the form) | Manifest exactly: `public: false`, `hook_attributes.active: false`, `default_permissions` = `{contents: write, pull_requests: write, checks: write, metadata: read}`, `default_events: []`, no `callback_urls`, `request_oauth_on_install: false`, `setup_on_update: false`. The conversion answer's `permissions` must equal that set exactly and `events` be empty; anything else -> FAIL, PEM dropped, delete instruction printed. | Conversion with an extra `workflows: write`, `administration: write`, `issues: write`, `statuses: write`, or `events: ["push"]` -> FAIL, no key file. |
| M5 | `client_secret` / `webhook_secret` from the answer kept or printed | Never read into a variable, never written; only `id`, `slug`, `owner`, `permissions`, `events`, `pem` are taken. | Conversion with marker secrets: markers absent from every output, file and the temp dir. |
| M6 | Second `create` makes a second App (two key holders, confusion over which id is pinned) | If the App record (B5) or the key file exists, `create` verifies it (K6) and changes nothing; a record without a key, or a key without a record -> FAIL with instructions, never "make a new one". | Second run with both present: no browser, no POST, exit 0. Record without key; key without record -> exit 1, no POST. |

## 4. T. Installation tokens (`gate-app.sh token`, AC3; High)

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| T1 | Token wider than asked: an installation default token has all four App permissions, including Checks write | Every `POST /app/installations/<id>/access_tokens` sends an explicit `repository_ids: [<one id>]` (ids survive renames; see U2) **and** an explicit `permissions` object. `push` = `{contents: write, pull_requests: write}`; `gate` = `{checks: write}`. Never a request without both. | Fake API logs the request body: both fields present, exact values, for each kind. |
| T2 | GitHub's answer differs from the request (extra repo, extra permission, all repositories) | The answer is checked, not trusted: `repository_selection` = `selected`; `repositories` exactly one entry whose `id` and `full_name` equal the onboarded repo; `permissions` equal the requested set, allowing only an added `metadata: read`; `token` matches `^ghs_[A-Za-z0-9_.-]{20,4092}$` (loosened 2026-12-09 after a live run refused GitHub's real token). Any mismatch -> FAIL and the token is revoked (`DELETE /installation/token`) before exit, never printed; a refused token is described only by its shape (a 2-4 letter prefix, length, character kinds). A token that can't go in a header (a space or newline) is not sent back: the run says it could not be revoked (it expires within the hour). | Answers with a second repo, `checks: write` in a push token, `statuses: write`, `repository_selection: all`, missing `repositories`, a token of another shape -> exit 1, nothing on stdout, a DELETE logged. Longer tokens with `_`, `-`, `.` accepted; a token with a space or newline -> no DELETE, "could not be revoked"; output shows the shape, never the value ("T2: GitHub's longer tokens ..."). |
| T3 | Token lives longer than an hour or "forever" | `expires_at` must parse and lie in `(now, now + 3600 s + 60 s skew]`; else FAIL and revoke. Tokens are never cached on disk; each run mints a new one. | `expires_at` missing, in the past, 2 h ahead -> FAIL, DELETE logged. |
| T4 | Token leaks through output, logs or a terminal | `token push` prints exactly one line, the token, on stdout, nothing else on stdout; every message goes to stderr and never contains it. Refuses when stdout is a terminal (`[ -t 1 ]`), so it is never shown on screen or in scroll-back; the caller captures it. | Run with stdout a pty (`script -qc`) -> exit 2, no token minted. Normal run: stdout is one `ghs_` line, stderr has no `ghs_`. |
| T5 | The gate token reaches the agents | **No CLI prints a gate token** (brief change 1): the gate token is minted inside `report` only, used in memory, revoked with `DELETE /installation/token` after the check run is posted (or on any error). `token` accepts only `push`. | `gate-app.sh token gate <repo>` -> exit 2, no POST to `access_tokens`. After `report`, the fake API saw a DELETE for that token. |
| T6 | A push token used to push workflow changes, so a later merge runs agent-written CI with the customer's secrets | The App has no `workflows` permission (M4), so GitHub refuses any push via an App token that adds or changes `.github/workflows/**`. 6a W2.8 still FAILs the gate on any workflow file that could report `merge-gate`. | M4 test; plus a doc check: the manifest built by `create` (captured from the local page) has no `workflows` key. Live: AC6 adds a push of a workflow file with a push token and records GitHub's refusal. |
| T7 | What a stolen push token can still do (one repo, one hour) | Accepted and listed for the person in `templates/workspace/README.md`: push branches, open/edit/close PRs, comment, add labels to PRs (L1), delete non-protected branches, create tags and releases, send `repository_dispatch` (Contents write), merge into a **non-protected** branch. Controls: the default branch needs PR + `merge-gate` from the App (P4), approval labels count only from the person (L1), onboarding warns about default-branch workflows triggered by `repository_dispatch`, `push: tags`, `release` or `create` (they run with the customer's secrets on a push token's say-so) and protects tags with a ruleset where the plan allows it (brief change 5). | Onboarding against a fake repo whose default-branch workflow has `on: repository_dispatch` and one with `on: push: tags: [v*]`: a WARN line naming each file; no tag ruleset -> WARN, ruleset present -> ok. |
| T8 | Token minting falls back to the person's own `gh` login (much wider) | `token` and `report` never call `gh` or read `GH_TOKEN`/`GITHUB_TOKEN`; they only use the JWT from B1. With `GH_TOKEN` set and the key missing -> FAIL. | Key missing, `GH_TOKEN=marker` set, fake `gh` that logs calls -> exit 1, fake `gh` never called. |

## 5. P. Onboarding a customer repo (`onboard-customer.sh`, AC2; High)

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| P1 | Wrong repo: a workspace, the framework, a fork, another owner's repo, a renamed or redirected repo | Arg must match `WS_APP_RE` (6a). `GET repos/<arg>` with the person's `gh`: `full_name` must equal the arg exactly (a rename redirect -> FAIL "use the new name"); `owner.type` = `User`, `owner.login` = `gh api user` login = the App owner (B5); `fork` = false; `archived` = false; `permissions.admin` = true. Contents API on the default branch: a `WORKSPACE` file, or `ORCHESTRATOR.md` + `roles/` at the root, or the repo's `full_name` equal to the framework checkout's origin -> FAIL. A contents answer other than 200/404 -> FAIL (fail closed, not "absent"). Private on a Free plan -> FAIL (protection unavailable, as `setup-repo.sh`). | Fake repos: with `WORKSPACE`; with `ORCHESTRATOR.md`+`roles/`; the framework's name; `fork: true`; owner `other`; owner type `Organization`; arg `Owner/Repo` answered as `owner/repo-renamed`; contents API 500; arg `../x`, `-x`, `a/b/c` -> exit 1/2, zero write calls logged. |
| P2 | App installed on all repositories, so its tokens can reach workspaces and the framework | Installation read with the JWT (`GET /repos/<r>/installation`): `app_id` = B5, `account.login` = the person, `repository_selection` = `selected`, else FAIL. Then list the installation's repos (a short-lived `{metadata: read}` token, all pages, revoked after) and FAIL if any of them is a workspace or the framework (P1 checks per repo). The repo itself must be in the list. (Brief change 3: "exactly that repo" can't hold when one installation covers all customer repos.) | `repository_selection: all`; another `app_id`; installation on another account; selected list containing a repo with `WORKSPACE`; list with 101 repos on two pages where page 2 holds the workspace; repo not in the list -> FAIL, no settings changed. |
| P3 | Actions on the customer repo approve PRs or write with the workflow token | Read `actions/permissions/workflow`; set `default_workflow_permissions: read`, `can_approve_pull_request_reviews: false` only if different (as `setup-repo.sh` step 4). | Fake answer already right -> no PUT; wrong -> exactly one PUT with those values. |
| P4 | `merge-gate` satisfied by another source (an Actions job, another App, a commit status from a person's token) | Branch protection on the repo's `default_branch` (from the API, never assumed `main`): `required_status_checks.checks` contains `{context: "merge-gate", app_id: <B5 id>}`; `enforce_admins: true`; PR required; `allow_force_pushes: false`; `allow_deletions: false`; no bypass allowances (users, teams, apps) on PR reviews; existing other required checks kept. **Idempotency compares the `app_id`, not only the context name:** an existing `merge-gate` pinned to another id (e.g. the old per-repo App from `setup-repo.sh`), to `-1` (any source) or with no `app_id` is replaced. After writing, read back and FAIL unless every field above holds. Any repository ruleset whose `bypass_actors` include an Integration or `RepositoryRole` -> WARN, and FAIL if it bypasses the default branch's PR rule. | Fake protection with `merge-gate` app_id `15368`, `-1`, `null`, missing; `enforce_admins: false`; bypass allowance listing the App; a read-back that differs from what was written -> FAIL / replaced, the PUT body asserted. Already correct -> no PUT. |
| P5 | Merged on a stale base: the gate passed head X against an older default branch | Recommend `strict: true` (branch must be up to date, so an update makes a new head and a new gate) (brief change 4). If the person keeps `false`, it is recorded in a decision file and the README says so. | Protection PUT body has `strict: true`; a fake with `strict: false` is corrected. |
| P6 | Approval labels missing or misleading | Create `destructive-approved` and `risky-approved` only if absent, description "Only <person> adds this; counts only from the person's own label event". An existing label with another description is left alone (the count rule is L1, not the label). | Labels present -> no POST; absent -> one POST each with that description. |
| P7 | `--dry-run` or a second run changes something | Every step reads first; in `--dry-run` only `GET` is ever sent (the fake fails the test on any other method) and no token is minted (P2's metadata token only outside dry-run; dry-run says "would check the installation"). Second run on a fully set-up repo -> zero writes. | Fake API logging methods: `--dry-run` on an empty repo -> only GETs, exit 0; second normal run -> only GETs. |

## 6. R. Posting `merge-gate` (`gate-app.sh report`, AC4; High). Binds 6a W2

`report` is the only writer of `merge-gate`. Today the brief lets the caller say `pass`; the binding must come from
gate-check itself (brief change 2).

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| R1 | `success` posted without a gate PASS | `report` posts `conclusion: success` only after it ran `gate-check.sh --workspace <ws> --app <app> --pr <n>` itself in the same process tree, gate-check exited 0 **and** its last line is exactly `gate-check: PASS`. A caller-supplied verdict can only lower it: `fail` posts `failure` always; anything else (crash, timeout, exit 2, missing tool) posts `failure`, never `success`. | Fake gate-check exiting 0 but printing `gate-check: FAIL`; exiting 1; exiting 2; killed by timeout; caller says `pass` while gate-check FAILs -> no `success` POST. |
| R2 | Check posted on the wrong commit (a later push, an abbreviated or attacker-chosen SHA) | `head_sha` = the `PR_HEAD` gate-check bound its PASS to (6a W2.1), 40 lowercase hex; `report` re-reads `GET repos/<app>/pulls/<n>` right before the POST and requires the same head, `state: open`, `base.repo.full_name` = `head.repo.full_name` = the workspace's `app:` repo; any change -> `failure` is not posted on the new head either, exit 1 "run the gate again". A `<head-sha>` argument, if kept, must equal both. | Fake PR head changes between gate-check and the POST; head arg abbreviated or different; PR closed; fork head -> no `success` POST. |
| R3 | PR aimed at a branch other than the protected default (W2.4 left this to 6b) | `base.ref` of the PR = `default_branch` of `GET repos/<app>`, and that branch's protection pins `merge-gate` to B5's id (P4 read-back, read again here); else no `success`. | PR with `base.ref: release`; default branch protection missing or pinned to another id -> no `success`. |
| R4 | Stale run overwrites a newer verdict (two runs on one head; a slow PASS after a FAIL) | One `report` at a time per repo+PR (a lock file on the person's side, held across gate-check and POST); after POST, list the head's `merge-gate` check runs of B5's App and FAIL loudly if the newest isn't the one just posted. Each check run carries `external_id` = `<workspace>/<pr>/<head>` and the gate files' bound fields in its summary. | Two `report` runs started together -> the second waits or exits 1; fake list where a newer run exists -> exit 1. |
| R5 | Summary text injects or leaks | `<summary-file>` (if kept) must be a regular file (not a symlink/FIFO/device), at most 60 000 bytes (GitHub caps 65 535), sent as JSON data from node; it is built from gate-check output, which already never prints deny values (6a W3.14). | Symlinked summary, FIFO, 70 KB file, file holding `"},"conclusion":"success` -> exit 2 or JSON-escaped, never a changed conclusion. |
| R6 | `report` run from a modified checkout | Same rule as 6a W2.6: the framework checkout running `gate-app.sh report` is a clean `origin/main` (`scripts/` unchanged, no untracked files); else no `success`. Honest limit: a modified copy can drop the check; the guarantee is the key living only on the person's side (K). | Run from a branch with an extra commit, or a dirty `scripts/gate-app.sh` -> no `success`. |

## 7. L. The person's recorded approval for risky merges (PLAN security notes; Medium-High)

| # | Threat | Required control (owner: devops-cicd, 6c runner / gate-check) | Abuse test (qa-test) |
|---|--------|-----------------------------------------------------------|----------------------|
| L1 | **Pull requests write can add labels to a PR** (the labels endpoints accept Issues *or* Pull requests write), so a push token, or a customer collaborator with triage/write, can add `risky-approved` / `destructive-approved` | The label's presence never counts. Approval counts only from the PR's `labeled` issue events where `actor.login` = the person (B5 owner) **and** `actor.type` = `User`, later than the last push to the head, with the label still on the PR (the 4c `framework-change-approved` rule, reused). An App token's events show `actor.type: Bot` and never count. 6b ships the reader in `scripts/lib/` (one function, tested) even though the runner calling it is 6c. | Events: label added by `<slug>[bot]` (Bot); by a collaborator `customer-dev` (User); by the person before the last push; by the person then `unlabeled` -> not approved. By the person after the last push and still on -> approved. |
| L2 | Agent deletes and re-creates the label (new description, same name) | Irrelevant to the count (L1 reads events, not the label object); onboarding's read-back (P6) only reports. | Re-created label with another description and a Bot event -> not approved. |

## 8. U. API answers and names as untrusted input (all new scripts; High)

| # | Threat | Required control (owner: devops-cicd) | Abuse test (qa-test) |
|---|--------|---------------------------------------|----------------------|
| U1 | JSON evaluated, or a field used in a shell command or URL unchecked | Parsed in node (`JSON.parse`) or `jq`, never `eval`; every field checked against a fixed pattern before use (ids `^[1-9][0-9]{0,15}$`, SHAs `^[0-9a-f]{40}$`, names `WS_APP_RE`, slugs `^[a-z0-9-]{1,34}$`); values printed go through the 6a `esc()`. No string from an answer reaches `bash -c`, `printf` as a format, or a URL path without that check. | Answers with `full_name: "a/b; touch /tmp/pwn"`, `id: "1 OR 1"`, `slug: "../../x"`, `login` with `\n` and bidi chars -> FAIL, no file created, output escaped. |
| U2 | Rename or re-creation: a name now points at a different repo | Onboarding records `repo id` with the name (on the person's side, B5's store); `token` and `report` compare id and `full_name` from GitHub with the record; mismatch -> FAIL. | Fake repo answering the recorded name with another id -> FAIL. |
| U3 | Error, partial answer, pagination or rate limit read as "nothing there" | Any non-2xx except an explicitly expected 404, non-JSON, `null`/missing field, `X-RateLimit-Remaining: 0` or a timeout (fixed, e.g. 60 s per call) -> FAIL. Lists read every page (`per_page=100`, follow `Link: next`), capped (e.g. 10 pages) -> over the cap FAIL. | Fake 500, `{}`, truncated JSON, 403 rate limit, a hang past the timeout, a second page withheld -> FAIL, exit 1. |
| U4 | API base redirected so the JWT or tokens go elsewhere | Base is `https://api.github.com`. A test override env var (like `SETUP_GITHUB_API`) is accepted only as `http://127.0.0.1:<port>` (loopback); any other value -> exit 2. No proxy-from-env change beyond the system's own. | Override `https://evil.test`, `http://10.0.0.1:80`, `http://localhost.evil.test` -> exit 2 before the key is read. |

## 9. V. Revocation and rotation (Medium)

| # | Threat | Required control (owner: devops-cicd; procedure in `templates/workspace/README.md`) | Abuse test (qa-test) |
|---|--------|----------------------------------------------------------------------------------|----------------------|
| V1 | Key exposed or PC lost | README procedure: in the App's settings generate a new key, save it by hand to a new file that passes K1-K3, point `GATE_APP_KEY_FILE` at it, test with `token push` on one repo, then **delete the old key on GitHub** and the old file; security confirms the old key is dead (a JWT from it gets 401). If exposure is suspected and no new key is ready: suspend the App's installation (all merges then block, fail closed). | Fake `/app` answering 401 for the old key -> `token` exits 1 with "key rejected: rotate it", nothing printed on stdout. |
| V2 | Customer leaves or a repo is mis-onboarded | Remove the repo from the installation's selected list (tokens stop at once; existing ones expire within 1 h) and revoke running tokens with `DELETE /installation/token` on the runner side. Branch protection stays (merges then need the person). | After the repo is removed from the fake installation list, `token push` for it -> FAIL (T2/P2), no stdout. |
| V3 | A token outlives its job | Runner (6c) revokes push tokens when the agent run ends; 6b's `report` revokes its gate token (T5); `token` revokes on any failed check (T2, T3). | Covered by T2, T3, T5. |

## 10. Fail closed (all scripts)

- `set -uo pipefail`; every `gh`, node and HTTP call's exit and status checked; an uncaught node error exits non-zero.
- Any missing tool (`node`, `gh` for onboarding, `icacls` on Windows), unreadable record or key, or unexpected answer
  stops the run; nothing prints `ok`/`PASS`/a token after a failure.
- `report` never posts `success` on any doubt; failing to post at all leaves the PR unmergeable (the safe state).
- Exit codes: 0 done, 1 a check or call failed, 2 usage or unsafe environment (xtrace, tty stdout, bad override).
- Abuse tests: fake `node` crashing mid-token -> no stdout, exit non-zero; `gh` missing -> onboarding exit 1 with no
  writes; every failure path checked for the absence of `ghs_`, `eyJ` and PEM markers in all output.

## 11. Out of scope (6c and later)

- The runner: where agents run, how the push token reaches them (credential helper, never a remote URL or
  `.git/config`), the per-customer sandbox, revoking push tokens at the end of a run, calling L1 and `report`.
- **The OS-user boundary on the person's PC**: K rows can't stop a process running as the person's Windows user from
  reading B1. 6c must keep agents off that user (another machine or another OS account).
- Encrypting the key at rest with a passphrase (option for 6c if the runner can prompt).
- Customer repos owned by an organization or another account (refused by P1; the App is private).
- The old per-repo `setup-repo.sh` path (unchanged), deploys, customer AI keys (6f).
- GitHub's own enforcement (we rely on it for the `workflows` refusal, check-source pinning and token expiry; AC6
  checks them live once).

## 12. Handoff to qa-test

Each K, M, T, P, R, L, U, V row names one abuse test; the 6b gate (`specs/6b/security-gate.md`) FAILs for any row
whose test is missing or failing (`roles/security.md` rule 1). Tests run with a fake `gh` on `PATH` and a fake
GitHub API on `127.0.0.1` (U4 is the only override), a throwaway RSA key in `mktemp -d`, and no network. AC6 (live,
by the person) must also record: a push of `.github/workflows/x.yml` with a push token is refused (T6); a commit
status and an Actions check run named `merge-gate` don't satisfy protection (P4); a push token can't post a check run
(T1). Devops-cicd: rows marked "brief change" need the orchestrator's or the person's decision before the build.

## 13. Gate amendments (security, 2026-12-07, gate of `bc8d482`)

- **R2, exact head:** gate-check's PASS is bound to `<head-sha>` by all 40 characters, never a prefix (two commits
  sharing a 12-hex prefix are cheap to make). Abuse test: a gate-check run on a head that shares the first 12
  characters with `<head-sha>` but differs after -> no `success`.
- **K3 on Windows, language-independent:** the person's SID from `whoami /user /fo csv /nh`; grant with
  `icacls <file> /inheritance:r /grant:r *<SID>:F`; check with `icacls <file> /save <tmp>` (SDDL): protected DACL,
  every allow ACE in {that SID, `SY`, `BA`}, success judged by icacls' exit code. Never parse localized text or match
  by user name. `create` writes `app.json` before this check so a failed check can be re-run. Abuse tests: a Swedish
  listing does not matter; SDDL with `WD`, `BU`, `AU` or another user's SID -> FAIL; only the user's SID -> PASS.
- **U4/K5 environment:** both wrappers also drop `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS` and
  `NODE_USE_ENV_PROXY`; the 6c runner starts `report` and `token` with an allow-listed environment without
  `GATE_GITHUB_API`.
