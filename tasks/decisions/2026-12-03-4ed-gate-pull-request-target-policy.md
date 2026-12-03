# Decision: a repository Actions policy allows pull_request_target for gate.yml only

- **Date:** 2026-12-03 (09:30 UTC)
- **Task:** 4ed (found on PR #25, task 4ec)
- **Who:** the person, by picking "Allow it for gate.yml only" (09:30:08 UTC) on the orchestrator's decision card
  "Allow the merge gate's trigger again in the repo's Actions settings?", whose option said: "You add one repo Actions
  policy allowing pull_request_target only for .github/workflows/gate.yml; the gate works exactly as before 2 Dec."
  The other option was "Redesign the gate first". The person then created the policy in the GitHub settings and wrote
  "done" (09:32:51 UTC).
- **Source:** the project thread

## Why

From 2026-12-02 GitHub blocks workflows triggered by `pull_request_target` in public repositories unless an Actions
policy allows the event. `merge-gate` (`.github/workflows/gate.yml`) runs on that event, so on PR #25 it ended in
`startup_failure` with no job (runs 47071633644, 47072436098; the run page said GitHub restricts
`pull_request_target` on public repositories by default). Every PR was blocked from merging.

## Decision

1. Repository Settings > Actions > Policies holds one policy, "allow merge gate trigger": enforcement **Active**,
   target workflow `.github/workflows/gate.yml` only, rule **Restrict events** allowing only `pull_request_target`.
   Read back with `gh` on the person's PC: active, that one path, that one event. The next gate run on PR #25
   (47077127430) started and passed.
2. No other workflow is targeted. `gate.yml` stays as reviewed in 4b/4c: it runs from the base branch, fetches the PR
   head with git only, never checks it out or runs it, and has `contents: read`, `pull-requests: read`.
3. Any change to `gate.yml` stays a protected change (the person's label). Removing or widening this policy is the
   person's change only.
4. Moving the gate off `pull_request_target` (for example a `pull_request` job plus a `workflow_run` judge, or the
   GitHub App in 4c-app) is a later framework task; template projects (4i) must document this policy in their
   Phase 0 checklist until then (lesson L4ed.1).
