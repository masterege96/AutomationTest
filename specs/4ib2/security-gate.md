Result: PASS

# Security gate: task 4ib, slice 4ib-2 (bootstrap, README, template auth.json), PR #39

**Who and when.** Gate by security on 2026-12-04, with fresh context.

**What was judged.** Branch `feat/4ib2-bootstrap-readme` at head `97ae11f`, checked out in a separate worktree.
`main` was at `2047908` (4ib-1 merged), so `origin/main...HEAD` shows only 4ib-2.

**Read:**
- `tasks/4ib2/TASK_BRIEF.md`
- `tasks/4i/TASK_BRIEF.md`: sections C and D, F16, the devops-cicd 4ib-2 contract, and the qa-test and devops-cicd
  4ib-2 Handoff entries
- `specs/4i/threat-model.md`: T10, T11, T12-T14, T16, and F10-F12, F16

**Reviewed:**
- `scripts/bootstrap-new-project.sh` (all of it)
- `templates/template-repo/README.md`
- `templates/template-repo/supabase/production/auth.json`, against AutomationTest's own `auth.json` and the logic
  of `scripts/prod-auth.mjs`
- the `scripts/template/manifest.txt` diff
- `tests/integration/bootstrap-new-project.test.ts`

No production access, no secret read, no setting changed.

## Applicable rows and controls

| Row / finding | Control (file:line) | Abuse test | Result |
|---------------|---------------------|------------|--------|
| 13 / F10 / AC-C2 Secret-shaped answers refused, value never echoed | `bootstrap-new-project.sh:85-97`: every AC-C2 pattern is matched, plus `ghr_`, `sb_publishable_` and `sk_test_`. `input_kind` runs the secret checks first, and refusals print only the kind (`:174`, `:187`). | AC-C2 block: 25 shapes in the name, the description, the Supabase name, env answers and the repo; boundaries 19/21 letters and 31/32 characters; "value never in stdout/stderr, nothing changed" | pass |
| F10 / AC-C3, AC-C7 Injection: shell, sed, JSON, TOML, Markdown | **Free text:** written only into `PROJECT_CONTEXT.md`, by bash string splicing (`fill`, `:230-242`). That is one left-to-right pass, and any unknown or stray `{{`/`}}` stops it. **JSON and TOML:** get only the slug, `^[a-z][a-z0-9-]{0,38}[a-z0-9]$` (`:125`), by a quoted `${src//"{{PROJECT_SLUG}}"/"$SLUG"}` with `patsub_replacement` off (`:9`). **Other:** answers with control characters, C1 characters (also in the C locale), separators, bidi characters, `{{`/`}}` or over 200 characters are refused. `slug_of` passes the value to `sed` on stdin with a fixed script. There is no `eval`, `source` or `bash -c`. | AC-C7 block: 66 bad inputs; 14 injection values written verbatim, no file created | pass. **My own run:** I ran it with name `My $(touch pwned) App` and a description containing backticks, `|`, `&`, `\1` and `${HOME}`. Both were written verbatim, no file was created, and only the slug reached JSON and TOML. |
| F10 / AC-C3 Writes outside the repo, symlinks | **Targets:** `in_repo` (`:58-68`) requires that no part of the path is a symlink, that the file is a regular file, and that its real path is inside the repo. It guards all 4 targets and the Q5 removal (`:281`). **Temp files:** go next to each target, in a directory that was already checked. **Replacement:** by `mv` (rename), so a hard-linked or symlinked original is replaced, not written through. **Failures:** backup hard links restore every replaced file on a rename failure (`:260-277`). | F10 target block: missing, symlink inside, symlink outside, dangling, directory, `supabase/` and `tasks` symlinked outside, hard link (outside file untouched), mktemp and mv failing on each call | pass |
| 13 / AC-C1 Credential in the git remote | Userinfo is detected in the URL and scp forms (`:143-149`): any userinfo in http(s), and anything but `git` in ssh/scp. The warning has no value. The default `owner/name` comes only from the path groups and is passed through `check repo` (`:151-153`). A token in a query fails the format and gives no default. | Remote block: 6 credential remotes warn without the value, also interactive; the value is in no output or file | pass. **My own run:** an `https://<ghp token>@github.com/acme/proj.git` remote gave the warning and the default `acme/proj`. The token appeared in 0 output lines and 0 file lines. |
| 13, 14 / AC-C4 No network, no secret files, no commit or push | Git commands are only `rev-parse`, `remote get-url` and `status --short`. No network tool is called and no `.env*` file is read or written. | Stub `PATH` recorder (gh, curl, wget, npm, npx, node, supabase, ssh, scp, nc, docker, psql, plus a git wrapper): 0 stub calls; static greps | pass. **My own run:** with stubs for gh/curl/wget/npm/npx/supabase/ssh/nc, there were 0 calls. |
| F11/F12 README Phase 0 (AC-D1, AC-D2) | **Step 4:** the App is used for nothing else, has Checks read/write and Metadata only, and is "Only on this account". **Step 5:** set the environment's branches before adding the secret, the auto-created environment warning is there, never a repository or organization secret, and the free-plan stop. **Step 7:** `merge-gate` pinned to your App by name, never "Any source"; the other checks come from GitHub Actions; "Do not allow bypassing"; Actions token read-only; Actions may not approve PRs; forking off. **Step 9:** only you add the label. The key-compromise runbook and the merge rule are present. **Secrets:** never asked to go into a file, chat, issue or brief, and no secret value is in the README. **Deny list:** the export's deny list, shape scan and gitleaks pass over `README.md`. | Read by me (AC-D1/D2 are checked by reading); export PASS at `97ae11f` | pass |
| 9 / F16 Template `auth.json` | **Structure:** `managed` keys, order, `target`, `unit`, CLI paths and descriptions are equal to AutomationTest's. I compared them field by field, and `cli_version` is equal too. Only `expected` and `source` differ. **Sources:** every `source` is a dated `https://supabase.com/docs/...` link or "CLI 3.2.0 default; not yet read from a new hosted project". None cites a pilot run. **Paid target:** HIBP is named in the README with its source and date. | AC-F16 block: `validateAuthFile`, equal to the exported file, targets etc. equal AutomationTest's, sources dated, no pilot reference | pass |
| Supply chain / manifest | `scripts/bootstrap-new-project.sh` is F. The template README and template `auth.json` are T. AutomationTest's own `auth.json` (pilot production state) and the new test file are now P. Every T source sits under the protected `templates/` path. | `export-template.test.ts` (real manifest): 227/227 | pass |

**Could a customer end up with weaker auth settings than intended (F16)?** No.
- `prod-auth.mjs` labels each key: equal to `target` is "at target", equal to `expected` is "pending" (apply moves
  it to `target`), and anything else is "unexpected", which REFUSES the whole run (`prod-auth.mjs:275-278`, `:637`).
- So `expected` only decides whether the run may proceed. It is never written to production.
- A wrong `expected` value (the CLI-default guesses) therefore fails closed as REFUSED. It never leaves a weaker
  setting.
- Every target is equal to AutomationTest's: OTP 10 and verify 5 per 5 minutes, password at least 12 characters with
  every character class, HIBP on, reauthentication on, OTP expiry 900, anonymous users, manual linking and phone off.
- The README says not to edit `auth.json` to match a REFUSED run and never to loosen a target or `ALLOWED_KEYS`.
- One residual: on the Free plan, HIBP can't reach its target. The README routes that to a decision file instead of
  changing the target, which is the intended path.

## Automated results

**Export of `97ae11f`** (real gitleaks 8.30.1, full rules without the global allowlist): PASS, 78 files, tree
`23e95e7ee6388abbf8b8bd725cea4b0022484704`.
- The exported `supabase/production/auth.json` is the template file.
- No owner value appears in the tree. That includes the person's name and e-mail from commit metadata; I searched
  for them and did not write them down here.

**Tests** (each run alone through `bash scripts/db-lock.sh run -- npx vitest run <file>`):
- `bootstrap-new-project.test.ts`: **431/431 tests passed**, but see finding L1.
- `export-template.test.ts`: **227/227 passed**.

**Not applicable:**
- `npm audit`: no dependency change.
- Supabase advisors and RLS: no database change.
- Baseline rows 1, 2, 4-8 and 10-12 stay N/A (threat model section 2).

## Findings

**L1 (Low, test reliability, not a security control).** Owner: qa-test.
- **Where:** the `afterAll` hook of `tests/integration/bootstrap-new-project.test.ts` (line 147).
- **What happened:** the hook removes the scratch dir that holds all the per-test copies of the tree, using the
  default 10 s hook timeout. On this machine it timed out in 2 of 2 runs, so Vitest reported the file as failed
  even though all 431 tests passed.
- **Risk:** if CI's disk is as slow, `verify` turns red with no real failure.
- **Fix:** pass `TIMEOUT` to `afterAll`, as `beforeAll` already does, or remove each copy at the end of its own test.

**Info (no action needed for this gate):**
1. **No signal trap in the bootstrap.**
   - If the script is interrupted between the backups and the last rename, it can leave a mix of filled and unfilled
     targets. It can also leave untracked `.bootstrap.*` / `.bootstrap-orig.*` files.
   - None of them holds a secret, since answers are checked first, and `git status` and the README's "review the
     changes" step show them.
   - Optional: add `trap` cleanup in a later slice.
2. **README "Your copy" plan note (Q2).** It is based on GitHub's docs named by title and was not re-read
   (docs.github.com is unreachable from the agent machine). The person or git-release confirms it before 4id.
3. **Pilot pins in the exported `prod-auth.test.ts`.** The exported file still pins the pilot's `expected` values,
   so in the template it will fail against the template `auth.json`. This is 4ib-3 scope (brief "Split") and must
   land before 4id. It is not a security weakening.
4. **README states a private copy's gate stays red.** It says that until 4ic, a private copy's gate stays red (an
   unauthenticated fetch). This is correct, and it fails closed.

## Re-gate at 230eb5f

**Result: PASS.** Security re-gated on 2026-12-04 with fresh context, in a separate worktree at `230eb5f`.

**Diff reviewed:** `97ae11f..230eb5f`, which holds `a06d650` (orchestrator) and `230eb5f` (devops-cicd). Files:
- `scripts/bootstrap-new-project.sh`
- `templates/template-repo/README.md`
- `tests/integration/bootstrap-new-project.test.ts`
- `tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md`

`7615f0c` (`specs/4ib2/review.md`) was read for context only.

### Reading answers at a terminal

When stdin is a terminal, `read_answer` now reads one whole line with `IFS= read -r`. Piped input keeps the
byte loop, which turns a NUL byte into a refused answer.

- **Refusals still apply.** Each line goes through the same `ask` → `check` → `input_kind` / `secret_kind` path.
  - A line can't hold a newline.
  - A NUL can't be typed at a terminal.
  - Anything typed literally (Ctrl-V ESC, bidi characters, C1 characters) is still refused.
  - A pasted multi-line block becomes several answers, and each one is checked.
- **The script never echoes a value.** Refusal lines name only the kind, as before.
  - Only the terminal's own echo of what the person types shows the input. That was the same with the old byte loop,
    and the script never asks for a secret.
- **My own run** in a real pty (util-linux `script`): a GitHub-token-shaped first answer gave
  `refused: project name: a GitHub token. Nothing was written.` and the prompt came back.
  - The token appeared only once in the session output: as the terminal's echo of the typed line. It was not in the
    refusal line, not in any file, and not in `PROJECT_CONTEXT.md`.
  - The remaining answers completed the bootstrap: exit 0, exactly the 4 targets modified.
- **Empty answer at a terminal (Ctrl-D or Enter):** the question is asked again, while piped input still exits 1 at
  its end. Ctrl-C at a prompt quits before anything is written (no trap is set yet).

### Restoring files on a signal

`trap 'die "interrupted"' INT TERM HUP` is set before the first temp file is written.

- **How `die` restores:** `RENAMED` counts the renames.
  - `RENAMED` is raised before each `mv`. Putting back a target that wasn't replaced yet is harmless: every backup
    link exists before the first rename.
  - `die` first ignores further signals, so it can't run twice.
  - It puts back the first `RENAMED` targets with `ln -f` from their backups, then removes the temps and backups.
  - If a put-back fails, the backup is kept and its name is printed.
- **After the last rename:** signals are ignored while the backups are removed, then the default handlers return.
  - So a signal at any point before the last rename either restores every file or names the kept backups.
  - A signal after the last rename is ignored and does not change the finished result.
- **A failed rename** now uses the same `die` path.
- **Tests:** SIGTERM during each of the 4 renames leaves every file unchanged, with no temp or backup left.

### Other script changes

- **Missing target:** a missing `PROJECT_CONTEXT.md` is now refused as "not a regular file inside this repo"
  instead of "already bootstrapped".
- **Q5 removal:** the result is checked, and a failed removal is reported instead of being claimed.
- **bash version:** the minimum is now 4.3, needed for `local -n`.
- **Unchanged security rules:** no new command, no network tool, no `eval`/`source`, no `.env*`.

### README changes

- **Step 2:** adds the `gh` CLI, needed for `bootstrap-check`.
- **Step 6 and "Production auth settings":** how to run `prod-auth.mjs`.
  - Use PowerShell or cmd, because Git Bash can't hide the input.
  - The project ref is kept out of files and chats.
  - A personal access token is made just before the run, pasted only at the hidden prompt (never as an argument, in a
    file or in a chat), and revoked after every run.
  - The drift-role password is typed, never saved.
- **Assessment:** this is safe guidance. No secret value or owner value appears, and the export's deny list, shape
  scan and gitleaks pass over it (export of `230eb5f`: PASS).

### F16 decision

The person accepted the CLI-default `expected` values (`tasks/decisions/2026-12-04-4ib2-f16-cli-defaults.md`). This
matches the gate's analysis: a wrong `expected` value makes prod-auth REFUSE, and `target` values and
`ALLOWED_KEYS` are unchanged. The decision says to revisit before any sale of the template.

### Tests at 230eb5f

`bash scripts/db-lock.sh run -- npx vitest run tests/integration/bootstrap-new-project.test.ts` with real gitleaks
8.30.1 on `PATH`: **436/436 passed, and the file passed**. This includes the pty test: util-linux `script` is
installed here, and the test is required in CI.

- **L1 is fixed:** `afterAll` has `TIMEOUT`, and an `afterEach` removes each copy of the tree.
- `export-template.test.ts` was not re-run: its inputs (export script, manifest, checks, gitleaks config) did not
  change after `97ae11f`, where it passed 227/227.

**Open items: none.** Info items 2-4 above still stand: the GitHub plan note to confirm before 4id, the 4ib-3 template
`prod-auth.test.ts` pins, and the private-copy gate until 4ic. Info 1 (no signal trap) is fixed.
