Result: PASS

## Re-gate at f70e8c1

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff cfcfb42 f70e8c1` (1 commit, 11 files). No value of the person's was printed, seen or asked for; probes used
only the invented test value and an `example.org` address. Nothing pushed, labelled or merged. Result: **PASS**; the
FAIL below (note 1 at cfcfb42) is fixed, and note 2 there is closed too.

| Check | Result | Evidence |
|-------|--------|----------|
| Finding 1 fixed: no value printed | PASS | `scripts/export-template.mjs` l. 210: a non-hash line in the local file prints `local checks line N: not a hash line` with no text from the line. Probes: `someone.probe@example.org` and `word secretword` lines -> that message only, exit 1. New test "a raw value written instead of its hash line is never printed" plants an address (also as a malformed `hash` line) and asserts it is in neither output. |
| Symlinked folders not followed (note 2) | PASS | l. 125-127: `scripts` and `scripts/template` must be real directories (`lstat`), else `not a regular file`. Probes: symlinked file, symlinked `scripts/template/`, symlinked `scripts/` -> each `FAIL not a regular file`, nothing written, exit 1. Tested (symlinked `scripts/template`). |
| Ignore rule moved to `scripts/template/.gitignore` | PASS | `git check-ignore -v` -> `scripts/template/.gitignore:2`. The file is covered by manifest `P scripts/template/**`, so it's not exported (no `scripts/template/` in the export); the root `.gitignore` in the export no longer names the local file. Committed with `git add -f` -> `FAIL committed: ...`, exit 1. |
| Local file still only adds checks | PASS | Planted test value + its hash line in the local file -> `FAIL hashed value: roles/README.md`; without the file -> PASS (unchanged logic). |
| `bootstrap-check.sh` owner type (T9) | PASS | `scripts/bootstrap-check.sh` l. 291-300: only `User` PASSes; every other answer still goes to `bad` (fail closed). Only the reason and fix text changed (readable but unexpected: "node must be installed, and the repository must be under your personal account"). Test asserts the new fix line. |
| Other changes | PASS | `bootstrap-new-project.sh` Q5 comment, template README step 7 rewrap (same words), `gate-fetch.test.ts` label, `tasks/4i`, `tasks/4ie` briefs: wording only; no e-mail, URL, token or personal value in the added lines. `gate.yml` unchanged since cfcfb42. |
| Export of the head | PASS | node v24.11.0, gitleaks 8.30.1: `node scripts/export-template.mjs HEAD <scratch>`: source f70e8c1, tree `1b62f0bd86046cb685d6845a5b6994c4dccf55ce`, `export: PASS`, exit 0. |
| Secret scan | PASS | `gitleaks git --no-banner --redact --log-opts=origin/main..HEAD`: 2 commits, no leaks. |
| Tests (one file at a time, `db-lock.sh`) | PASS | `export-template.test.ts` 249/249, `gate-fetch.test.ts` 41/41, `bootstrap-check.test.ts` 187/187. |

Notes 3 and 4 from cfcfb42 still apply (not blocking); note 3's wording is addressed by the new fix text.

## Gate at cfcfb42

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff origin/main cfcfb42` (cb72074..cfcfb42, 1 commit, 13 files) against `tasks/4ie/TASK_BRIEF.md` (AC-X1 to
AC-X8, Handoff "devops-cicd, 2026-12-07") and `specs/4i/threat-model.md` (F1, F3, F4). No value of the person's was
printed, seen or asked for; probes used only an invented test value (`Zebulon Quixotefield`) and `example.org`
addresses. No setting, label or merge touched; no production access; nothing pushed. Result: **FAIL** on one item
(note 1, a one-line fix); everything else PASSes.

| Check | Result | Evidence |
|-------|--------|----------|
| `gate.yml` post-fetch regex fails closed (AC-X1) | PASS | Regex `'^credential\.|extraheader$|^include\.|^includeif\.'`; the credential and extraheader alternatives are unchanged, the `rc != 1` fail-closed test and `>/dev/null 2>&1` (no value printed) are unchanged. Probed with git 2.43 on scratch repos: clean config rc=1 (passes); `include.path`, `includeIf.gitdir:...path`, raw `[IncludeIf "onbranch:Main"] Path`, raw `[INCLUDE] PATH`, `credential.helper`, `credential.<url>.Helper`, `http.<url>.ExtraHeader` all rc=0 (fail); valueless `[include] path` and a broken config rc=128 (fail); `[includeX]` / `[myinclude]` rc=1 (correctly not includes). Key case: git lowercases section and variable names in `--get-regexp` output (subsections keep case), so `^includeif\.` covers every spelling of `includeIf`; `--local` doesn't follow includes, which is why the include keys themselves must fail. |
| `bootstrap-check.sh` owner type (AC-X2, T9) | PASS, note 3 | `scripts/bootstrap-check.sh` l. 285-296: `User` is the only PASS; `Organization` and every other value still go to `bad` (fail closed); only the reason text differs (`unexpected owner type` when `gh_get` succeeded, `$(unreadable)` otherwise). The 14 readable-but-odd cases assert the exact line and never PASS. |
| Local checks file can only add checks (AC-X5) | PASS | `scripts/export-template.mjs` l. 121-126, 199-214: parsed with `hashOnly`; any non-`hash` kind fails (`word`, `binary`, `HASH` probed: exit 1). Its only effect is `checks.hash.add`, and a hash hit only ever adds a `fail` (l. 234-247), so it can't relax the shape, deny, binary or gitleaks scans. Probe: planted test value with no local file -> PASS; same with its `--hash` line in the local file -> `FAIL hashed value: roles/README.md`, exit 1, out dir removed. CRLF and `#` comments accepted. |
| Never followed as a symlink, never exported, committing fails | PASS, note 2 | `lstatSync(..., { throwIfNoEntry: false })`, then `!isFile()` fails: symlink and directory probes -> `FAIL not a regular file`, nothing written. Export reads only git objects for output; with the local file present the tree id is unchanged (`8c1842275df8e40302ac1eec2cb92d81c96df280`) and no `checks.local` path is in the output. Committed with `git add -f` -> `FAIL committed: ...`, exit 1, also when absent from the working tree; `template.yml` runs the export on every PR, so a committed file fails CI. `.gitignore` l. 41 ignores it (`git check-ignore -v`). |
| Strict hash-line validation (AC-X6) | PASS | `/^[0-9a-f]{64}$/` with exactly one token, both files: 63 chars, uppercase hex, a non-ASCII digit, two tokens, `hash 123` in the committed `checks.txt` -> `<file> line N: hash (not 64 lowercase hex characters)`, exit 1. The 3 committed hash lines still parse (export PASS). |
| Error messages never print a value | **FAIL** (note 1) | A non-hash line in the local file is echoed: probe line `someone.probe@example.org` -> `export: FAIL local checks line 1: someone.probe@example.org (only hash lines here)`. |
| No leak in exported or changed files | PASS | Template `README.md` step 7 and `CHANGELOG.md` name no task id, person, repo, owner or e-mail (dates, file names and generic GitHub terms only); the export's deny-list, shape and hash scans pass over them. `checks.txt` comment names categories only. `.gitignore` comment generic. |
| Export of the head | PASS | node v24.11.0, gitleaks 8.30.1: `node scripts/export-template.mjs HEAD <scratch>`: 83 files, source cfcfb42, tree `8c1842275df8e40302ac1eec2cb92d81c96df280`, `export: PASS`, exit 0. |
| Secret scan | PASS | `gitleaks git --no-banner --redact --log-opts=origin/main..HEAD`: 1 commit, no leaks. `gitleaks dir` over the export: no leaks. |
| Tests (one file at a time, `db-lock.sh`) | PASS | `export-template.test.ts` 248/248, `gate-fetch.test.ts` 41/41, `bootstrap-check.test.ts` 187/187. |
| npm audit, Supabase advisors, RLS | not applicable | No dependency, migration or app code in the diff. |

Notes:

1. **FAIL (supply-chain leak checks, threat model F3/F4 and the F1 exception; `scripts/export-template.mjs` l. 209;
   owner devops-cicd, test qa-test).** The file header (l. 9) promises "Messages name a path, line and kind, never a
   value", but `fail(\`${name} line ${i + 1}: ${kind} (only hash lines here)\`)` prints the line's first token. The
   local file exists to hold the person's private values, so the likely mistake (writing the plain address instead
   of piping it through `--hash`) prints that address to the terminal, and into an agent transcript if the export
   runs in a Claude Code session. Fix: for the local file print no token, e.g. `local checks line N: not a hash line
   (only hash lines here)`, and add a test that plants a non-hash line holding an e-mail-shaped test value and asserts
   the value is not in stdout/stderr. (The same echo for the committed `checks.txt` is pre-existing and harmless: that
   file is public.)
2. Not blocking: `lstat` checks only the last path component, so a symlinked `scripts/` or `scripts/template/`
   directory in the working tree would be followed. The content still parses as hash lines only and can only add
   checks, so there is no relaxation; only a variant file name (e.g. different case) committed would escape the
   exact-path "committed" check, and it would still not be exported (`scripts/template/` isn't in the export).
3. Not blocking: when `gh_get` succeeds but `node` is missing or the answer isn't JSON, the reason now reads
   `unexpected owner type` rather than "could not read"; it still FAILs. Wording only.
4. The local file is read from the current working tree whatever commit is exported; intended (it only adds checks).
   AC-X5 says "same format"; the hash-only restriction is stricter and is what security wants.
