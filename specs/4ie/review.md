Result: APPROVE

## Round 2 (PR 46, head dcf1ca2)

Reviewer: code-reviewer, 2026-12-07. Reviewed `git diff 64c2c23 dcf1ca2` (one commit, 9 files) in a detached scratch
worktree, against Round 1 below and the brief's Handoff "devops-cicd, 2026-12-07 (slice 4ie-2: gates round 1)".

What I ran: `claude plugin validate .` passes on dcf1ca2 and on its export. One file at a time through
`bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`: `plugin` 29 passed, `pilot-history-gate` 29,
`gate-check` 87, `export-template` 249. Export of dcf1ca2 PASS; in the `git init`-ed export, `plugin.test.ts` through
its own `db-lock.sh`: 27 passed, 2 skipped; after committing a `.claude/settings.json` there it still passes (finding
5). Local re-run of `verify.sh`'s scope logic on `origin/main...dcf1ca2`: no file outside the allowed paths. CI on
dcf1ca2: `verify`, `template-export`, `db-check`, `secrets` green; `merge-gate` / `gate-run` red only until the
label and this report are in.

| # | Severity | Status | How |
|---|----------|--------|-----|
| 1 | blocker | resolved | `ORCHESTRATOR.md` in the 4ie Allowed paths; line rewrapped; CI scope check green |
| 2 | blocker | resolved | pin test restores only the `PROTECTED_SPEC` line (`:345-348`); green here and in CI |
| 3 | should-fix | resolved | Handoff names the AC-F2 namespace and AC-F5/F15 `commands` departures |
| 4 | should-fix | resolved | both manifest descriptions list all ten roles |
| 5 | should-fix | resolved | `.claude/` dropped, checks case-insensitive, README explains (see 9) |
| 6 | nit | resolved | `gate-check.sh` header names `.claude-plugin/**` |
| 7 | nit | resolved | README: "Claude Code before 2.1.275" |
| 8 | nit | resolved | `roles/README.md` Format section describes the frontmatter |

New findings:

9. **nit**, `templates/template-repo/README.md:145-146`, owner: devops-cicd. "or stop publishing your copy as a plugin"
   doesn't make the test pass: `plugin.test.ts` refuses those root files whether or not the copy is published, and
   removing `.claude-plugin/` makes it fail at load. Say instead that such files must live elsewhere (for example
   under `.claude/`), or that changing the check is a protected-path change needing the label. Non-blocking.
10. **nit**, `ORCHESTRATOR.md:104`, owner: devops-cicd. The rewrapped line is 101 characters while its paragraph wraps
   near 85; cosmetic only.

The Handoff's "a bare `/backend-dev` may also resolve" is hedged ("may"), which is honest; I could not confirm it
offline either way.

## Round 1 (PR 46, head 64c2c23, slice 4ie-2)

Reviewer: code-reviewer, 2026-12-07. Reviewed `git diff origin/main 64c2c23` (base 25720c7; two commits, 20 files) in a
detached scratch worktree, against `tasks/4ie/TASK_BRIEF.md` AC-F1, AC-F2, AC-F5 (plugin part) and its 4ie-2 Handoff
entry, and `tasks/4i/TASK_BRIEF.md` section F (plus `specs/4i/threat-model.md` F15).

What I ran:

- `claude plugin validate .` (Claude Code 2.1.337, offline): passes on 64c2c23 and on its export (directory-profile
  advice only: no root README in the source, no LICENSE, no icon; none fails the result).
- One file at a time through `bash scripts/db-lock.sh run -- npx vitest run tests/integration/<file>`: `plugin` 29
  passed, `gate-check` 87, `export-template` 249, `verify-fixes` 123, `drift-workflow` 127, all green.
- Export: `node scripts/export-template.mjs 64c2c23 <scratch>` PASS (86 files, tree 5aa5ded...). In the export,
  `git init` + commit, node_modules symlinked, `plugin.test.ts` through the export's own `db-lock.sh`: 27 passed, 2
  skipped (the two source-only tests), as the Handoff says. No source repo or owner name in the export; the new
  task-id comments follow the existing convention of the exported tests.
- CI `verify` on 64c2c23 (job 146623405300): FAIL 2/20, findings 1 and 2.

Judgements asked for:

- `commands` instead of `skills`: acceptable. The `skills` key only takes `<dir>/SKILL.md` folders; flat `.md` files
  under `commands` load as `/agent-team:<role>`, and moving every role to `roles/<name>/SKILL.md` would break every
  `roles/<name>.md` reference. The role files carry no `!` shell injection and no tool, hook or model keys (tested), so
  AC-F5's intent (no hooks, no MCP, nothing that runs shell code) is met. The Handoff is accurate but does not say
  where this departs from the AC text: see finding 3.
- Frontmatter: nothing that reads role files breaks. The only readers are `drift-workflow.test.ts` (whole-text matches
  in `devops-cicd.md`) and `verify-fixes.test.ts` (a section of `qa-test.md`), both green; `verify.sh`'s hints and
  `ORCHESTRATOR.md` only name the paths; the export copies roles as F files byte for byte; `.gitattributes` forces LF,
  so the test's `\n` regex is safe on Windows checkouts.
- README install text: the slash form `/plugin install <plugin> --marketplace <source>` exists in the shipped Claude
  Code and adds the marketplace first; the two-step fallback and the plugin@marketplace id match the manifests.

Findings:

1. **blocker**, `ORCHESTRATOR.md:103-104`, owner: devops-cicd (revert) or the orchestrator / product-spec (brief).
   `ORCHESTRATOR.md` is outside the 4ie brief's Allowed paths (`tasks/4ie/TASK_BRIEF.md` Scope lists
   `.claude-plugin/**`, `.github/workflows/gate.yml`, `.gitignore`, `roles/**`, `scripts/**`, `templates/**`,
   `tests/integration/**`), and CI `verify` fails on it: "FAIL files changed outside the allowed paths: ORCHESTRATOR.md"
   (AGENT_RULES 5). The edit itself is right (the protected list should name `.claude-plugin/**`). Either the brief's
   owner adds `ORCHESTRATOR.md` to the 4ie Allowed paths (the umbrella allowed it for 4ia) in this PR, or the line moves
   to a slice whose brief allows it. Also rewrap: line 104 is a 24-character fragment.
2. **blocker**, `tests/integration/pilot-history-gate.test.ts:343-345` (with `scripts/gate-check.sh:218`), owner:
   qa-test. CI `npm run test` fails 1/2501: "AC13/AC19: gate-check.sh's code (every non-comment line) is unchanged from
   2ba244c" sees the new `.claude-plugin` in `PROTECTED_SPEC`. AC-F5 requires that change, so the pin must allow
   exactly this one line (for example compare with the `PROTECTED_SPEC` line taken out and assert it separately, or
   name the 4ie delta) without loosening the rest of the check. The Handoff's test list skipped this file because it
   wasn't touched; it reads `gate-check.sh`, so it was affected. Worth a `tasks/4ie/lessons.md` entry (a change to a
   history-pinned script needs the pilot-only pin tests run too).
3. **should-fix**, `tasks/4ie/TASK_BRIEF.md:148-151`, owner: devops-cicd (Handoff), security to confirm at the gate.
   The Handoff should say plainly where the build differs from the AC text, so the gate and the person accept it in
   writing: AC-F2 says `/backend-dev` loads the role, the plugin gives `/agent-team:backend-dev` (plugin namespace);
   AC-F5 says the plugin "ships skills only" and the threat model's test row (F15, section 8) says "no hooks/MCP/
   commands", while `plugin.json` uses the `commands` key (prompts only, no shell). The reasoning already there is
   sound; what's missing is naming the gap.
4. **should-fix**, `.claude-plugin/plugin.json:4`, `.claude-plugin/marketplace.json:11`, owner: devops-cicd. The
   descriptions list nine roles and leave out `db-builder`, which `commands` ships (ten roles). Name all ten, or say
   "each role in roles/" without a list so it can't drift.
5. **should-fix**, `tests/integration/plugin.test.ts:58-62`, owner: qa-test (with devops-cicd for the README). This test
   is exported and runs in every customer copy, where it fails if the customer commits `.claude/` (project settings,
   commands, agents), `.mcp.json` or `settings.json`: normal things in a Claude Code project, and `.claude/` is not a
   plugin component location at all. In the template and this repo the refusal is right (the repo root is the plugin
   others install). Either run the root-location check only in the source and the template (for example
   `runIf(IN_SOURCE)`, or skip it when the repo isn't the canonical template) and drop `/^\.claude\//`, or keep it and
   tell customers in the README section why these paths are refused and what to do instead. Today a customer gets a
   red suite with no explanation.
6. **nit**, `scripts/gate-check.sh:13-15`, owner: devops-cicd. The header comment's protected-path list doesn't name
   `.claude-plugin/**`; the array below does.
7. **nit**, `templates/template-repo/README.md:138`, owner: devops-cicd. "Older Claude Code" could name the version:
   the one-step `--marketplace` form needs Claude Code 2.1.275 or later (the CLI's own help text says so).
8. **nit**, `roles/README.md:7-18`, owner: the orchestrator. The "Format" list doesn't mention the new frontmatter
   (`name`, quoted one-line `description` starting "Use"), so the next new role will find out from a red
   `plugin.test.ts` instead of the contract format.

Earlier reviews of this task (slice 4ie-1, PR 45): see git history of this file.
