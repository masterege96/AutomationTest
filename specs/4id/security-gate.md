Result: PASS

# Security gate: task 4id, pre-publish hash lines (AC-B5 (f))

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
