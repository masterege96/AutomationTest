Result: APPROVE

# Task 6fix: code review

Checked against tasks/decisions/2026-12-10-6fix-customer-in-charge.md (wins over the brief) and
tasks/6fix/TASK_BRIEF.md, with roles/code-reviewer.md item 9. The approval labels apply only to the customer's own
repo (gate-check workspace mode); the framework repo keeps only framework-change-approved.

## Rounds

- Round 1 (8653c9d): CHANGES_REQUESTED. Deletions and data changes didn't need the customer's label; run-task.sh
  texts named the operator; bypass check; limits per run only; missing tests. Fixed in a684b55.
- Round 2 (a684b55): CHANGES_REQUESTED. SQL scan missed common forms and UPDATE; tests for labelLine, WAITING, default
  rounds and the read-token clone; run-task.sh line 5; reruns had no findings. Fixed in 9975c79.
- Round 3 (9975c79): CHANGES_REQUESTED. UPDATE next to SET, MERGE ... THEN DELETE. Fixed in 1bd5041.
- Round 4 (1bd5041): APPROVE, with nits (fixed later).
- Round 5 (55daa17, the security fixes since round 4): CHANGES_REQUESTED. COPY ... PROGRAM and COPY ... TO a server
  file. Fixed in b72fb11.
- Round 6 (b72fb11): CHANGES_REQUESTED. COPY ... TO with a dollar-quoted, E'' or unspaced file name. Fixed in c1687c8.
- Round 7 (c1687c8): APPROVE.

## Item 9

Nothing goes against the owner's decision: the customer approves and merges in their own repo (or the App, when the
customer chose automatic merging); the operator only watches and never approves, merges or changes customer PRs; no
framework or agent logic goes into a customer repo; the customer sets Fix rounds and a Spend cap.

## Tests

Full local CI (scripts/verify.sh with CI=true, real Docker and Supabase, e2e, build) and the template export job are
run on the final commit before the PR is handed over.
