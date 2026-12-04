Result: PASS

# Security gate: task 4ib, slice 4ib-1 (template export), PR #38

Gate by security, 2026-12-04, fresh context. Judged at branch `feat/4ib-template-export` head `15f4a77`, in a
separate worktree. Read: `roles/security.md`, `rules/AGENT_RULES.md`, `rules/security-baseline.md`,
`ORCHESTRATOR.md` 3a/3b, `tasks/4ib/TASK_BRIEF.md`, `tasks/4i/TASK_BRIEF.md` (Definitions, inventory, "How the
template is produced", section B, the devops-cicd contract and the qa-test and devops-cicd 4ib-1 Handoff entries),
`specs/4i/threat-model.md` (T1-T7, T18, F1-F18). Reviewed: `scripts/export-template.mjs`,
`scripts/template/{manifest.txt,checks.txt,gitleaks.toml}`, `templates/template-repo/**`, the `prod-auth.mjs`
and `bootstrap-check.test.ts` changes, `tests/integration/export-template.test.ts`. No production access, no
secrets read, no settings changed.

**Why FAIL:** two Medium findings weaken the main row-13 controls of AC-B5: the export's gitleaks run inherits
gitleaks' default global allowlist (so AC-B5 (d) "default rules, no allowlist" is not met and a planted key in
`package-lock.json`, a text `.svg` or a file named `gitleaks.toml` exports with `PASS`), and `--hash` silently
prints hashes that can never match (C2). Both reproduced; both cheap to fix. Back to devops-cicd (script, config)
and qa-test (the missing negative controls).

## Findings

| # | Severity | Row / AC | File | Owner | Finding | Fix |
|---|----------|----------|------|-------|---------|-----|
| 1 | **Medium** | 13; AC-B5 (d), T4/F3 (c) | `scripts/template/gitleaks.toml` (`[extend] useDefault = true`), `scripts/export-template.mjs:225` | devops-cicd; qa-test | Extending the default config also inherits gitleaks' **global path allowlist**. gitleaks 8.30.1 then skips, among others, `package-lock.json` (and `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `deno.lock`, go/gradle lockfiles), image/font/document extensions incl. `.svg`, any file named `gitleaks.toml`, and `node_modules/`. Reproduced in a scratch clone with real gitleaks 8.30.1: a GitHub-PAT-shaped fake key added to `package-lock.json` (G) -> `export: PASS`, key in the exported tree; the same key in an F file `docs/logo.svg` (UTF-8 text, so the binary check doesn't catch it) and in an F file `docs/gitleaks.toml` -> not reported, while the same key in `docs/plain.txt` and `vendor/notes.txt` was reported. The lockfile check (F4) only looks at `resolved`/`integrity`, so nothing else covers that file. Today's tree is clean (lockfile re-scanned under another name: no finding). | Make the config a full rule set with **no** global allowlist: commit gitleaks 8.30.1's default `config/gitleaks.toml` (the version `install-gitleaks.sh` pins) with its top-level `[allowlist]`/`[[allowlists]]` removed, no `[extend]`; per-rule allowlists may stay (they are part of "default rules"). Add a static test that the config has no top-level allowlist and no `[extend]`, and real-gitleaks negative controls: a fake key in `package-lock.json`, in a text `.svg` and in a file named `gitleaks.toml` each make the export exit 1. (Alternative if the full copy is unwanted: scan a second copy of the tree with every path renamed to a neutral name, mapping findings back to paths; state why no default rule depends on the path.) |
| 2 | **Medium** | 13; AC-B5 (c), T4/F3 (b) | `scripts/export-template.mjs:29-36` (`hashForm`, `--hash`) | devops-cicd; qa-test | `--hash` only splits a value into words when it holds whitespace. A single value with inner punctuation is hashed as is (`Jean-Luc` -> `sha256("jean-luc")`, `o'neill`, `jane_doe`, a URL like `https://app.example-host.net`), but the tree side only produces `[\p{L}\p{N}]+` words, 2-3 word runs joined by a space, host names and e-mails, so such a hash **can never match**. Reproduced: hash lines for `Jean-Luc`, a URL and `o'neill`, the three values planted in an F file -> `export: PASS`; control `Ada Lovelace` planted as `Ada-Lovelace` -> `FAIL hashed value`. This is the same class as qa-test's bug 2 (a control the person is told to rely on silently does nothing), now for hyphenated names, apostrophes and pasted URLs, exactly the values of the "Needs the person" item. | `--hash` must only print a hash the tree side can produce: accept the value if it is wholly one e-mail, one host name or one word (same regexes as `TOKENS`/`WORD`); otherwise, if its `WORD` runs are 1-3, hash them joined by one space (`Jean-Luc` -> `jean luc`); otherwise exit 2 with a reason (e.g. "a URL: hash its host name"). Test: a round trip for each accepted form (`--hash` output added to `checks.txt`, the raw value planted, export exits 1 with `hashed value`), and refusal of a URL and of >3 words. |
| 3 | Low | AC-B1 / contract ("on 1 and 3 `<out-dir>` does not exist afterwards") | `scripts/export-template.mjs:142-237` | devops-cicd; qa-test | An exception in the write or checks stage is uncaught: node exits 1 and the **partially written, unchecked** tree stays. Reproduced: a commit whose tree names a missing blob (`mktree --missing`) -> exit 1, stack trace, 9 files left in the out dir. Needs a broken object store, and the exit code is non-zero, hence Low; but a caller relying on "exit 1 means no tree" can be misled, and the stack trace may print a path. | Wrap the write and checks stages in `try { ... } catch { fail("internal error"); giveUp(1); }` (no error text, which can hold content); test with the missing-blob commit. |
| 4 | Low | AC-B5 (b); "How the template is produced" 5 ("file names included") | `scripts/export-template.mjs:202-206` | devops-cicd; qa-test | The shape scan runs on text contents only, not on file paths (deny list and hashes do cover paths). A file named e.g. `<20-letter ref>.sql` or `x@gmail.com.md` would pass. Mitigated: every F/G/T path is written out in the protected, reviewed manifest. | Run `SHAPES` over each output path as well (report `shape <kind>: <path>:0` or similar); one test per shape kind in a file name. |

## Checked and holding

- **F1 (T1, T2) git objects only:** `ls-tree -r -z --full-tree` and `cat-file blob` with `--no-replace-objects`,
  manifest/checks/gitleaks config read from the commit; no `git archive`, no checkout, no filters or attributes.
  Commit resolved with `rev-parse --verify --quiet <c>^{commit}`, a leading `-` refused. Tests cover untracked
  `.env.local`, `supabase/.temp/`, staged and uncommitted edits, `export-subst`/`eol`/smudge filters, `git replace`.
- **F2 (T3):** modes other than 100644/100755 fail; `unsafe()` refuses absolute, empty, `.`, `..`, `.git` (any case),
  backslash and control characters for tree entries and F/G/T/P manifest entries; duplicate outputs (incl. file vs
  dir and `TEMPLATE_VERSION`) fail; `specs/**`, non-T `tasks/**`, `.gitleaksignore` refused as outputs; the export's
  own script, `scripts/template/**` and `templates/template-repo/**` can't be F/G (`not exportable`). Writes use
  `join(out, <validated path>)` with `wx`, into an out dir that was missing or empty and not a symlink; nothing is
  written outside it except the removed gitleaks temp dir. Printed lines escape control/bidi characters (forged
  `export: PASS` line fixed).
- **Classification (manifest):** every tracked file is classified (export PASS, 76 files); `tasks/**`, `specs/**`,
  app code, `public/**` binaries, filled `PROJECT_CONTEXT.md`, pilot `CHANGELOG.md`, pilot migrations/tests, the
  pilot-history test files, the export's own files and `export-template.test.ts` (planted deny values) are P.
  Substitutions put `{{PROJECT_SLUG}}` in `package.json`, lock x2, `config.toml`; root `PROJECT_CONTEXT.md` is
  `templates/PROJECT_CONTEXT.md`. No F file is mis-classified as far as leakage goes (see Info 1 for the three
  "until 4ib-2/4ib-3" files).
- **Exported tree at `15f4a77`** (real gitleaks 8.30.1): PASS, 76 files, tree `f8697f0eee3c8863cc1cacbd0fd62b640141876e`,
  equal to `git write-tree` of the output; a second run is `diff -r` identical. `TEMPLATE_VERSION` holds only the
  version and the source sha. Manual greps of the tree: no deny value, no `claude.ai/code/session` link, no
  `*.supabase.co` project host or 20-letter ref, no non-placeholder e-mail, only `<ref>`/`aws-<n>-<region>` pooler
  placeholders and the allowlisted regional pooler hosts, no fixed pilot sha used as a test input (only in
  comments, Q6). The person's real name and e-mail appear in AutomationTest commit metadata; I searched the
  exported tree for each part of both: no hit (values not written here).
- **gitleaks invocation:** `--config` from the commit (tree `.gitleaks.toml` never read), `--ignore-gitleaks-allow`,
  `--gitleaks-ignore-path` an empty temp dir, cwd that dir, `GITLEAKS_*` env removed, `--redact`, stdio ignored,
  report in a removed temp dir; missing/crashed gitleaks -> exit 3; exit 1 with an unreadable report -> FAIL. A
  force-tracked file ignored by the tree's `.gitignore` is still scanned (checked). Only the inherited global
  allowlist is a gap (finding 1).
- **AC-B3 / F15:** script, lists and T sources sit under `scripts/` and `templates/`, both in `PROTECTED_SPEC`
  (`scripts/gate-check.sh:217`); tested.
- **Lockfile (F4):** every non-root, non-`inBundle` entry needs `https://registry.npmjs.org/` + `integrity`;
  `link` fails. Holds.
- **Diff:** `prod-auth.mjs` header comments only; `bootstrap-check.test.ts` one regex rewritten with escapes (no
  behaviour change). No route, env var, SQL, client code, dependency change. Baseline rows 1, 2, 4-8, 10-12 N/A
  (threat model section 2).
- **Tests:** `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts` with real
  gitleaks 8.30.1 on `PATH`: **169/169 passed**. Strong on F1/F2/AC-B1/B2/B4/B7 and on stub-modelled gitleaks
  behaviour; gaps are the missing negative controls named in findings 1-4 (the stub can't model gitleaks' default
  allowlist, so the real-gitleaks block needs the extra cases).
- **Automated:** `gitleaks git` over `origin/main..HEAD`: no leaks. `npm audit`: not run (no dependency change in
  this PR). Supabase advisors / RLS: N/A (no DB change).

## Info (no action in this slice)

1. `supabase/production/auth.json` (pilot production `expected` values, `source` citing pilot runs), `next.config.ts`
   and `playwright.config.ts` are exported as is, marked "until 4ib-2/4ib-3". Not secret (T7), but F16 must land
   before any publish (4id); the 4id gate must check it.
2. `checks.txt` has no `hash` lines yet. Until the person adds them, the shape scan still catches any project ref,
   Supabase/Vercel host and non-placeholder e-mail; only a real name is uncovered (absent from today's tree). Add
   them only after finding 2 is fixed, and use the words of a name, not a URL.
3. `owner sponsors` allows every `github.com/sponsors/<name>`; acceptable (owner values are on the deny list).
4. Known residuals (T4): base64, URL-encoded and homoglyph forms; IDN e-mail domains are not matched by the e-mail
   shape.

## Re-gate

After fixes for findings 1 and 2 (3 and 4 recommended in the same round): re-run security on the new head; the
re-gate needs the new real-gitleaks negative controls and the `--hash` round-trip tests passing.

## Re-gate at 07d5550

**Result: PASS.** Security re-gated on 2026-12-04 with fresh context, in a separate worktree at `07d5550` (commits after
the FAIL: `75d341d` review, `bdfd2b3` devops-cicd fixes, `07d5550` qa-test controls). I reviewed the full diff
`6f2a782..07d5550` of `scripts/export-template.mjs`, `scripts/template/{checks.txt,gitleaks.toml}` and
`tests/integration/export-template.test.ts`, plus the devops-cicd and qa-test Handoff entries. I re-ran every
reproduction from round 1 in a scratch clone with real gitleaks 8.30.1. The FAIL verdict and findings above are kept
as the round-1 record.

| # | Round 1 | Status at 07d5550 | Evidence |
|---|---------|-------------------|----------|
| 1 | Medium: gitleaks default global allowlist | **Fixed** | `gitleaks.toml` is upstream v8.30.1 `config/gitleaks.toml`. I downloaded it myself: sha256 `e163e53b...caf`, the same as the header states. The diff against upstream is only the added 9-line header and the deleted 50-line global `[allowlist]`. It has no `[extend]` and keeps the 222 rules and their per-rule allowlists. Repro: fake keys in `package-lock.json`, a text `docs/logo.svg` and `docs/gitleaks.toml` give `FAIL gitleaks: ... github-pat` on all three, exit 1, out dir removed. gitleaks now runs with `--exit-code 99`, so gitleaks' own fatal exit 1 counts as exit 3 (fail closed). The real export at the head still PASSes with the full rules. |
| 2 | Medium: `--hash` dead hashes | **Fixed** | A single `fold()` (NFKD, case folding, marks dropped, NFC) is used for both the value and the tree. `--hash` keeps a value only if it is wholly an e-mail, a host or a word. Otherwise it hashes the value as 1-3 words. It refuses URLs and paths, broken e-mails and more than 3 words (exit 2, value not echoed). Round trips: hash lines for `Jean-Luc`, `o'neill`, `jane_doe` and `myproj.example.org` are caught when planted as `JEAN-LUC`, `O’Neill` (typographic apostrophe), `jane_doe`, `Jean Luc` and `db.myproj.example.org`. A clean line gives no hit. A URL and `a b c d` are refused. |
| 3 | Low: crash left an unchecked tree | **Fixed** | The write and checks stages are wrapped in one `try`. The missing-blob commit now gives `FAIL internal error`, exit 1, and the out dir is removed, with no stack trace and no error text. The gitleaks temp dir is removed too. |
| 4 | Low: shape scan skipped file names | **Fixed** | Shapes also run on every output path, reported as `<path>:0`. Repro: a 20-letter directory name and a `jane@gmail.com.md` file name both FAIL. qa-test covers directory names, a T output path and an allowlisted binary's path. |

**Code-review nits included in `bdfd2b3`, checked for security regressions:**
- `specs/` and `tasks/` outputs are now refused in any case. This is stricter than before.
- `api.github.com/repos|users|orgs/<owner>` is now owner-checked. This is stricter than before.
- A second `version` line now fails the manifest.
- The P-glob rewrite (`**/` matches zero or more directories) can only widen what P matches. A wider P match ends in "classified twice", which fails closed. The real manifest still classifies every file.
- No regression found.

**The three gaps qa-test left for security (judged):**
- **A hashed host as the prefix of a longer host** (`myproj.example.org.evil.com`): not matched. I confirmed this; `myproj-example-org` is not matched either. **Low residual, accepted, non-blocking.**
  - Exploiting it needs text built on purpose around a value its author can't see. Accidental leaks of a real host appear as the host itself or as a subdomain, and both are caught.
  - Any Supabase or Vercel host, and any 20-letter ref inside it, is caught by the shape scan whatever the hashes say.
  - Optional hardening for a later slice: add every contiguous run of 2 or more labels of each host as a candidate.
- **An e-mail with `+tag`:** **no gap in effect.** Every e-mail outside the placeholder domains already fails the e-mail shape scan (its local part allows `+`), so a tagged personal address can't pass.
- **Hashed values inside UTF-16 files:** **Low residual, accepted.**
  - UTF-16 text holds NUL bytes, so it is a binary. A binary exports only if a reviewed `binary <blob id> <path>` line allowlists it, and that list is empty today.
  - The deny list does catch UTF-16.
  - Rule for later: whoever adds a `binary` line must check that file's decoded text for owner values, because hashes and shapes don't run on binaries.

**Tests and runs at 07d5550:**
- `bash scripts/db-lock.sh run -- npx vitest run tests/integration/export-template.test.ts` with real gitleaks 8.30.1 on `PATH`: **227/227 passed**.
- Export of the head, run twice: PASS both times, 76 files each, tree `3139577d3a7c3bcbc45d9f44459d1cebad03752c` both times, and `diff -r` shows the two trees identical.
- My earlier greps of the tree (owner values, the person's name and e-mail from commit metadata, session links, refs, hosts) are still clean. The manifest did not change after round 1.
- `gitleaks git` over `6f2a782..07d5550`: no leaks.
- No dependency, route, env var or DB change. Baseline rows 1, 2, 4-8 and 10-12 stay N/A.

**Still open, not blocking this slice (see Info above):**
- F16 (`auth.json`) and the template `next.config.ts` and `playwright.config.ts` must land before any publish (4id).
- The person adds the `hash` lines to `checks.txt`. With finding 2 fixed, the words of a name and a bare host now work.
