Result: PASS

## Re-gate at d0120d2

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff origin/main d0120d2` (3 files: `templates/template-repo/README.md` step 7, `tasks/4id/live-checks.md`,
`tasks/4id/TASK_BRIEF.md`). No value of the person's was printed, seen or asked for. Result: **PASS**.

| Check | Result | Evidence |
|-------|--------|----------|
| Allowing `pull_request_target` for `gate.yml` only is sound | PASS | `.github/workflows/gate.yml`: runs from the base branch; `actions/checkout` of the base with `persist-credentials: false`; the PR head is fetched as a ref only (`refs/pr/head`, pinned to the event's SHA), never checked out, installed or run; workflow token is `contents: read`, `pull-requests: read`, given only to the fetch step (helper via `-c`, then a check that no credential is left in `.git/config`) and the read-only API step; the Gate step gets no token. `scripts/gate-check.sh` reads the PR with `git diff --no-ext-diff --no-textconv`, `git show`, `git cat-file`, `git ls-tree` only (no eval, source, npm/npx/node of PR content). The App-token jobs (`gate-open`, `gate-report`) never fetch the PR and run only base code. The policy restores, for this one file, what every public repo had before 2026-12-02; it does not widen what `gate` can do. A PR cannot change the `gate.yml` that runs for it (base version), and the policy's target is a fixed path, so a new workflow added by a PR is not covered. |
| "Restrict events" scoped to `gate.yml` does not block other workflows | PASS (with note A) | `gate.yml`'s only trigger is `pull_request_target`, so an allowlist of that one event loses nothing. No other workflow in the repo or the template uses `pull_request_target` (`ci.yml`, `template.yml`: `pull_request`/push; `drift.yml`: `schedule`, `workflow_dispatch`, `check_run`). GitHub's docs say policies apply to the workflows they target ([control workflow execution](https://docs.github.com/en/actions/how-tos/administer/control-workflow-execution)); they don't spell out how an untargeted workflow is treated, but in the person's public dry-run repo the policy was in place when `bootstrap-check: PASS 44/44` and the required checks ran. |
| README wording accurate, not overclaiming | PASS (with note B) | Matches the [GitHub changelog 2026-11-02](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/): public repos only, private and internal not affected, blocked from 2026-12-02 unless an Actions event policy allows it, workflow-file targeting supported. "Startup failure" and "no `merge-gate` check" match the live record. "reads the PR's files as data and never runs them" is true of `gate.yml` and `gate-check.sh` as read above. Scoped "For a public repo", so private copies get no needless policy. |
| Records leak nothing | PASS | Added lines grepped for `@`, URLs, token prefixes (`ghp_`, `gho_`, `ghs_`, `github_pat`), key headers, `password`/`token=`/`secret=`: no match. Records hold only commit and tree hashes, PR numbers, the public `agent-team-framework` name, generic throwaway names (`atf-dryrun-private`, `atf-dryrun-public`, App `atf-dryrun-merge-gate`), and tokens only as `***`. "login and noreply identity" names categories, no value. The second e-mail is named only as "the second e-mail's hash", no value. |
| Export of d0120d2 | PASS | `node scripts/export-template.mjs HEAD <dir>`: 83 files, tree `55911c29ce420f3cea9bf23d854cdbb782000157`, `export: PASS` (includes the `checks.txt` hash lines); the exported README holds the new step. |
| Secret scan | PASS | gitleaks 8.30.1 over the export: no leaks; over `origin/main..d0120d2` (1 commit): no leaks. |
| Test | PASS | `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts`: 228/228 passed. |
| npm audit, Supabase advisors, RLS | not applicable | No dependency, migration or app code in the delta. |

Notes (no FAIL; for 4ie):
- A. Worth one line in the 0.1.1 dry run: after the policy is on, confirm `ci` and a manual `drift` run still start in a
  public copy, to record (not assume) that the event allowlist reaches only `gate.yml`.
- B. If the repo belongs to an organization or enterprise whose own Actions policies forbid `pull_request_target`, a
  repo policy may not be enough; the README could say "if the policy can't be created or `gate` still ends in
  Startup failure, ask the org owner". Not a security risk (it fails closed: no `merge-gate` check, so no merge).
- The record's "AutomationTest is not affected so far" is an observation (gate ran on PR 42/43 after 2026-12-02), not
  a reason; if AutomationTest is or becomes public, it needs the same policy.

# Security gate: task 4id, pre-publish hash lines (AC-B5 (c))

## Re-gate at b07a961

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff origin/main b07a961` (1c77ee9..b07a961, 5 commits: the template repo's maintenance brief, its manifest T
line, export and bootstrap tests, `template.yml` expectation lines, 4id docs). No value of the person's was printed,
seen or asked for. No setting, label or merge touched; no production access; nothing pushed. Result: **PASS** for the
delta; the sections below still hold.

| Check | Result | Evidence |
|-------|--------|----------|
| Delta | PASS | 7 files: `templates/template-repo/tasks/template/TASK_BRIEF.md` (new), `scripts/template/manifest.txt` (+1 `T` line), `tests/integration/export-template.test.ts`, `tests/integration/bootstrap-new-project.test.ts`, `.github/workflows/template.yml` (2 expectation strings), `tasks/4id/TASK_BRIEF.md`, `tasks/4id/live-checks.md`. No app code, migration, dependency or `verify.sh`/bootstrap change. All inside the brief's updated allowed paths. |
| Broad allowed paths don't weaken the template repo | PASS | The list covers every exported top-level path, as Q5 (tasks/4i/TASK_BRIEF.md) specifies ("allowed paths = the framework paths"). The scope check there is a drift guard, not the control for `main`: a release PR replaces the whole tree by design, and what lands is controlled by the `main` ruleset (admin-only updates, PR required, `verify`/`db-check`/`secrets` required, App never a bypass actor, read back in `live-checks.md`) plus the person's AC-G4 tree-equality check before merge. The list has no `!` exclusions and adds nothing beyond the export; a future export path outside it makes `verify` fail (fail closed), and the new Q5 export test catches that in AutomationTest first (it emulates `verify.sh`'s `case` matching, where `*` crosses `/`). The brief is read only on branches `<type>/template-*`, so it widens nothing on other branches. |
| Brief stays out of AutomationTest's own checks | PASS | Its source lives under `templates/template-repo/`; `verify.sh` reads only `tasks/<id>/TASK_BRIEF.md` of the checked-out repo, so the pilot never picks it up. |
| Brief does not survive into a customer project (Q5, F10) | PASS, note C | `bootstrap-new-project.sh` (l. 294-300) removes `tasks/template/TASK_BRIEF.md` only via `in_repo`, never through a symlinked `tasks/` or `tasks/template/` (F10, existing tests). The export has no symlinks; the brief is a regular 1495-byte file. The Q5 bootstrap test now uses the real exported brief; `template.yml` asserts the export's skeleton includes it and that bootstrap leaves ` D tasks/template/TASK_BRIEF.md` and nothing else new. |
| No leak, AC-A2 | PASS | The brief names no task id, person, repo, login, e-mail or source repo name; its paths (`scripts/verify.sh`, `scripts/bootstrap-new-project.sh`, `TEMPLATE_VERSION`) all exist in the export. The `live-checks.md` addition names the template repo (already on main in the same file) and a ruleset id, no secret. The 4id brief shows the noreply address only as the `<id>+<login>` pattern. `gitleaks git --log-opts=origin/main..HEAD` (8.30.1): 5 commits, no leaks. |
| Workflow change safe | PASS | `template.yml` is pilot-only (not exported). Only two literal strings in existing `test` comparisons change; trigger (`pull_request`), `permissions: contents: read`, `persist-credentials: false`, pinned actions, no secret and no `${{ }}` interpolation of PR data are unchanged. |
| Export of the head PASSes | PASS | node v24.11.0, gitleaks 8.30.1: `node scripts/export-template.mjs HEAD <scratch>`: 83 files (82 + the brief), source b07a961, tree `855cf8f6dc75e81bc85a6c788659140159a259b2`, `export: PASS`, exit 0. `tasks/` in the export: the 3 READMEs and `tasks/template/TASK_BRIEF.md`. |
| Tests (one file at a time, `db-lock.sh`) | PASS | `tests/integration/export-template.test.ts`: 228 passed. `tests/integration/bootstrap-new-project.test.ts`: 436 passed. |

**Note C (not blocking).** Until a new project runs bootstrap (its first documented step), the brief is present, so a
branch named `<type>/template-*` there would get the broad list. Bootstrap removes it and `template.yml` proves that,
so no change is needed. Separately, the Q5 comment in `scripts/bootstrap-new-project.sh` (l. 292-293, "the export has
no T line for it today") is now stale; outside 4id's allowed paths, so a follow-up for devops-cicd, wording only.

## Re-gate at c558367

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff 4c7085c c558367` (0bf852c, c558367: review fixes). No value of the person's was printed, seen or asked for.
No setting, label or merge touched; no production access. Result: **PASS** for the delta; the sections below still hold.

| Check | Result | Evidence |
|-------|--------|----------|
| Delta | PASS | 3 files, docs and a comment only: `scripts/template/checks.txt` (comment rewrapped, AC-B5 (f) -> (c)), `tasks/4i/TASK_BRIEF.md`, `tasks/4id/TASK_BRIEF.md`. No code, workflow, test or dependency change. |
| Comment reveals no value; hash lines unchanged | PASS | The comment's words are the same categories as at b8922bb, only rewrapped. The 3 `hash` lines are unchanged diff context and still match `^hash [0-9a-f]{64}$`. |
| Export of the head PASSes | PASS | gitleaks 8.30.1, node v24.11.0: `node scripts/export-template.mjs HEAD <scratch>`: 82 files, source c558367, tree `b9beb78abdef15695a40269cd33d1e73d2b8ab66`, `export: PASS`, exit 0. No `scripts/template/` in the exported tree. `gitleaks git --log-opts=4c7085c..HEAD`: 2 commits, no leaks. |
| Publish order: gate/drift disabled right after the first merge (F13) | PASS | F13 already calls the disabling housekeeping, not a control; the controls (main and tag rulesets, admin-only updates, App never a bypass actor, AC-G5 read-back before any agent push, AC-G4 before merge) are unchanged and still come first. The order can't be kept as before: the repo is empty, so there is nothing to disable. Window between merge and disabling: `gate` runs from main's code (the reviewed export, base checkout, PR head fetched read-only), `contents: read` / `pull-requests: read`; its `gate-open`/`gate-report` jobs need `GATE_APP_*` from `merge-gate`, which the template repo doesn't have, so they fail closed. `drift` runs only on main, nightly at 03:17 UTC; without `SUPABASE_DRIFT_DB_URL` it stops at "not configured" and opens no issue. Worst case in the window: GitHub auto-creates empty, unprotected `merge-gate` / `production` environments, which the new step (re-check Settings > Environments, delete any, recorded in `live-checks.md`) removes. No secret, write token or production access is reachable. |
| Placeholder `main` commit as an allowed exception (F14) | PASS, note B | The exception is narrow and named: one commit, one `README.md` = `placeholder`, the person's identity, made before the rulesets. The first release commit has it as parent (`git commit-tree <export tree> -p origin/main`) and replaces its whole tree, so AC-G4's tree-equality check still proves provenance of what lands on `main`, and every later non-export commit is still an incident. AC-G1's scans now cover the placeholder too. Repos made with "Use this template" start with a fresh history, so customers don't get it. |

**Note B (git-release, 4id, not blocking).** The verbatim AC-G5 says "no branch other than an empty default (or
none)", while `main` now holds the placeholder. When reading the repo back before the publish PR, git-release
checks that `main` has exactly one commit whose tree is one `README.md` with the text `placeholder`, and records that
in `tasks/4id/live-checks.md`; anything else on `main` stops 4id and goes to security (G3), as AC-G5 says. The
placeholder and release commits carry the person's GitHub identity (D3); prefer the GitHub noreply address, as the
4ie follow-up 6 says for new commits.

## Re-gate at b8922bb

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff 8ec5290 b8922bb`. No value of the person's was printed, seen or asked for; addresses below were compared
only by hash. Result: **PASS** for the delta. The findings table further down is from f18fb73 and still holds, except
that it now covers 3 hash lines, not 4.

| Check | Result | Evidence |
|-------|--------|----------|
| Delta is only the line removal, the comment and the brief | PASS | 2 files. `scripts/template/checks.txt`: the comment reworded and the last `hash` line removed; the other 3 `hash` lines are unchanged context. `tasks/4i/TASK_BRIEF.md`: +6 lines (4ie follow-ups 6-7). Nothing else. |
| New comment reveals no value | PASS | It names categories only (ref, full name, GitHub e-mail "already public as the commit author address") and says a second e-mail is checked outside this repo from 4ie on. No value, fragment, domain or initial. The commit-author claim is true: that e-mail's hash matches a commit author address in the history. |
| 3 remaining lines well formed | PASS | All match `^hash [0-9a-f]{64}$`, no duplicates; parsed by the checks stage of `scripts/export-template.mjs`. The removed hash occurs nowhere in the head tree (`git grep`: 0 hits). |
| Export of the head PASSes | PASS | gitleaks 8.30.1 on PATH, node v24.11.0: `node scripts/export-template.mjs HEAD <scratch>`: 82 files, source b8922bb, tree `a5640d315b9069667ed25f36c21381396fef6404`, `export: PASS`, exit 0. No `scripts/template/` and no `hash` line in the exported tree. `gitleaks git --log-opts=origin/main..HEAD`: no leaks. |
| Follow-up text accurate | PASS, with note A | Item 6 matches note 1 and item 7 matches note 2 below. f18fb73 does carry 4 hash lines, so the removed one stays readable there. Note A adds what item 6 leaves out. |

**Note A (for the person, not blocking): the second e-mail is already public in plaintext.** Hashing every commit
author and committer address in the repo's refs, the removed hash matches the author and committer address of 12
commits on the public branch `ci/4e-drift-readonly` (PR #23, squash-merged, so not on `main`). The branch still exists
on GitHub, and GitHub keeps those commits under `refs/pull/23/head` even if the branch is deleted. Removing the hash
line does not take the address out of the public repo: anyone can read it from those commits' metadata (for example
a commit `.patch`). Item 6's plan (4ie keeps such lines out of the public repo) is still right for future values, but
for this address the person decides whether to: (a) accept that it is public; or (b) delete the branch and ask GitHub
Support to purge the PR #23 refs and cached views. In both cases, future commits should use the GitHub noreply
address. Owner: the person (decision); devops-cicd records it in 4ie.

Author: security (Gate), 2026-12-07, fresh context. Reviewed: `git diff origin/main...f18fb73` (PR #42, branch
`chore/4id-template-publish`, main at 6e36623) against `tasks/4id/TASK_BRIEF.md`, `tasks/4i/TASK_BRIEF.md` (F3, F4,
AC-B5), `specs/4i/threat-model.md` T4 controls (a)-(d) and `roles/security.md`. Work done in a detached scratch
worktree, removed afterwards. No value of the person's was seen or asked for. No setting, label, secret or merge
touched; no production access.

## Scope of the change

- `scripts/template/checks.txt`: +1 blank line, a 3-line comment, 4 `hash` lines (the person's production Supabase
  ref, full name, GitHub account e-mail, Claude account e-mail, made on the person's machine with `--hash`).
- `tasks/4i`, `tasks/4ib3`, `tasks/4ic`, `tasks/4id` TASK_BRIEF.md: bookkeeping only.
- No app code, migration, workflow, test, env var, route or dependency change. Baseline rows 1-14: none applies
  beyond the supply-chain leak checks of task 4i (F3/F4), reviewed below. `npm audit`, Supabase advisors and the RLS
  check: not applicable (no dependency, schema or policy change).

## Findings

| Check | Result | Evidence |
|-------|--------|----------|
| Comment reveals no value | PASS | It names only the categories (project ref, full name, two account e-mails) and notes no production web host exists yet. No value, fragment, domain or initial. |
| Hash lines well formed | PASS | 4 lines match `^hash [0-9a-f]{64}$`, no duplicates; parsed by the checks stage of `scripts/export-template.mjs` (kind `hash`, `rest[0].toLowerCase()`). |
| Export of the head PASSes | PASS | `node scripts/export-template.mjs HEAD <scratch>` with gitleaks 8.30.1 on PATH: 82 files, source f18fb73, tree `72023349fbf22bf5b309a423ff496d289e2fd78c`, `export: PASS`. `checks.txt` is not in the exported tree (no `scripts/template/`, no `hash` line anywhere in it). |
| Hash check really fires | PASS | Scratch commits on the head, own test value only (`Zebulon Quixotefield`, not the person's): (1) control, text `the ZEBULON quixotefield team` appended to `roles/README.md`, no hash line: export PASS; (2) same plus the `--hash` line of the value: `FAIL hashed value: roles/README.md`, exit 1, out dir removed. Also fired for a hashed host matched through a subdomain URL (`api.<host>`) and a hashed e-mail written in mixed case (both also hit the e-mail shape scan; the `hashed value` line is the hash check). |
| No secret or personal value in the changed files | PASS | Added lines of the diff: no e-mail address, no 20-lowercase-letter token, no `*.supabase.co(m)` / `*.vercel.app` host, no JWT / `sb_secret` / `sb_publishable` / `ghp_` / `github_pat_` / `sk-` / `postgres://` string. `gitleaks git --log-opts=origin/main..HEAD`: 3 commits, no leaks. `gitleaks dir` over the exported tree: no leaks. The exporter's own hash matching run over the changed files, the PR's commit messages, the diff and all 304 tracked files at the head: 0 hits on the 4 hashes. |
| `export-template.test.ts` alone | PASS | `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts`: 1 file, 227/227 passed. |

## Notes (not blocking)

1. **Residual R-4id-1 (Low), for the person: the hashes are public.** AutomationTest is public, so the 4 unsalted
   SHA-256 lines are readable by anyone. The Supabase ref (20 random lowercase letters, about 2^94) can't be guessed
   from its hash. A name and an e-mail address can: anyone who already suspects a value can confirm it by hashing
   their guess. They can't recover a value they don't already suspect. The 4i threat model (T4 (b)) chose plain
   SHA-256 and doesn't record this residual. It is recorded here for the person to accept or not. Possible fixes if
   not accepted, for devops-cicd in 4ie: keep the e-mail and name lines out of the public repo (for example, a check
   read from a CI secret or from the person's machine at publish time), or use a keyed hash.
2. **Follow-up (devops-cicd, 4ie): malformed `hash` lines are accepted silently.** The parser takes any token after
   `hash`, so a typo (63 characters, uppercase pasted with a stray character) would never match and would not fail.
   The lines in this PR are well formed. A check `^[0-9a-f]{64}$` that fails the export on any other value would close
   this.
3. The order of the comment ties each hash line to its category. Together with note 1, that tells a guesser which
   line to test against. This doesn't change the residual (each guess is one hash either way).
