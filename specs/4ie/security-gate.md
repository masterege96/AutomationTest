Result: PASS

## Re-gate at dcf1ca2

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff 64c2c23 dcf1ca2` (1 commit, 9 files). No value of the person's was printed, seen or asked for. Nothing
pushed, labelled or merged. Result: **PASS**; notes 1 and 2 from 64c2c23 are fixed, note 3 is moved to the person's
license question (D4/D5), which is right: it isn't a security item.

| Check | Result | Evidence |
|-------|--------|----------|
| Note 1: case-insensitive default checks | PASS | `tests/integration/plugin.test.ts`: every default-location regex has the `i` flag (`hooks/`, `.mcp.json`, `.lsp.json`, `agents/`, `skills/`, `commands/`, `output-styles/`, `monitors/`, `workflows/`, `themes/`, `bin/`, `settings.json`). Dropping `.claude/` is correct: it is not a plugin default location, so nothing there loads from the plugin. Case-insensitive `git ls-files` search at dcf1ca2: no hit. |
| Note 2: README sentence | PASS | Template README: a root `.mcp.json`, `hooks/` or `settings.json` fails `plugin.test.ts`; keep such files out or stop publishing the copy as a plugin. It does not suggest loosening the test. |
| `pilot-history-gate.test.ts` change | PASS | AC13/AC19 now puts back only the exact line `{16 spaces}package.json package-lock.json supabase/config.toml .claude-plugin)` before comparing `gate-check.sh` code to 2ba244c. The regex is anchored on both ends and matches that one line, so any other code change (or a further path added to it) still fails the pin. It doesn't weaken the test. |
| Other changes | PASS | Manifests: description text only (db-builder added); keys, `commands` and `source` unchanged. `gate-check.sh`: header comment only (lists `.claude-plugin/**`); `PROTECTED_SPEC` unchanged. `ORCHESTRATOR.md`: rewrap only. `roles/README.md`: format note. Brief: `ORCHESTRATOR.md` in allowed paths (its protected-path list needs it), Handoff. No `` !` `` in any `roles/*.md`. |
| Departures from the AC text (brief Handoff) | accepted | (a) `commands` key instead of skills: F15's goal is that the plugin declares nothing that runs code. Prompt files under `commands` run nothing unless they hold `` !` `` injection or tool/hook frontmatter, and `plugin.test.ts` refuses both. They are equivalent to skills for this risk. (b) `/agent-team:<role>` instead of `/backend-dev`: namespacing is how Claude Code names plugin commands. No security effect. |
| Export of the head | PASS | node v24.11.0, gitleaks 8.30.1: `node scripts/export-template.mjs HEAD <scratch>`: source dcf1ca2, tree `6389d7525f92d525060e4b88ee0e1aee9b3f4673`, `export: PASS`. `claude plugin validate` on the tree and the export: passed, provides the 10 `commands: agent-team:<role>` only (directory-profile LICENSE/icon notes unchanged). |
| Secret scan | PASS | `gitleaks git --no-banner --redact --log-opts=origin/main..HEAD`: no leaks. |
| Tests (one file at a time, `db-lock.sh`) | PASS | `plugin.test.ts` 29/29, `pilot-history-gate.test.ts` 29/29, `gate-check.test.ts` 87/87, `export-template.test.ts` 249/249. |
| npm audit, Supabase advisors, RLS | not applicable | No dependency, migration or app code in the diff. |

## Gate at 64c2c23 (slice 4ie-2, PR 46)

Author: security (Gate), 2026-12-07, fresh context, detached scratch worktree removed afterwards. Scope: only
`git diff origin/main 64c2c23` (25720c7..64c2c23, 2 commits, 20 files) against `tasks/4ie/TASK_BRIEF.md` (AC-F1, AC-F2,
AC-F5; Handoff "devops-cicd, 2026-12-07 (slice 4ie-2: plugin and roles)") and `specs/4i/threat-model.md` (T17, F15). No
value of the person's was printed, seen or asked for. No setting, label or merge touched; no production access; nothing
pushed. Result: **PASS**; notes 1-3 are not blocking.

| Check | Result | Evidence |
|-------|--------|----------|
| Manifests declare nothing that runs (AC-F5, F15) | PASS | `.claude-plugin/plugin.json`: keys `name`, `version`, `description`, `author.name`, `commands` only; no `hooks`, `mcpServers`, `lspServers`, `agents`, `skills`, `outputStyles`, `monitors`, `settings`, `userConfig` or `channels`. `commands` lists exactly the 10 `roles/*.md` files (not `README.md`). `.claude-plugin/marketplace.json`: one plugin entry with `name`, `source`, `description` only (no inline `hooks`/`mcpServers`, no `strict`). `claude plugin validate` on this tree and on the export: "Validation passed", provides 10 `commands: agent-team:<role>` and nothing else. |
| Static test pins the keys | PASS | `tests/integration/plugin.test.ts`: exact sorted key lists for `plugin.json`, `author`, `marketplace.json`, `owner` and the plugin entry, so any added key (hooks, MCP, LSP, settings, ...) fails; `commands` equals the tracked role list; `.claude-plugin/` holds exactly the two manifests. |
| Implicit default components at the plugin root | PASS, note 1 | The plugin root is the repo root, so defaults matter. Test "no default plugin component exists at the root" refuses tracked `hooks/`, `.mcp.json`, `.lsp.json`, `agents/`, `skills/`, `commands/`, `output-styles/`, `monitors/`, `workflows/`, `themes/`, `bin/`, `settings.json`, `.claude/`. Checked independently: `git ls-files` at 64c2c23 and `find` over the export show none of these (case-insensitive search too). It uses tracked files, which is right: a marketplace install copies the git tree. |
| Command bodies run no shell (`!` injection) | PASS | Role diffs add only the 5-line frontmatter (`name`, quoted `description`) per file; bodies unchanged. `grep '!\`'` over `roles/*.md`: 0 hits. Test refuses `` !` `` anywhere and a `` ```! `` fence, and frontmatter keys `allowed-tools`, `disallowed-tools`, `hooks`, `shell`, `context`, `agent`, `model`, `paths`; it also pins frontmatter to exactly 2 lines. `roles/**` is already a protected path, so any later body change needs the person's label. |
| `.claude-plugin` protected (AC-F5) | PASS | `scripts/gate-check.sh` l. 217-218: `.claude-plugin` added to `PROTECTED_SPEC` (pathspec covers the whole folder). `tests/integration/gate-check.test.ts` `PROTECTED_FILES` gains `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, run through "AC15: PR changes %s, no label -> FAIL" (both pass). `plugin.test.ts` also pins the `PROTECTED_SPEC` entry. `ORCHESTRATOR.md` list updated; `gate-check.sh`, its test and `ORCHESTRATOR.md` are exported as F lines, so template copies get the same protection. |
| `source: "./"` (whole repo is plugin content) | PASS, note 2 | Content copied on install is the public template tree (decision `tasks/decisions/2026-12-04-4i-template-public.md`), which passes the export's leak checks; no `.env`, key or credential file is tracked (gitleaks clean, export shape/deny/hash scans PASS). Nothing in it runs on install or load: no default components (above), and `package.json` has no install/prepare lifecycle script; Claude Code doesn't run them anyway. In AutomationTest itself the same manifests exist, but adding it as a marketplace needs read access to this private repo. |
| No leak in exported files | PASS | Manifests name only `agent-team`, `agent-team-framework` (the public template repo's own name, not a person or the source repo) and role names; README section and template `TASK_BRIEF.md` line use `<owner>/<repo>` placeholders. Deny list (`scripts/template/checks.txt`: `AutomationTest`, `automation-test`, owner id, ...) and the 3 hash lines pass over them. |
| Export of the head | PASS | node v24.11.0, gitleaks 8.30.1: `node scripts/export-template.mjs HEAD <scratch>`: 86 files, source 64c2c23, tree `5aa5dede74dfc046a4ed8c46db38fb0675dc280a`, `export: PASS`. `claude plugin validate <export>`: passed (directory-profile notes only: no LICENSE, no icon; note 3). |
| Secret scan | PASS | `gitleaks git --no-banner --redact --log-opts=origin/main..HEAD`: 2 commits, no leaks. |
| Tests (one file at a time, `db-lock.sh`) | PASS | `plugin.test.ts` 29/29, `gate-check.test.ts` 87/87, `export-template.test.ts` 249/249. |
| npm audit, Supabase advisors, RLS | not applicable | No dependency, migration or app code in the diff. |

Notes:

1. Not blocking (hardening for 4ie-3 or later; owner qa-test): the default-location regexes in `plugin.test.ts` are
   case-sensitive. On a case-insensitive file system (macOS, Windows default) a tracked `Hooks/hooks.json` or
   `.MCP.json` would likely be found by Claude Code at the default path but would pass the test. Adding the `i` flag
   to those regexes closes it. A new root folder isn't a protected path, so today only code review would catch it.
2. Not blocking: because the plugin root is the repo root, a customer repo made from the template that adds a
   project-level `.mcp.json` or `.claude/` fails the exported `plugin.test.ts`. That is fail closed and wanted for the
   canonical template; a customer who needs those files should drop the plugin manifests from their copy rather than
   loosen the test. Worth one README sentence (devops-cicd) when convenient.
3. Not security: `claude plugin validate --profile directory` would refuse a directory submission for a missing
   LICENSE (and warns on the missing icon). Install from a marketplace is unaffected. The README's one-command form
   (`/plugin install agent-team --marketplace <owner>/<repo>`) could not be checked offline; the two-step form is the
   documented fallback.

Earlier gates of this task (slice 4ie-1, PR 45): see git history of this file.
