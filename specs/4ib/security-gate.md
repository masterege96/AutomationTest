Result: FAIL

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
