Result: PASS

# Security gate: task 4r (rules and plan), PR #36

Reviewed head `c9929bd` on `docs/4r-rules-and-plan`. Diff `origin/main...HEAD`: `ORCHESTRATOR.md`, `roles/{backend-dev,
code-reviewer,db-builder,devops-cicd,frontend-dev,qa-test,security}.md`, `PROJECT_CONTEXT.md`, `tasks/4/PLAN.md`,
`tasks/4r/{TASK_BRIEF.md,lessons.md}`. Documentation only. No code, workflow, script, test, `package.json` or rulebook
change (`rules/**` untouched). The PR touches protected paths (`ORCHESTRATOR.md`, `roles/**`), so it needs the
person's `framework-change-approved` label after the last such push (gate-check); no agent adds it (AGENT_RULES 18a).

## Baseline rows

None apply (brief: "Security rows that apply: None"). Agreed: the change alters no gate behaviour, route, table,
secret or client code. Rows 3 and 14 rely on `verify.sh` checks; they stay enforced because `verify` is still a
required check (it now runs only on CI, which is where the required check came from anyway).

## Automated results

- Secret scan / `npm audit` / Supabase advisors / RLS check: not applicable to a docs-only diff; CI's `secrets` and
  `verify` run on the PR. Nothing in the diff names a secret value or a production identifier beyond the App id
  (public, already in `specs/4ca/`, `specs/4cb/`).
- No tests run by security (none needed for a docs-only diff).

## Does any wording weaken a security rule?

No.
- `IN_REVIEW` row: "`verify.sh` green on the branch" becomes touched tests locally plus CI `verify`, `db-check`,
  `secrets` green on the draft PR. Stronger, not weaker (adds `db-check` and `secrets`).
- Role rules (backend-dev 11, code-reviewer 4, db-builder 7, devops-cicd 7, frontend-dev 8, qa-test 5, security 6)
  each forbid local `scripts/verify.sh` and `npm audit fix`; "Done when" lines keep every listed check (client bundle
  secret scan, `dangerouslySetInnerHTML`, RLS check, no edited migrations), now as CI's run. devops-cicd 7 adds
  "nothing may switch the lock or the guards off". security 6 keeps `npm audit --audit-level=high` (read-only) and
  says a fix is the owning role's dependency change, consistent with security rule 3 and AGENT_RULES 8.
- 3b: "GitHub's run must pass on the final head before any merge"; "ready for the person's label only then". It
  gives no agent a label, settings, merge, production or secret action.
- `rules/security-baseline.md` rows and their CI checks are unchanged.

## Is the merge-gate control described correctly (3a)?

Yes. Compared with `.github/workflows/gate.yml`, the `scripts/gate-check.sh` header, `specs/4ca/`, `specs/4cb/` and the
live branch protection (read-only `gh api .../branches/main/protection`, 2026-12-04):
- Required checks: `verify`, `db-check`, `secrets` with `app_id` 15368 and `merge-gate` with `app_id` 6043332;
  required approving reviews 0; `enforce_admins` enabled. Matches 3a's branch-protection paragraph exactly.
- gate.yml: `pull_request_target`; job `gate-run` runs `gate-check.sh` from main, reads the PR head with git only;
  `gate-open` / `gate-report` hold the App token (environment `merge-gate`) and post the App check. No job in any
  workflow is named `merge-gate`. Matches.
- "A check named `merge-gate` from any other source does not count (Actions app 15368, commit status, another app)":
  true given the `app_id` pin.
- S14-A and B1-B4 summary matches the header; R1-R6 pointer is correct.
- The CONFLICTING-PR paragraph edit (gate.yml still runs on `pull_request_target` and posts the App check) is accurate.

## L11 closure (`tasks/4r/lessons.md`)

Justified. Every L11 item has a fix with a pointer that checks out:
- S14 and S14 second variant: App pin 6043332 live (4ca AC28; `specs/4cb/threat-model.md` lines 14-15, T1 "Low");
  the gate-check header marks the three pre-4ca residuals closed by the pin.
- S5, S15, S16: `tasks/4b/TASK_BRIEF.md` (title and lines 14-23). S19: `tasks/4d/lessons.md` line 7.
  S20/S21: `tasks/4h/lessons.md` line 11. S26/S27: `tasks/4e/lessons.md` L4e.4.
- The frozen archive `tasks/lessons.md` is unchanged (AC7). Remaining gate risks (R1-R6 and the older residuals in the
  gate-check header) are tracked there, not under L11, so closing L11 hides nothing.

## Findings (none blocking)

- **nit N1 (wording, lessons.md and 3a):** "Only `main`'s `.github/workflows/gate.yml` can use the App's token, and
  gate-check's B4 rule keeps it there" (lessons.md) and "could use the App's token" (3a) read broader than the control.
  R2 lists others who can post an App check: any other workflow on main declaring `environment: merge-gate` (it would
  need the gate and the label to land), holders of the private key or a live token, the person's account, and a
  reusable workflow from another repository that B4 can't see (4cb AC19; the control there is the environment's
  main-only branch rule). Both texts point to R1-R6, so nothing is misdescribed by omission; a future edit could say
  "B4 keeps PR changes from adding another user of the App token; R2 lists the rest".
- **nit N2 (3a):** the merge rule P9 for R1 (whoever merges checks that the latest gate run for the head completed
  green, since a stale green App check can survive a token failure) is only reachable through the R1-R6 pointer. Fine
  for now; worth one line in 3a or 3b when the merge procedure is scripted (plan step 6).
- **note:** `rules/AGENT_RULES.md` rule 20 still says "verify.sh passes on your branch"; 3b reads it as CI's run. Out of
  scope per the brief; not a security weakening.

## Verdict

PASS. No security rule is weakened, the merge-gate description matches the code and live branch protection, no
agent is told to touch labels, settings, merges, secrets, production or `npm audit fix`, and closing L11 is supported
by its pointers.
