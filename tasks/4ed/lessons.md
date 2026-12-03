# Lessons from task 4ed

New lessons for this task go here as `## L4ed.<n>. <title> (<status>)` (ORCHESTRATOR.md section 8).

## L4ed.1. GitHub now blocks pull_request_target on public repos by default; the merge gate depends on it (open, devops-cicd)

- **Seen:** 2026-12-03, PR #25: `merge-gate` ended in `startup_failure` with no job, twice. Cause: GitHub's default
  event policy (enforced from 2026-12-02) blocks `pull_request_target` in public repositories.
- **Fixed for this repo** by the person's repository Actions policy for `.github/workflows/gate.yml` only
  (`tasks/decisions/2026-12-03-4ed-gate-pull-request-target-policy.md`).
- **Open:** `scripts/bootstrap-check.sh` doesn't check for that policy, and the template (4i) Phase 0 checklist
  doesn't mention it, so a new public project's gate never starts. Fix (devops-cicd, before 4i): add the policy step
  to the Phase 0 checklist and, if the API is readable with the bootstrap token (`GET /repos/{owner}/{repo}/actions/policies`),
  a bootstrap-check line; or move the gate off `pull_request_target` (4c-app).
