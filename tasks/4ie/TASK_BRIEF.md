# Task 4ie: plugin, skills, self-checks, gate limits and the 4ic/4id follow-ups (slice 4ie of task 4i)

| Field | Value |
|-------|-------|
| State | DONE (4ie-1 PR 45, 4ie-2 PR 46, 4ie-3 PR 47 merged; template 0.1.1 published as agent-team-framework PR 3) |
| Owner role | devops-cicd (scripts, workflows, plugin files, README); qa-test (tests under `tests/integration/**`); the orchestrator (role frontmatter text); git-release (template 0.1.1, with the person) |
| Branch | `fix/4ie-1-followups` (4ie-1), `feat/4ie-2-plugin-skills` (4ie-2), `feat/4ie-3-self-checks` (4ie-3), `chore/4ie-4-template-0.1.1` (4ie-4 record) and `release/template-0.1.1` in `agent-team-framework` |
| Worktree | none (removed after the close) |
| Depends on | 4ia, 4ib-1, 4ib-2, 4ib-3, 4ic, 4id (all merged) |

## Goal

Finish task 4i: make the roles installable as Claude Code skills through a plugin, add db-architect's RLS self-check,
write down what each gate can't catch, clear the follow-ups the 4ic and 4id gates left, and publish template 0.1.1 with
the 0.1.1 metadata rules. The source of truth is `tasks/4i/TASK_BRIEF.md` section F, its Handoff entry
"orchestrator, 2026-12-07" (follow-ups 1-7) and `tasks/4id/TASK_BRIEF.md` Handoff "git-release, 2026-12-07".

## Slices (one PR each, in this order)

| Slice | What | Needs |
|-------|------|-------|
| **4ie-1** follow-ups | AC-X1 to AC-X8 below | label (protected paths: `.github`, `scripts`, `templates`) |
| **4ie-2** plugin and skills | AC-F1, AC-F2, AC-F5 (plugin part) | label (`roles`, `.claude-plugin`, `scripts`) |
| **4ie-3** self-checks and gate limits | AC-F3, AC-F4, AC-F5 (self-check part) | label (`scripts`, `templates`) |
| **4ie-4** template 0.1.1 | AC-R1 | the person: provenance check, merge with bypass, e-mail privacy on |

## Acceptance criteria

### Section F (copied from `tasks/4i/TASK_BRIEF.md`; that brief wins where they differ)

- [x] **AC-F1 (plugin):** Given the template repo, When a user adds it as a Claude Code plugin marketplace and installs
  the plugin with one command (documented in the README), Then the roles are available.
- [x] **AC-F2 (roles as skills):** Given each `roles/*.md` (except `README.md`), Then it starts with frontmatter `name`
  (the role name) and `description` (one line: when to use it), and `/backend-dev` (etc.) loads that role in Claude
  Code. The existing tests that read role files still pass.
- [x] **AC-F3 (self-checks):** Given db-architect's self-check (at least the RLS checker), When run against a migration
  that creates a table in an exposed schema without RLS or without explicit grants, Then it exits non-zero and names
  the table; on the framework's own migrations it exits 0. Other self-checks: none in this slice (the RLS checker
  only); more can follow as their own tasks.
- [x] **AC-F4 (gate limits):** Given each gate (verify.sh secret scan, client-bundle scan, destructive scan, SQL lint,
  gate-check spoof rules, the App check, drift check, bootstrap-check), Then a "What this can't catch" note exists
  (README section or next to the gate) naming at least one concrete limit each.
- [x] **AC-F5 (F15):** The plugin (`.claude-plugin/**`) ships skills only: `plugin.json` / `marketplace.json` declare
  no hooks, MCP servers or commands that run shell code (static test on the keys). Self-check scripts make no network
  call and write no file outside a temp dir (stub test as AC-C4). `.claude-plugin/**` is added to gate-check's
  protected paths in the 4ie PR (with its test) or the files live under an already protected path.

### Follow-ups (4ie-1)

- [x] **AC-X1 (4ic follow-up 1):** `gate.yml`'s post-fetch check fails when `git config --local --get-regexp` shows any
  key matching `^include\.` or `^includeif\.` (case-insensitive), with a fixture test that plants each one.
- [x] **AC-X2 (4ic follow-up 2):** `bootstrap-check.sh` says "unexpected owner type" for a readable owner type that is
  neither User nor Organization, and keeps "(could not read: gh api failed)" for a failed read; tested.
- [x] **AC-X3 (4ic follow-up 3):** the `gate-fetch.test.ts` label names what it plants, not "the shape
  actions/checkout persists".
- [x] **AC-X4 (4ic follow-up 5):** the template `CHANGELOG.md` records private-repo support (AC-G3 (b) passed on
  2026-12-07) and the 0.1.1 changes.
- [x] **AC-X5 (4ic follow-up 6):** the export also reads an optional, git-ignored local checks file
  (`scripts/template/checks.local.txt`, same format, missing = no lines); its hash lines are enforced like the
  committed ones, and the file is never exported. The person adds the second e-mail's hash there on their machine.
- [x] **AC-X6 (4ic follow-up 7):** the export fails (exit 1, naming the line number) on a `hash` line whose value is
  not exactly 64 lowercase hex characters, in either checks file; tested.
- [x] **AC-X7 (4id security note C):** the stale Q5 comment in `scripts/bootstrap-new-project.sh` matches what the
  script does.
- [x] **AC-X8 (4id review nits 16, 17; security note B; nit 23):** the Q5 test reads verify.sh's branch rule instead of
  a copy; umbrella AC-G5 wording fixed; the template README's step 7 says to ask the org owner when an org policy
  blocks `pull_request_target`; whether AutomationTest needs `allow-gate` is answered in the Handoff.

### Release (4ie-4)

- [x] **AC-R1** (met except security note A, carried as a follow-up; see Handoff 4ie-4)**:** template 0.1.1 is published by the 4id procedure (AC-G1, G2, G4 again), plus the 0.1.1 metadata rules
  in `tasks/4id/live-checks.md`: the release commit message names neither the source repo nor its owner; squash merge
  with an edited message; the person's GitHub e-mail privacy is on; the release PR's commit metadata is scanned
  before merge. Security note A: the dry run checks that `ci` and `drift` still start under the `allow-gate` policy.

### Close (after 4ie-4)

- [x] `tasks/4ie`, `tasks/4id` and `tasks/4i` State `DONE`.

## Scope

**Allowed paths** (`tasks/**` and `specs/4ie*/**` always allowed):

```
.claude-plugin/**
.github/workflows/gate.yml
.gitignore
ORCHESTRATOR.md     # protected-path list (4ie-2)
roles/**
scripts/**
templates/**
tests/integration/**
```

**Out of scope:** the pilot app, its migrations and production; labels, settings and merges (the person's).

## Destructive change?

No. No migration, no data. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-07 (4ie started)

- Sub-brief written from section F and the follow-up lists; four slices so each PR stays small. 4ie-1 first.

### devops-cicd, 2026-12-07 (slice 4ie-1: follow-ups)

- AC-X1: `gate.yml` post-fetch regex is now `'^credential\.|extraheader$|^include\.|^includeif\.'` (git lowercases
  section names, so `includeIf` is matched as `includeif`); error text names "an include"; three planted fixtures
  (`include.path`, `includeIf.gitdir:`, `IncludeIf.onbranch:`).
- AC-X2: `bootstrap-check.sh` keeps `$(unreadable)` for a failed read and says "(could not read: unexpected owner
  type)" when the read worked; the 14 readable-but-odd answers now assert that exact line.
- AC-X3: label "the per-URL shape".
- AC-X4: template `CHANGELOG.md` gets `[0.1.0] - 2026-12-07` (with private-repo support) and `[Unreleased]` for 0.1.1.
  The export-only changes (local checks file, hash-line check) are not listed: the export script isn't in the template.
- AC-X5/X6: `scripts/template/checks.local.txt` (git-ignored by `scripts/template/.gitignore`, which is never
  exported). Read from the working tree only if a regular file in the checkout's own folders (a symlink, directory or
  symlinked folder fails, never followed); committing it fails; it may hold `hash` lines only (any other line fails as
  "not a hash line", its text never printed: a working-tree file must never relax the shape scan); it is never
  exported and the tree id doesn't depend on it; a read prints `export: local checks read:
  scripts/template/checks.local.txt`. Every `hash` line, in either file, must be `^[0-9a-f]{64}$` or the export fails
  with `<file> line N: hash (not 64 lowercase hex characters)`. The person adds the second e-mail's line there:
  `printf '%s' '<address>' | node scripts/export-template.mjs --hash >> scripts/template/checks.local.txt`.
- AC-X7: the Q5 comment in `bootstrap-new-project.sh` now says every template copy ships the brief and bootstrap removes it.
- AC-X8: the Q5 test runs the exported `verify.sh`'s own `sed` expression and refuses `[` in the brief's globs (nit 16);
  umbrella AC-G5 now names the placeholder commit (nit 17); template README step 7 says to ask the organization owner
  when an org policy forbids the event (security note B). Nit 23: AutomationTest is public (`gh api` visibility,
  2026-12-07), but `gate` ran by `pull_request_target` on PRs 42-44 after 2026-12-02 without a policy (PR 44's run
  47803764631 succeeded), so nothing is needed now. If a `gate` run ever ends in "Startup failure", the person adds
  the same `allow-gate` policy (README step 7).
- Tests (one file at a time, `db-lock.sh`): `export-template.test.ts`, `gate-fetch.test.ts`, `bootstrap-check.test.ts`.
- Gates round 1 at cfcfb42: security FAIL (a non-hash line in the local file was printed: its first word could be the
  value), review APPROVE with findings 1-6. Fixed after: "not a hash line" with no text (a test plants an address);
  a symlinked `scripts/` or `scripts/template/` fails; the ignore rule lives in `scripts/template/.gitignore` (never
  exported); the bootstrap comment names no source-repo file; the owner-type line gets its own fix text; label
  `include.path`; long lines rewrapped. Finding 5 goes to 4ie-4 (the person's export must print `local checks
  read`).

### orchestrator, 2026-12-07 (4ie-1 merged; the second e-mail)

- PR 45 merged as 25720c7. The person never uses the second e-mail (2026-12-07 12:03 UTC, in the thread), so no local
  hash line is added; `checks.local.txt` stays available. AC-R1's "local checks read" line is therefore not required.

### devops-cicd, 2026-12-07 (slice 4ie-2: plugin and roles)

- The repo root is the plugin `agent-team` and the marketplace `agent-team-framework` (`.claude-plugin/plugin.json`,
  `.claude-plugin/marketplace.json`, `source: "./"`). `claude plugin validate .` passes, on this tree and on its export.
- Roles stay flat files: Claude Code's `skills` key takes only folders holding `SKILL.md`, so the roles are listed under
  `commands` (flat `.md` prompts; Claude Code treats them like skills) and load as `/agent-team:<role>`. Moving them to
  `roles/<name>/SKILL.md` would break every `roles/<name>.md` reference for no gain. Each role starts with frontmatter
  `name` and a quoted one-line `description` ("Use ..."), then `# Role: <name>` as before.
- AC-F5: `tests/integration/plugin.test.ts` (exported) pins the manifests' keys (no hooks, MCP/LSP servers, agents,
  skills paths, settings), pins `commands` to exactly the role files, refuses any default plugin location at the root
  (`hooks/`, `.mcp.json`, `.lsp.json`, `agents/`, `skills/`, `commands/`, `bin/`, `settings.json`, `.claude/`, ...),
  refuses `!` shell injection and tool/hook keys in role files, and ties `plugin.json` `version` to the template
  version. `.claude-plugin` is in `PROTECTED_SPEC` (gate-check test entries for both manifests) and in
  `ORCHESTRATOR.md`'s list; the template's maintenance brief allows `.claude-plugin/**`.
- **Where the build departs from the AC text (for the gate and the person to accept):** AC-F2 says `/backend-dev`;
  plugin commands are namespaced, so it is `/agent-team:backend-dev` (a bare `/backend-dev` may also resolve when no
  other command has that name). AC-F5 says "skills only" and threat-model F15 says no hooks/MCP/commands "that run
  shell code": `plugin.json` uses the `commands` key, for prompt files that run nothing (tested: no `!` injection, no
  tool, hook, shell or model keys). Nothing else is declared.
- AC-F1: template README section "Roles in Claude Code (plugin)": `/plugin install agent-team --marketplace
  <owner>/<repo>`, with the two-step form for older Claude Code.
- Tests (one file at a time, `db-lock.sh`): `plugin.test.ts` 29 (and 27 + 2 source-only skipped in the export),
  `export-template.test.ts`, `gate-check.test.ts`, `verify-fixes.test.ts`, `drift-workflow.test.ts`,
  `template-workflow.test.ts`.

### devops-cicd, 2026-12-07 (slice 4ie-2: gates round 1)

- Security PASS at 64c2c23 (notes 1-3); review CHANGES_REQUESTED (findings 1-8). CI `verify` failed on the scope check
  (`ORCHESTRATOR.md`, now in the allowed paths: its protected-path list) and on `pilot-history-gate.test.ts` AC13/AC19,
  which pins `gate-check.sh` code to 2ba244c: it now puts the one `PROTECTED_SPEC` line back before comparing.
  Fixed too: the departures above written down; db-builder in both manifest descriptions; `.claude/` dropped from the
  default-location check and the check made case-insensitive (security note 1), with a README sentence on why
  `.mcp.json`/`hooks/`/`settings.json` at the root fail the test (note 2, review 5); gate-check header comment,
  install version, `roles/README.md` format note. Security note 3 (no LICENSE for Anthropic's public directory) is
  the person's license question (D4/D5), not this slice.

- Round 2: security PASS and review APPROVE at dcf1ca2. Review nits 9 (README: "stop publishing your copy as a
  plugin" doesn't make the test pass; say where such files go instead) and 10 (`ORCHESTRATOR.md:104` wrap) go into
  4ie-3, so this PR needs no new code push.

### devops-cicd, 2026-12-07 (slice 4ie-3: RLS self-check, gate limits, 0.1.1)

- AC-F3: `scripts/check-rls.mjs` (exported). Reads `supabase/migrations/*.sql` (or given files/dirs) and the exposed
  schemas from `[api] schemas` in `supabase/config.toml` (or `--schemas`). A lexer blanks comments, strings and
  dollar bodies; it follows create/drop/rename/set schema of tables, enable/disable RLS, create/drop policy, and
  grant/revoke on a table or on all tables in a schema (only tables that existed then). Each table in an exposed
  schema needs RLS, a policy and an explicit grant or revoke, else `check-rls: FAIL <schema>.<table>: <reasons>`,
  exit 1; a file ending inside a comment/string fails closed. On this repo: `PASS 1 table`, exit 0; on the export
  (no migrations yet): `PASS 0 tables`. Other self-checks: none in this slice (brief AC-F3).
- AC-F5 (self-check part): `tests/integration/check-rls.test.ts` (exported) pins imports to `node:fs` read functions
  and `node:path`, refuses fetch/child process/socket/write calls, and checks a run leaves its directory unchanged.
- AC-F4: template README "What the checks can't catch", one entry per gate (secret scan, client-bundle scan,
  destructive scan, SQL lint, RLS self-check, gate-check spoof rules, App check, drift check, bootstrap-check).
- db-architect and db-builder "Done when" name the self-check. 4ie-2 review nits 9 and 10 fixed. Template version
  0.1.1 (manifest, `plugin.json`, CHANGELOG `[0.1.1] - 2026-12-07`).
- Tests (one file at a time): check-rls 18, plugin 29, export-template 249, drift-workflow 127, bootstrap-new-project
  436, template-workflow 33; in a git-inited export, check-rls + plugin 45 passed, 2 skipped. Export of HEAD: PASS.
- Gates round 1 at 64f7071: security FAIL, review CHANGES_REQUESTED. CI's template-export typecheck failed on the test's
  env object (fixed in 66e55e8). Fixed after:
  - Security 1 (quoted identifiers): the lexer keeps a quoted name as one token with spaces around it, lower-cases
    only unquoted text, and folds names as Postgres does (`"notes"` = `notes`, `"Notes"` is another table). Tests:
    `create table"notes"(...)`, `"Notes"` vs `notes` (drop, RLS, rename).
  - Security 2 / review 3, 8 (README overstated): check-rls now fails closed on what it can't follow: a DO block or
    function body that creates, alters or drops a table or touches RLS, `create schema ... create table`, and an
    unqualified name after `search_path` was set to something it can't read (`set_config` included). `set search_path
    to <list>` and `reset` are followed; `select ... into` is tracked. The README entry names the remaining limits
    (views, materialized views, foreign tables, `execute` at run time); the drift entry says it compares only
    `DRIFT_SCHEMAS` (`public`).
  - Review 2: `[api] schemas` is read in valid TOML spellings (single quotes, header comment or spaces, multi-line
    array with comments); an unreadable key stops with exit 2, never a silent pass. Review 4: grant keyword word
    boundary. Review 5, 6, 9: destructive and spoof wording, ORCHESTRATOR orphan line.
  - Review 7 / security note: the no-network proof stays static (imports pinned to `node:fs` read functions and
    `node:path`; `fetch`, `require`, child process, `globalThis`, `getBuiltinModule`, `WebSocket`, `process.dlopen`,
    dynamic `import(` and write calls refused) plus the unchanged-directory run, instead of an AC-C4 network stub: the
    script has no way to reach a socket without one of the refused names.
  - Tests: check-rls 37 passed.
- Security round 2 at 214c4cd: FAIL (string bodies, comments between keywords in a body, `search_path` to `default`
  or to a schema that may not exist, non-ASCII names, `explain`/`with` forms). Fixed after: strings (plain, `E''`,
  `U&''`) and `$$` bodies are tested after decoding escapes and removing comments; `default` resets; the first
  `search_path` entry is trusted only if it is `public` or created by an earlier migration (and not dropped); a
  `search_path` left changed makes the next file's unqualified names unknown (note 3); names may start with non-ASCII
  letters and only ASCII is folded; `with`/`explain`/parenthesized forms that create a table fail; a `U&"..."` name
  fails. README entry and script header list what still isn't followed. check-rls 52 passed.
- Review round 2 at 214c4cd: CHANGES_REQUESTED (10: `set search_path to default`, `reset all`, `set local` then
  `commit`; 11: string bodies; 12: quoted or dotted `schemas` keys fell back silently). 10's `default` and 11 were
  already fixed in 620ab4a. Fixed after: `reset all` and `discard all` reset to `public`; `set local`, and any
  non-public path at `commit`/`rollback`, make unqualified names unknown; `alter role|database ... search_path`
  makes every later file's unknown; a quoted `"schemas"` key or `['api']` header is read, a dotted key stops with
  exit 2. check-rls 61 passed.
- Security round 3 at 87a7978: FAIL (search_path changed by `set_config` in WITH/VALUES/DO, or by SET inside a body;
  adjacent literals, `uescape`, `'--'` inside a body string, non-ASCII dollar tags). Fixed after: any `search_path` or
  `set_config` outside a plain top-level SET/RESET or a function's own SET clause (strings and bodies included) makes
  unqualified names unknown; a statement's strings are also tested joined; bodies are tested as written and without
  comments; `uescape` fails; dollar tags may be non-ASCII. check-rls 71 passed.
- Gates at a688218: security round 4 PASS, review round 3 APPROVE (gate files committed after, no code change).
  Non-blocking follow-ups for a later task (none exposes a table by accident; each is a deliberate construction or a
  nit): security notes 1-2 (a quoted `"search_path"`/`"set_config"` identifier is not tested; `alter system set
  search_path` should count like `alter role`); review nits 14-16 (write U+FFFF as an escape in three ranges; an
  inline-table `api = { schemas = [...] }` falls back silently; a SET then SET-in-rolled-back-transaction and `alter
  schema ... rename` are not followed, only when `public` isn't exposed); README line 175 rewrap (security note 4,
  review 13). Accepted limits stay in the README: SQL built at run time, views, functions, materialized views, foreign
  tables.

### git-release, 2026-12-07 (slice 4ie-4: template 0.1.1)

- S = `b800637df9764b91d4cf5387cd587a924b07ad39` (merge of PR 47). Fresh clones of both repos; `git merge-base
  --is-ancestor S origin/main` exit 0; export of S with main's script: `tree 34c29d8d4f25703f61a0e38f3cc103558325edf2`,
  `PASS` (`TEMPLATE_VERSION`: 0.1.1, source-commit S). Tree built in the template clone with a temporary index: equal.
- Release commit `7d5e4ab` = `git commit-tree <tree> -p origin/main` (parent `cb6576a`), login and noreply identity,
  message "Template 0.1.1" (no repo, owner or session link). Metadata scan: every author, committer and message line,
  as words, pairs, triples and addresses, hashed against `checks.txt`'s hash lines: no match; gitleaks over the commit:
  no leaks. Pushed as `release/template-0.1.1`; agent-team-framework PR 3 with the provenance block; CI `verify`,
  `db-check`, `secrets` green.
- The person: e-mail privacy setting checked, provenance check, squash merge with the admin bypass and the title
  edited to "Template 0.1.1" (13:43 UTC). `main` = `5988b2d`, tree `34c29d8d…` (= export of S), message "Template
  0.1.1", author e-mail the noreply address, committer GitHub. Its author name is the person's GitHub profile name
  (GitHub uses it for squash merges; the same as on the 0.1.0 commits the person accepted). To keep it off later
  releases, change the profile name before the merge.
- Security note A: not checked. The public dry-run repo had already been deleted (as asked after AC-G3), so whether
  `ci` and `drift` still start under the `allow-gate` policy is a follow-up: read it on the next repo made from the
  template (Actions tab, no "Startup failure" for `ci` or `drift`).
- AC-R1's "local checks read" line: not required (no second-e-mail hash line; the person's decision above).
- Follow-ups (non-blocking, from the 4ie-3 gates): listed in the 4ie-3 entry above; a later task.

## Blocked (fill in only when BLOCKED)
