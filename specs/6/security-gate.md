Result: PASS

# Security gate, task 6 (PR 50), round 2

Head gated: `83fbceb` (branch `plan/6-new-model-v2`). Round 1 gated `a5807bd` and returned FAIL on design findings
1-5 (High/Medium), with Low findings 6-9. This round reviews `a5807bd..83fbceb`, which is two commits and docs only:
`6e48983` changes `tasks/6/PLAN.md`, `tasks/6a/TASK_BRIEF.md`, `tasks/decisions/2026-12-07-6-new-model.md` and
`tasks/5/lessons.md`; `83fbceb` records the person's answer on old step 9 (the to-do release becomes a 6d test task,
decision point 8, and is no longer listed as open). This round also re-runs the hygiene checks on the full diff
`origin/main...83fbceb`. No code, workflow, script or rule changes; no
protected path. Reviewer: security, 2026-12-07. Nothing committed, pushed, labelled or merged.

## Evidence run

- `gitleaks git --log-opts=origin/main..83fbceb --redact` (8.30.1), default config and
  `scripts/template/gitleaks.toml`: no leaks.
- `scripts/template/checks.txt` `hash` lines against the 5 changed files at `83fbceb` (words, 2-3 word runs,
  e-mails, hosts and parent domains, folded as `export-template.mjs` does): no hits. No `checks.local.txt` present.
- `deny` lines: the decision file now names this repo by its name (deny lines 2 and 4 match it). That is the public
  repo's own name, not a personal value; 23 files under `tasks/` on `main` already contain it, and `tasks/**` is never
  exported to the template. Accepted, no finding.
- Manual read of the new text: no tokens, keys, e-mail addresses, personal names, URLs, IPs or private hosts.
  Times (UTC) and "the person" only.
- `npm audit`, Supabase advisors, RLS check: not applicable (no dependency, DB or code change).

## Round 1 findings, re-checked

| # | Round 1 | At 83fbceb | Verdict |
|---|---|---|---|
| 1 | High: AC4 bound gates to code by commit time | AC4: each gate file records app repo, PR number and app head SHA; gate-check compares them with the PR's repo, number and current head from the GitHub API; "never by commit time". AC6 tests a gate file for another head SHA. | Fixed |
| 2 | High: one App token could post its own merge-gate | PLAN "Security design notes": two tokens; agents' push token is one repo, contents + pull requests only; the merge-gate token is made only by the gate step and never enters the agents' environment; App never installed on workspace repos. | Fixed (design; built in 6b/6c) |
| 3 | Medium: workspace-to-app binding, fail closed | AC3: one flag without the other is an error, never a fall-back. AC4: `app:` line must name the PR's repo; gate files read from the workspace's `main`; gate-check runs from the framework's `main` only. AC6 tests another repo, another workspace, one flag alone. | Fixed |
| 4 | Medium: leak check missed history and metadata | AC5: scans every commit in `<base>..<head>`, commit messages, author/committer names and e-mails, branch name, PR title and body; agent-config paths listed; workspace deny list added; runs before every push and inside gate-check; exact-copy limit documented. AC6 covers a leak of each kind. | Fixed |
| 5 | Medium: approvals on customer repos fully automatic | PLAN note: until 6g, a merge that deploys to customer production, changes their `.github/**` or runs a destructive migration needs the person's recorded approval. | Fixed (see note 1) |
| 6 | Low: customer AI keys, framework prompts in the customer's provider logs | PLAN note: keys never written to a workspace or app repo, revoked on exit; the price level must disclose the prompt exposure. | Fixed |
| 7 | Low: public history stays public | PLAN note: treat everything ever committed as public, rotate any secret. Plus: GitHub Pro before going private, so branch protection and the gate keep working. | Fixed |
| 8 | Low: workspaces hold customer data | PLAN note: gitleaks on workspaces; customer values never flow into framework lessons. | Fixed |
| 9 | Low: S14-A/B1-B4 on app repos | AC4: they apply to the app repo's workflows. | Fixed |

The 6a brief also now asks for a 6a threat model before the build, naming gate files in another repo, leaks, and
customer-repo paths and git data as untrusted input; and it states that `scripts/**` / `templates/**` changes need
the person's `framework-change-approved` label. Both match the standing rules.

`83fbceb` adds no new risk. The to-do release, run as a 6d test task, falls under the standing rules: agents never
touch production, and only the person runs production checks. It also falls under the PLAN security notes: the two
tokens, and the person's recorded approval for any merge that deploys.

## Findings

None blocking.

## Notes (no change required for this PR; carry into the phase named)

1. **Low, wording (PLAN "Rules that carry over"):** the line "On customer repos the approval is the App's merge-gate
   check" still reads as if the check alone suffices; the Security design notes add the person's recorded approval
   for risky merges. Next edit of the plan: point that line at the note, and say in 6b/6c that agents can't create
   or edit the recorded approval (it is read from a source only the person writes, not from a workspace file).
2. **6a threat model:** `leak-check.sh` and gate-check in workspace mode read PR title/body, branch names, paths and
   commit text from a customer repo. Treat all of it as untrusted (no `eval`, quoted paths, no path traversal out of
   the temp tree, symlinks not followed) and add an abuse test for each.
3. **Not security (for code-reviewer):** AC5's framework path list includes `scripts/` and `templates/`, which
   ordinary apps often have; that fails closed (a false FAIL, not a leak), but 6a may need to narrow it to
   framework-owned files under those directories.
