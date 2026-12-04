# Task 4ib: template export (slice 4ib-1 of task 4i)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS (devops-cicd building; drafted by devops-cicd for the orchestrator/product-spec to confirm) |
| Owner role | devops-cicd (export script, lists, template-only sources); qa-test (export fixture and abuse tests) |
| Branch | `feat/4ib-template-export` |
| Worktree | `/home/claude/wt-4ib` (agent machine) |
| Depends on | 4ia (PR #37, main `b34b5f8`) |

## Goal

One command builds the template tree from a named AutomationTest commit, from git objects only, with every tracked
file classified, the bootstrap placeholders substituted, and the leak checks (deny list, shape scan, hashes, gitleaks,
binaries, lockfile) run before the tree is kept.

## Split (Q8; the umbrella's 4ib is over ~400 changed lines)

- **4ib-1 (this brief):** section B, AC-B1 to AC-B7; the `tasks/` skeleton (incl. `incidents/`); the template
  CHANGELOG; `scripts/prod-auth.mjs` header comments (AC-A2 leftover).
- **4ib-2 (next, own brief `tasks/4ib2/TASK_BRIEF.md`, branch `feat/4ib2-<name>`: verify.sh takes the task id up to
  the first `-`):** section C (`scripts/bootstrap-new-project.sh`), section D and AC-B8 (README, incl. the note on
  the "frozen archive" clauses, Q2, Q3), F16 (template `auth.json` and its README paragraph).
- **4ib-3 (or the end of 4ib-2 if it fits):** AC-B9, AC-B10, AC-B11 (CI job, placeholder page of Q4, dependency set,
  template `next.config.ts` / `playwright.config.ts`, the template's `prod-auth.test.ts` pins).
- Until 4ib-2/4ib-3 land, the manifest exports `supabase/production/auth.json`, `next.config.ts` and
  `playwright.config.ts` as they are (F, marked "until 4ib-2/4ib-3"). Nothing is published before 4id.

## Acceptance criteria

Copied from `tasks/4i/TASK_BRIEF.md` section B (AC-H1); that brief is the source of truth.

- [ ] **AC-B1 (fail closed on unlisted files):** Given an AutomationTest commit with one tracked file that is in no
  class, When the export runs, Then it exits non-zero, names that file, and writes no tree. The export also exits
  non-zero and writes no tree when the commit has a tree entry with mode other than `100644`/`100755` (symlink,
  submodule), or when a classification, substitution or T entry names an absolute path, a path containing `..`, or an
  output path already produced by another entry. The output directory must not exist or be empty; on any failure it
  is removed. Exit codes and messages are in the devops-cicd contract; messages name the path, never a file's content
  (F2).
- [ ] **AC-B2 (only F, G, T):** Given a fully classified commit, When the export runs, Then the exported tree's file
  list equals F + G + T exactly (compared with the classification), and contains no `.git` of AutomationTest.
  Negative control (F1): an untracked `.env.local`, a file under `supabase/.temp/` and an uncommitted edit to an F file
  in the checkout are all absent from the exported tree, and a file with `$Format:%an$` is exported verbatim.
- [ ] **AC-B3 (protected):** Given the export script, its classification list, the deny list and every T source file,
  Then each sits under a path `scripts/gate-check.sh` treats as protected (today's list, or the list extended in this
  slice), so a change to any of them needs the person's `framework-change-approved` label. The shape-scan allowlist,
  the hashed deny entries, the gitleaks config of the export and the binary allowlist are included. Prefer placing the
  export script and lists under `scripts/` and the T sources under `templates/` (both already protected). If a new root
  such as `packaging/` is used, the same PR adds it to `PROTECTED_SPEC` in `scripts/gate-check.sh` and a test proves a
  change there without the label FAILs (F15).
- [ ] **AC-B4 (substitutions):** Given the exported tree, Then `package.json`/`package-lock.json` `name` and
  `supabase/config.toml` `project_id` hold the bootstrap placeholders, the root `PROJECT_CONTEXT.md` is
  `templates/PROJECT_CONTEXT.md`, and no other G file differs from AutomationTest except by a substitution listed in
  the classification.
- [ ] **AC-B5 (deny list, shape scan, secrets, binaries, lockfile; F3, F4):** Given the exported tree, When the
  export's checks run, Then (a) the deny list has 0 hits over contents and file names, case-insensitive, binary files
  included; (b) the shape scan has 0 hits: `[a-z]{20}` tokens not on its reviewed allowlist,
  `*.supabase.co`/`*.supabase.com` hosts other than `api.supabase.com` and `<ref>` placeholders, `*.vercel.app`
  hosts, e-mail addresses outside the example/placeholder domains, `github.com/<owner>/` paths outside its allowlist,
  `claude.ai/code/session` links; (c) hashed deny entries (SHA-256 of values that must not be published in
  AutomationTest) match no token of the same shape; (d) `gitleaks` in directory mode over the tree with the export's
  own config (default rules, no allowlist, any `.gitleaks.toml` in the tree ignored) finds nothing; (e) no non-text
  file except those on a reviewed allowlist with their blob hash; (f) every `resolved` in the exported
  `package-lock.json` starts with `https://registry.npmjs.org/` and has an `integrity` field. Negative controls, each
  making the export exit non-zero: a planted `AutomationTest` in a comment, `Master Ege96` in mixed case in a file
  name, a planted fake key, a planted 20-letter ref, a planted `x@gmail.com`, a planted `.gitleaks.toml` with an
  allowlist that would mute the fake key, an unlisted binary, a non-npm `resolved`.
- [ ] **AC-B6 (tasks skeleton):** Given the exported tree, Then `tasks/` exists with only the skeleton (e.g. a short
  README, an empty `decisions/`), there is no `specs/` content, and `bash scripts/board.sh` and
  `bash scripts/lessons.sh` exit 0 there.
- [ ] **AC-B7 (repeatable):** Given the same AutomationTest commit, When the export runs twice into two dirs, Then the
  trees are byte-identical (`diff -r` empty), and the version file names the template version and the source commit
  sha (and nothing else identifying), and the export prints the git tree id of the exported tree, the same on every
  run (F5).

## Security rows that apply

`tasks/4i/TASK_BRIEF.md` "Security rows that apply" and `specs/4i/threat-model.md`: F1, F2 (AC-B1, B2), F3, F4
(AC-B5), F5 (AC-B7), F15 (AC-B3: everything sits under `scripts/` or `templates/`, already protected). No design change.

## Scope

**Allowed paths** (`tasks/**` is always allowed):

```
scripts/export-template.mjs
scripts/template/**
scripts/prod-auth.mjs          # header comments only (AC-A2 leftover)
tests/integration/bootstrap-check.test.ts   # one line: PILOT_TEXT without a split owner value (the deny list is punctuation-blind)
templates/template-repo/**
tests/integration/export-template.test.ts   # qa-test: export fixture and abuse tests (P in the manifest)
```

**Out of scope:** 4ib-2/4ib-3 (above), 4ic-4ie; `rules/**` (the person's); the template repo.

## Inputs

`tasks/4i/TASK_BRIEF.md` (Definitions, inventory, "How the template is produced", section B);
`specs/4i/threat-model.md` T1-T7, T18, F1-F5.

## Handoff

See `tasks/4i/TASK_BRIEF.md` Handoff (devops-cicd, slice 4ib-1: contract for qa-test).
