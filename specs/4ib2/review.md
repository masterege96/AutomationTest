Result: APPROVE

# Code review: task 4ib2 (slice 4ib-2: bootstrap, README, template auth.json), PR #39

## Round 2 (head 230eb5f; code unchanged at 28438f1, which adds only `specs/4ib2/security-gate.md`)

- Reviewer: code-reviewer, fresh context.
- Range reviewed: `7615f0c..230eb5f`, made of a06d650 (orchestrator: finding 1) and 230eb5f (devops-cicd: findings
  2-4, the nits, and the F16 decision).
- Changed files: `scripts/bootstrap-new-project.sh`, `templates/template-repo/README.md`,
  `tests/integration/bootstrap-new-project.test.ts`, `tasks/4i/TASK_BRIEF.md`, `tasks/4ib2/TASK_BRIEF.md` and
  `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md`. All are in the allowed paths or under `tasks/**`.

### What I ran

- **CI:**
  - On `230eb5f`: `verify` was cancelled, because the security push replaced the run.
  - On the branch head `28438f1`, which has the same code: the first `verify` failed in `supabase start`
    ("failed to bind host port ... address already in use" for the inbucket container). That is a runner problem, not
    the code.
  - I re-ran that one job, and the second run passed: `verify` (job 145317294890), `db-check` and `secrets` all
    succeeded.
  - `merge-gate` fails until this file is committed.
- **Export of the head** (real gitleaks 8.30.1): PASS.
- **Interactive run on a real terminal** (Python `pty`, the same input as round 1): `Widgex`, Backspace, `t`, Enter,
  then the other answers. The script accepted the name: `PROJECT_CONTEXT.md` has `- **Name:** Widget`, the slug is
  `widget`, and exactly the 4 targets changed. Round 1's blocker 2 is fixed.
- **Tests:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/bootstrap-new-project.test.ts` with real
  gitleaks on PATH gave 436/436, including the new pty test through util-linux `script`.

### Round 1 findings

| # | Status | How |
|---|--------|-----|
| 1a (blocker) task-scripts AC13 | fixed | README "History" now says "the frozen archives `tasks/lessons.md` and `tasks/decisions.md` (archive files, ...)", so every line with an archive path also says it is an archive. |
| 1b (blocker) afterAll timeout | fixed | Each test's copy is removed in `afterEach`, and `afterAll` has `TIMEOUT`. The bootstrap file was no longer the cause of a red `verify`. |
| 2 (blocker) terminal editing | fixed | At a terminal, `read_answer` reads a whole line with `IFS= read -r`; the NUL-aware byte loop is kept for piped stdin only. There is a pty test (required in CI, skipped with a reason when `script` is missing), and I checked it in a pty myself. |
| 3 (should-fix) README prod-auth | fixed | "Production auth settings" now covers: PowerShell or cmd, not Git Bash, and why; where `<ref>` is; making the token right before the run (fewest permissions, shortest expiry); pasting it only at the hidden prompt; revoking it after every run. Step 6 points to the header of `drift-role.sql` for the password and URL form. No values. |
| 4 (should-fix) gh CLI | fixed | Step 2 adds `gh` and `gh auth login`, says which checks need them, and checks with `gh auth status`. Step 2 also says not to use Git Bash for `prod-auth.mjs`. |
| 5 (should-fix) F16 sources | accepted in writing | The person decided it: `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md` (fails closed, with a revisit trigger). AC-F16 in `tasks/4ib2/TASK_BRIEF.md` links to it. `auth.json` is unchanged. |
| 6 (nit) signal trap | fixed | INT, TERM and HUP are trapped from the temp files to the last rename. `die` puts back the first `RENAMED` targets. `RENAMED` is raised before each `mv`, and putting back a target that wasn't replaced yet is harmless. Signals are ignored while the backups are removed. Tests send SIGTERM during each of the 4 renames. |
| 7 (nit) missing PROJECT_CONTEXT.md | fixed | It now gets the missing-target refusal. The contract and the test are updated. |
| 8 (nit) Q5 removal | fixed | The removal's result is checked and reported, and a comment explains why the branch is kept. |
| 9 (nit) bash 4.3 | fixed | The version gate now checks 4.3. |

### New findings (round 2)

1. **nit:** the pty test's command line is unquoted.
   - Where: `tests/integration/bootstrap-new-project.test.ts`, the `run` helper with the `pty` option.
   - What is wrong: it joins the command for `script -qec` with spaces and no quoting. That is fine for the temp paths
     the tests use, but it would break on a path with a space.
   - Owner: qa-test.
2. **note:** the `supabase start` port clash in CI.
   - What happened: the first `verify` failed when `supabase start` couldn't bind the inbucket container's host port
     ("address already in use").
   - Why it is a note: nothing in this PR touches the stack or `config.toml` ports.
   - Ask: devops-cicd may want to watch for a repeat.

No blocker and no should-fix is open. AC-B8, C1-C8, D1-D2 and F16 (with the accepted deviation) are met.

---

## Round 1 (head 97ae11f, commit 7615f0c): Result was CHANGES_REQUESTED


- Reviewer: code-reviewer, fresh context (ORCHESTRATOR.md 3a). Round 1.
- Head reviewed: `97ae11f` on `feat/4ib2-bootstrap-readme`. `66acd59` (security gate) adds only
  `specs/4ib2/security-gate.md`.
- Diff: `git diff origin/main...origin/feat/4ib2-bootstrap-readme` (main `2047908` merged in): 8 files, +2378/-4.
- Judged against:
  - `tasks/4ib2/TASK_BRIEF.md` (AC-B8, C1-C8, D1-D2, F16)
  - sections C, D and F16 of `tasks/4i/TASK_BRIEF.md`
  - the devops-cicd 4ib-2 contract, and the qa-test and devops-cicd Handoff entries

### What I ran

- **CI on `97ae11f`:** `db-check` and `secrets` succeeded. **`verify` FAILED** (run 47406875507, job 145299676472;
  details in finding 1). `merge-gate` fails because no gate files were committed when it ran.
- **Export of `97ae11f`** with real gitleaks 8.30.1 (release checksum checked): PASS. The tree includes `README.md`,
  the template `auth.json` and `scripts/bootstrap-new-project.sh`.
- **Bootstrap, non-interactive,** in a git copy of that tree with an https GitHub remote:
  - The description `Sells $(touch pwned) widgets. a/b&c "q".` is written verbatim, and no file is created.
  - The repo default comes from the remote.
  - Versions are filled from the tree: Node 24.11.0, npm 11.6.1, CLI 3.2.0, PG 17, and so on.
  - Exactly the 4 targets change.
  - The last two lines are as AC-C8 asks.
  - A second run prints "already bootstrapped" and exits 1.
- **Bootstrap, interactive on a real pseudo-terminal** (Python `pty`): see finding 2.
- **Template `auth.json`:**
  - `validateAuthFile` from `scripts/prod-auth.mjs` accepts it.
  - Compared with AutomationTest's file: the top-level keys, `cli_version`, the managed keys and their order, and
    every field except `expected`/`source` are equal.
  - `not_managed` differs only by the removed pilot checklist references.
  - `prod-auth.mjs` (and so `ALLOWED_KEYS`) is not changed by this PR.
- **README step numbers vs `bootstrap-check.sh`:** every `$(step N)` fix line cites 5, 6 or 7 (5x step 5, 5x step 6,
  9x step 7). Each one matches the README step's subject:
  - 5 = the `merge-gate` environment, and no `GATE_APP_*`/`SUPABASE_*` repository or organization secrets
  - 6 = the `production` environment
  - 7 = branch protection and Actions settings
  The S19 `risk` line cites "step 4" of a pilot decision that is absent from the template, so it never prints there.
- **Tests,** one file at a time through `bash scripts/db-lock.sh run -- npx vitest run <file>`, with real gitleaks on
  PATH:
  - `bootstrap-new-project.test.ts`: 431/431.
  - `export-template.test.ts`: 227/227, because the manifest is touched.
  - Both pass locally, but CI fails (finding 1).
- **Scope:** every changed path is in the brief's allowed paths or under `tasks/**`. `prod-auth.mjs`, `rules/**` and
  AutomationTest's own `auth.json` are untouched. The pilot's `auth.json` is now P, so it is never exported. No new
  dependency.

### AC status

| AC | Status | Evidence |
|----|--------|----------|
| B8 | met | The README has what the framework is, the stack, Phase 0, Running tests, "Your copy" (visibility, plan Q2, license Q3) and "Where to copy from". |
| C1 | met | Prompts and notice match the contract. The default comes from the remote, with userinfo stripped and a warning without the value. The URL format is enforced. |
| C2 | met | `secret_kind`. The tests cover 25 shapes plus boundaries. |
| C3 | met | Single-pass `fill`. A temp file plus a backup link for each target, with rollback. Targets must pass `in_repo`. |
| C4 | met | Stub PATH tests. No `eval` or `source`. git is called only for `rev-parse`, `remote get-url` and `status`. |
| C5, C6, C7, C8 | met | Tests and my runs. |
| D1 | met as written | Steps 1-10, in the brief's order, with (you) marks, a location and a check for each step. Clarity gaps in findings 3 and 4. |
| D2 | met | There is no deny-list value and no secret, and no step asks to paste a secret into a file or chat. |
| F16 | **partly met** | Targets, keys and `ALLOWED_KEYS` are unchanged, and the paid target (`password_hibp_enabled`) is named in the README with its source and date. 10 of the 16 `expected` sources are neither a public doc URL nor a "new project, read <date>" note (finding 5). |

### Findings

1. **blocker:** CI `verify` is red on the head, for two separate reasons. Both reproduce from the CI annotations.
   - (a) `tests/integration/task-scripts.test.ts:428` (AC13, frozen archives) fails on
     `templates/template-repo/README.md:124`.
     - What is wrong: that line mentions `tasks/decisions.md`, and the words "frozen archive" sit on line 123. The
       test greps line by line, so line 124 looks like an instruction to use the archive.
     - Fix (devops-cicd): reword so every line that names `tasks/lessons.md` or `tasks/decisions.md` also says
       "frozen archive". For example, put "the frozen archives `tasks/lessons.md` and `tasks/decisions.md`" on one
       line.
   - (b) `tests/integration/bootstrap-new-project.test.ts:147`: the `afterAll` hook times out at Vitest's default
     10 s on CI.
     - What is wrong: `rmSync(scratch)` deletes every per-test copy at once (`w<n>` at :181, about 430 copies of the
       tree with `.git`). Locally it fits in the time; on the runner it doesn't.
     - Fix (qa-test): remove each copy after its test (an `afterEach` over the created dirs, as
       `export-template.test.ts` does), and pass `TIMEOUT` to `afterAll` too.
   - The security PASS at `66acd59` doesn't change this. ORCHESTRATOR 3b needs a green `verify` on the final head.

2. **blocker:** answers can't be edited on a real terminal.
   - Where: `scripts/bootstrap-new-project.sh:159-168` (`read_answer`).
   - What is wrong: interactive mode reads stdin with `read -r -n 1 -d ''`. On a TTY, `read -n` turns off canonical
     mode, so the terminal's line editing is gone. Backspace arrives as DEL (0x7f), and arrow keys arrive as ESC
     sequences.
   - Evidence: in a pty, I typed `Widgex`, then Backspace, then `t`, then Enter. The terminal echoed `Widgex^?t` and
     the script printed `refused: project name: a control character (newline, CR, tab, NUL ...)`.
   - Impact: README step 3 runs the script without flags, so every new owner uses this path. One typo in any of the
     8 answers means a confusing refusal and retyping the whole answer. Ctrl-D is read as a character, not as end of
     input.
   - Why the tests missed it: qa-test noted that `-t 0` is not exercised (no pty).
   - Fix (devops-cicd): when stdin is a terminal, read a whole line with `IFS= read -r line` (or `read -e`). Keep the
     byte-wise NUL-aware loop only for non-terminal stdin, where a NUL can actually arrive.
   - Test (qa-test): if one is possible, drive the script through a pty, e.g. `script -qec` (util-linux, present on
     ubuntu runners), and assert that a backspace-corrected answer is accepted. Otherwise record the manual check in
     the Handoff.

3. **should-fix:** README step 6 doesn't tell the owner how to run `prod-auth.mjs`.
   - Where: `templates/template-repo/README.md:52-57` and "Production auth settings" (:90).
   - What is wrong: `prod-auth.mjs --help` sends the reader to "the README's Phase 0 checklist (production auth
     settings)". The pilot's own steps (the 4f brief) are not exported. But the README never says:
     - to run it in **PowerShell or cmd, not Git Bash**. Step 2 tells Windows users to use Git Bash, and prod-auth
       refuses there because it can't hide the input.
     - where to make the Supabase **access token**: Dashboard > Access Tokens, with the fewest permissions and the
       shortest expiry, made right before the run.
     - to **revoke the token after every run**, check runs included.
     - where `<ref>` is: Project Settings > General.
   - What else is missing: for `SUPABASE_DRIFT_DB_URL`, the README doesn't say that the password step and the URL form
     are in the header comments of `supabase/production/drift-role.sql` (a typed-in password, and the Session pooler
     URL with user `drift_reader.<ref>`).
   - Fix (devops-cicd): add these lines to step 6 or the "Production auth settings" section. Keep them free of any
     value.

4. **should-fix:** the GitHub CLI is missing from README step 2 (`templates/template-repo/README.md:27`).
   - What is wrong: the checks in steps 5, 6, 7 and 10 rely on `bash scripts/bootstrap-check.sh`. Its `[github]` and
     `[settings]` lines FAIL with "gh CLI missing or not signed in" without `gh`.
   - Fix (devops-cicd): add `gh` (GitHub CLI) and `gh auth login` to step 2. Note in the brief that this goes beyond
     AC-D1's list for step 2.

5. **should-fix:** F16 sources: the fix or a written acceptance is needed before 4id.
   - Where: `templates/template-repo/supabase/production/auth.json`. The `source` of 10 keys reads "Supabase CLI
     3.2.0 config.toml default; not yet read from a new hosted project: the first check run confirms". The source of
     `mailer_autoconfirm` (:88) also has no URL and no date.
   - What is wrong: AC-F16 asks for "a public doc URL or 'new project, read <date>'".
   - Why it is not a blocker: it fails closed. If a hosted default differs, the first check says REFUSED, and the
     README tells the owner to record it by decision PR. The Handoff states the gap openly.
   - What it costs: a new owner may have to write a decision PR during Phase 0.
   - Fix (orchestrator / person): either read a fresh hosted project's values once and cite them ("new project,
     read <date>"), or accept the deviation in a `tasks/decisions/` file.

6. **nit:** no signal trap.
   - Where: `scripts/bootstrap-new-project.sh:244-279`.
   - What is wrong: there is no `trap` for INT/TERM. A Ctrl-C between the backup links and the last rename leaves
     `.bootstrap.*` and `.bootstrap-orig.*` files, and possibly a half-applied set, with no message.
   - Fix (devops-cicd): trap to the same restore path as a failed rename.

7. **nit:** a missing `PROJECT_CONTEXT.md` gets the wrong message.
   - Where: `scripts/bootstrap-new-project.sh:72-73`.
   - What is wrong: a missing `PROJECT_CONTEXT.md` is reported as "already bootstrapped". The contract says so, but
     AC-C3 treats a missing target as unsafe, and the message misleads someone who deleted the file.
   - Fix (devops-cicd, with the contract): refuse with the "not a regular file" message instead.

8. **nit:** the Q5 removal is unchecked and unused.
   - Where: `scripts/bootstrap-new-project.sh:281-284`.
   - What is wrong: the `rm` result is not checked, so "removed tasks/template/TASK_BRIEF.md" prints even if the
     removal failed. Also, the export has no T line for `tasks/template/TASK_BRIEF.md`, so this branch never runs on
     a real template today.
   - Fix (devops-cicd): check the result, or note why the branch is kept.

9. **nit:** the bash version gate is too low.
   - Where: `scripts/bootstrap-new-project.sh:27` and `:78`.
   - What is wrong: the gate checks bash 4, but `local -n` (namerefs) needs bash 4.3.
   - Fix (devops-cicd): check `4.3` or newer.

10. **note (no change asked here):** the README's GitHub plan statement (Q2) was not re-read, because docs.github.com
    was unreachable. The Handoff already lists it for the person or git-release to confirm before 4id.

### Not findings (checked)

- **Rename and restore:**
  - Every original gets a hard-link backup, or a `cp -p` copy if linking fails, before any rename.
  - When a rename fails, the files already replaced are put back with `ln -f` (original inode and mode), then temps
    and backups are removed.
  - When a put-back fails, the backup is kept and named, and the message is honest.
  - qa-test's `mv` and `mktemp` fault-injection tests cover each call.
- **Paths and quoting:**
  - `in_repo` refuses a symlink in any part of the path, a non-regular file and a real path outside the repo, for
    the targets and for the Q5 removal.
  - `shopt -u patsub_replacement` and quoted replacements keep `&` and `\` literal.
- **Remote URL:** the userinfo of the remote is never printed or written.
- **Test file:** a thorough fixture (an exported tree, a stub PATH recorder, snapshots) with 431 cases, and no skipped
  or weakened tests. Apart from the CI timeout in finding 1, the quality is good.

### Next

devops-cicd fixes 1a, 2, 3 and 4 (plus nits as it chooses). qa-test fixes 1b and adds the pty test for 2, or records
the manual check. The orchestrator settles 5. Then security and code-reviewer run again (round 2 of max 2), after a
green `verify` on the new head.
