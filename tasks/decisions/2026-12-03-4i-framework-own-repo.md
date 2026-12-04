# Decision: the packaged framework lives in its own template repository, not a branch of AutomationTest

- **Date:** 2026-12-03 (14:41 UTC); repository name chosen 2026-12-04
- **Task:** 4i (`tasks/4/PLAN.md`, row "4i template packaging", **Decision**: separate repo vs template branch;
  `tasks/4i/TASK_BRIEF.md`)
- **Who:** the person, in their own words: "I will go with A", on the orchestrator's decision card "Choose where the
  packaged framework for 4i should live" (A: a new separate repo; B: a template branch here). On 2026-12-04 the person
  chose the name `agent-team-framework` and created the repository.
- **Source:** the decision card in the project thread, relayed by the coordinator

## Decision

1. The framework is packaged into a new, separate GitHub repository, `masterege96/agent-team-framework`. The person
   created it empty on 2026-12-04, private for now, and marked it as a template repository.
2. AutomationTest stays the pilot app. It is not turned into the template and gets no `template` branch.
3. Intended use: customers may make their own repositories from the template and use their own Claude account or API
   key. The template therefore carries no owner names, keys or project values. `scripts/bootstrap-new-project.sh`
   asks a new owner for their project values. The Phase 0 checklist in the template's README walks a new owner
   through creating their own merge-gate GitHub App, the `merge-gate` environment, their secrets and their repository
   settings.

## Open (the person decides before any sale)

- Public or private template repository.
- The GitHub plan a customer needs for branch protection (and environment rules) on private repositories.
- A license.

Until the person decides, the template stays private and carries no license file (`tasks/4i/TASK_BRIEF.md`, Q1-Q3).
