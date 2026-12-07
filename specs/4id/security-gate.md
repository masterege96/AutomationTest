Result: PASS

# Security gate: task 4id, pre-publish hash lines (AC-B5 (f))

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
