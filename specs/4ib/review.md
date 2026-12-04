Result: APPROVE

# Code review: task 4ib (slice 4ib-1, template export), PR #38

## Round 2 (head 07d5550; code unchanged at 70d8290, which adds only `specs/4ib/security-gate.md`)

- Reviewer: code-reviewer, fresh context. Range reviewed: `75d341d..07d5550`, made of bdfd2b3 (devops-cicd fixes) and
  07d5550 (qa-test, 20 new tests).
- Files changed in this range: `scripts/export-template.mjs`, `scripts/template/{checks.txt,gitleaks.toml}`,
  `tests/integration/export-template.test.ts` and `tasks/4i/TASK_BRIEF.md`. All of them are in the allowed paths.

### What I ran

- **CI:** on `07d5550`, `verify` was cancelled because the security push replaced the run. On the branch head
  `70d8290`, which has the same code, `verify`, `db-check` and `secrets` all succeeded. `merge-gate` fails until this
  file is committed.
- **Gitleaks config:** I diffed `scripts/template/gitleaks.toml` against upstream gitleaks v8.30.1
  `config/gitleaks.toml`, fetched from the tag; its sha256 `e163e53b...caf` matches the one in the header. The only
  differences are the added header (9 lines) and the deleted global `[allowlist]` (paths, regexes, stopwords). Every
  rule and per-rule allowlist is the same as upstream.
- **Export runs** (real gitleaks 8.30.1, release checksum checked):
  - The real HEAD exports with `PASS`. Two runs are identical, with the same tree id `3139577d...`.
  - A fake key in an exported `package-lock.json` (a `license` field) now fails with
    `gitleaks: package-lock.json:38 github-pat`, exit 1. Round 1's blocker is closed.
  - A fake key in an exported `d/gitleaks.toml` fails too.
  - A broken gitleaks config in the commit gives `gitleaks: failed to run (exit 1)`, exit 3, and the out dir is
    removed. Round 1 nit 3 is closed.
- **Hash probes from round 1**, re-run: each of `Jane-Doe`, `İlker` (vs `İlker` and vs `ilker`), `Jane Doe`, and
  `myproj.example.org` vs `db.myproj.example.org` now fails with `hashed value`. A clean file passes. Round 1
  finding 2 is closed.
- **Tests:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts` with real
  gitleaks on PATH gave 227/227. There are no `.skip`, `.only` or `todo`.

### Round 1 findings

| # | Status | How |
|---|--------|-----|
| 1 (blocker) gitleaks skipped paths | fixed | The config is a pinned upstream copy without the global allowlist. A static test checks the config's tables, and real-gitleaks controls cover the skipped paths. I reproduced the fix. |
| 2 (should-fix) hash forms | fixed | One `fold` for both sides (NFKD, case, marks, NFC). Words are used for punctuated values, and parent domains of hosts are candidates. `--hash` refuses URLs, broken e-mails and more than 3 words. |
| 3 gitleaks fatal → 3 | fixed | `--exit-code 99`. Any other non-zero exit is 3. |
| 4 crash leaves out dir | fixed | The write and checks stages run in one `try`, which ends in `internal error`, exit 1, with the out dir and temp dir removed. A missing-blob test covers it. |
| 5 case of `specs/`/`tasks/` | fixed | `addOut` lowercases the path first. |
| 6 api.github.com owner | fixed | `repos|users|orgs/<owner>` is checked, with a test. |
| 7 version line, `a/**/b` | fixed | A second `version` line fails, and `**/` matches zero or more directories. Both have tests. |
| 8 contract gaps | fixed | The contract entry is updated in place: `host`, `checks line`, `cannot write`, `internal error`, `--exit-code 99`, the fold rule and the glob rule. |
| 9 test names | fixed | Both tests are renamed after their behaviour. |

### New findings (round 2)

1. **nit:** some long lines in the contract.
   - Where: `tasks/4i/TASK_BRIEF.md` around lines 826-860.
   - What is wrong: a few edited contract lines run well past the brief's usual width.
   - Owner: devops-cicd (cosmetic).
2. **nit, residual for security to keep or accept:** some forms still don't match a hash.
   - What isn't matched:
     - a hashed host inside a longer host (`myproj.example.org.evil.com`)
     - a hashed e-mail with a `+tag`
     - hashed values inside UTF-16 files
   - qa-test lists these in its round-2 notes. The deny list and shape scan still cover the pilot's owner values.
   - This doesn't block 4ib-1, because there are no `hash` lines yet. When the person adds them, they should hash the
     bare ref or a name, not a long host.
3. **nit:** removing the global allowlist also removed gitleaks' value-level `regexes` and `stopwords`.
   - Effect: placeholder values such as `${VAR}` or `{{ x }}` can now be reported as findings.
   - This is fail-closed and the real tree passes. Note it for 4ib-3, when the template's dependency set changes the
     lockfile.

No blocker and no should-fix. All ACs B1-B7 are met with evidence (round 1 table, and B5 is now fully met).

---

## Round 1 (head 15f4a77, commit 75d341d): Result was CHANGES_REQUESTED


- Reviewer: code-reviewer, fresh context (ORCHESTRATOR.md 3a). Round 1.
- Head reviewed: `15f4a77` on `feat/4ib-template-export`. Diff: `git diff origin/main...origin/feat/4ib-template-export`
  (14 files, +2325/-6).
- Judged against `tasks/4ib/TASK_BRIEF.md` AC-B1 to AC-B7, `tasks/4i/TASK_BRIEF.md` section B, the devops-cicd
  "contract for qa-test (4ib-1)" Handoff entry, and the qa-test and devops-cicd (bug fix) Handoff entries.
- The security gate (`specs/4ib/security-gate.md`) is being written in parallel. This review does not depend on it.

### What I ran

- CI on `15f4a77` (`gh api .../commits/15f4a77.../check-runs`): `verify` success, `db-check` success, `secrets`
  success. `merge-gate` failure is expected because no gate files exist yet.
- Export of `15f4a77` in a scratch worktree, with real gitleaks 8.30.1 (release checksum checked) on `PATH`. Two runs:
  `PASS`, 76 files each, `diff -r` empty, same tree id `f8697f0e...`, and that id equals `git write-tree` of the output.
  `TEMPLATE_VERSION` holds the version and sha only. `{{PROJECT_SLUG}}` is in the 4 places. `tasks/` holds only the
  T skeleton (README, `decisions/`, `incidents/`). There is no `specs/`. `board.sh` and `lessons.sh` exit 0 in the tree.
- Touched tests, one file at a time, through `bash scripts/db-lock.sh run -- npx vitest run <file>`, with real
  gitleaks on `PATH`:
  - `export-template.test.ts`: 169/169.
  - `bootstrap-check.test.ts`: 160/160.
  - `prod-auth.test.ts`: 245/245.
- Probes in a scratch clone: hashed values (finding 2), and real gitleaks over a dir with a planted key in several
  files (finding 1).

### AC status

| AC | Status | Evidence |
|----|--------|----------|
| B1 | met | `export-template.mjs:56-133`. Fixture tests :680-931 (unlisted, modes, unsafe and duplicate paths, outputs not allowed). Out dir removed on exit 1 (test :705). |
| B2 | met | Reads only `ls-tree` and `cat-file blob` with `--no-replace-objects`. F1 controls at :932-1012. The real-tree file list equals F+G+T+`TEMPLATE_VERSION`. |
| B3 | met | Everything is under `scripts/` or `templates/`. The real-tree test parses `PROTECTED_SPEC`. |
| B4 | met | Exact-count S lines (:147-155). The real-tree test checks that G files differ only by their S lines. |
| B5 | **partly met** | (a), (b), (e), (f) are met and tested. (c) works for the tested shapes but misses common forms (finding 2). (d) leaves the exported `package-lock.json` unscanned (finding 1). |
| B6 | met | Real-tree test and my run. |
| B7 | met | Two runs are identical with the same tree id (test and my run). |

Scope: every changed path is in the brief's allowed paths or under `tasks/**`. The `bootstrap-check.test.ts` change
is the one `PILOT_TEXT` line plus its comment. The `prod-auth.mjs` change is header comments only, and prod-auth
245/245 still passes. No new dependency.

### Findings

1. **blocker:** the gitleaks check does not scan the exported `package-lock.json`, because gitleaks' default path
   allowlist skips it (AC-B5 d).
   - Where: `scripts/template/gitleaks.toml:5-6` and `scripts/export-template.mjs:225-227`.
   - What is wrong: `[extend] useDefault = true` inherits gitleaks 8.30.1's default global `[allowlist]`. That
     allowlist skips these paths entirely:
     - `(?:^|/)(?:deno\.lock|npm-shrinkwrap\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$`
     - `gitleaks\.toml` (any file of that name)
     - images and `.svg`, fonts, `node_modules/`, `vendor/`, and other default paths
   - Evidence: I ran real gitleaks 8.30.1 with this exact config and these flags over a dir that holds the same
     `ghp_` token in `a.txt`, `package-lock.json`, `sub/gitleaks.toml` and `logo.svg`. It reports only `a.txt`.
     `gitleaks stdin` with the same config does report the key from the `package-lock.json` content.
   - Impact: the export writes `package-lock.json` (a G file, ~10k lines), and gitleaks never scans it. Any future
     F file with one of those names or extensions is skipped too. This contradicts AC-B5 (d) "default rules, no
     allowlist" and the contract line (`tasks/4i/TASK_BRIEF.md:848`, "default rules, no allowlist"). The lockfile
     check (f) only looks at `resolved` and `integrity`, so it doesn't cover the gap.
   - Why the tests didn't catch it: the qa-test stub has no default path allowlist, and the real-gitleaks test only
     plants in `docs/creds.md`.
   - Fix (devops-cicd), either of these:
     - (a) Make `scripts/template/gitleaks.toml` a pinned copy of gitleaks 8.30.1's default rules without the global
       `[allowlist]` paths. The value-level `regexes` and `stopwords` may stay; say so in the header.
     - (b) Also pipe every exported file whose path matches a default allowlist path through
       `gitleaks stdin --config <cfg> --redact`. With no path, the path allowlist can't apply.
   - Then fix the contract wording.
   - Tests (qa-test): add a real-gitleaks test with a fake key in an exported `package-lock.json`, in a field the
     lockfile check accepts, e.g. a `license` value. Add one in a file named `gitleaks.toml` too. Each must exit 1.

2. **should-fix:** hashed deny entries miss common forms of a value (AC-B5 c). This must be fixed before the person
   adds the planned `hash` lines for their real name and e-mail.
   - Where: `scripts/export-template.mjs:29` (`hashForm`) and `:192-199` (the tree's candidates).
   - Evidence (scratch clone, real export):
     - (a) A value without spaces but with punctuation is hashed whole, e.g. `Jane-Doe` hashes as `jane-doe`. The
       tree only yields words, word runs, hosts and e-mails, so `jane-doe` is never a candidate. A file with
       `by Jane-Doe` PASSes.
     - (b) `"İ".toLowerCase()` is `i` plus U+0307 (combining dot). `WORD` (`[\p{L}\p{N}]+`) splits on the combining
       mark, so a hash of `İlker` never matches a file with `by İlker`, which PASSes. The value is also not
       NFC-normalised, so NFD text (e.g. from macOS) and NFC input never match.
     - (c) A host is compared only as the whole greedy host token. A hash of `myproj.example.org` misses
       `https://db.myproj.example.org/` (PASS).
   - Fix (devops-cicd):
     - Normalise both sides the same way: NFKC, lowercase, and strip combining marks (or use the same `WORD`
       tokenisation for every value that holds punctuation other than in a host or e-mail).
     - Add every dot-suffix of each host token as a candidate.
     - Tests (qa-test): one test per form above.

3. **nit:** a gitleaks fatal error is reported as a finding with exit 1, but the contract says exit 3.
   - Where: `scripts/export-template.mjs:226-234`.
   - What is wrong: gitleaks exits 1 on its own fatal errors too. I checked with a broken config: rc 1 and no report.
     The export then prints `gitleaks: findings (report unreadable)` and exits 1, but the contract says 3 for
     "failed to run". It is still fail closed.
   - Fix (devops-cicd): pass a distinct `--exit-code` (e.g. 99) for leaks and treat any other non-zero exit as 3.

4. **nit:** an unexpected throw leaves a partial out dir and a stack trace.
   - Where: `scripts/export-template.mjs:143-237`.
   - What is wrong: during the write and check stages, an unexpected throw (e.g. `mkdirSync(out)` under an
     unwritable parent, or a `git cat-file` failure) has no handler. The exit is a stack trace, with a partial
     `<out-dir>` left. The contract promises the dir is removed on exit 1 or 3.
   - Fix (devops-cicd): wrap those stages so they end in `giveUp`.

5. **nit:** the output-not-allowed check is case-sensitive.
   - Where: `scripts/export-template.mjs:118`.
   - What is wrong: the check for `specs/` and `tasks/` is case-sensitive, while `.git` and `.gitleaksignore` are
     checked case-insensitively. So `Specs/x` or `Tasks/x` from an F or T line is exported. Only a reviewed manifest
     line can reach this.
   - Owner: devops-cicd.

6. **nit:** the github-owner shape reads the wrong path segment for API URLs.
   - Where: `scripts/export-template.mjs:182`.
   - What is wrong: `api.github.com/repos/<owner>/...` is read as owner `repos`, so the real owner segment is never
     checked. The deny list still catches the pilot's owner.
   - Owner: devops-cicd.

7. **nit:** the manifest parser accepts two silent oddities.
   - Where: `scripts/export-template.mjs:84` and `:89`.
   - What is wrong: two `version` lines are accepted, and the last one wins silently. A P glob `a/**/b` does not
     match `a/b`.
   - Fix (devops-cicd): fail on a second `version` line, or document the behaviour.

8. **nit:** the contract is incomplete.
   - Where: `tasks/4i/TASK_BRIEF.md:825-850`.
   - What is missing: the checks kind `host <name>` (used in `checks.txt`), and the problem kinds `checks line <n>`
     and `cannot write: <path>`.
   - Owner: devops-cicd.

9. **nit:** two test names still describe the bugs, not the behaviour.
   - Where: `tests/integration/export-template.test.ts:705` (`CONTRACT: ...`) and `:1219` (`BUG CANDIDATE: ...`).
   - Both bugs are fixed, so name the tests after the behaviour they check.
   - Owner: qa-test.

### Not findings (checked)

- Output lines escape control, C1 and bidi characters, and no planted value appears in the output.
- Usage errors leave `<out-dir>` as it was, as the contract says.
- The gitleaks call drops `GITLEAKS_*` and passes `--ignore-gitleaks-allow`, an empty ignore path and a temp cwd.
- Messages never print matched values.
- The tests are thorough (169 cases). There are no skipped or weakened tests.

### Next

devops-cicd fixes findings 1 and 2, plus nits as it chooses. qa-test adds the tests named in findings 1 and 2. Then
security and code-reviewer run again, each in its own commit (round 2 of max 2).
