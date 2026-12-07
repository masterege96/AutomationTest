# Task 6 plan: the new model (framework private, app code only in the customer's repo)

Author: orchestrator, 2026-12-07. Decision: `tasks/decisions/2026-12-07-6-new-model.md`. The person approved the
phases below (2026-12-07 16:58 UTC, "good plan"). "Task 6" here is not old step 6 of `tasks/4/PLAN.md`.

Three repos take part in every customer task:

| Repo | Owner | Holds |
|------|-------|-------|
| Framework (this repo) | the person; private later (needs GitHub Pro first, see Open) | roles, skills, rules, gate scripts, onboarding and runner code, framework lessons |
| Workspace `ws-<customer>` | the person, private, one per customer | that customer's briefs, specs, gate results, decisions, lessons |
| App repo | the customer | app code, tests, plain build-and-test CI; nothing from the other two |

## Phases

| Phase | Goal | Done when |
|-------|------|-----------|
| **6a** Framework home and workspace | Define the workspace layout; framework scripts (board, lessons, gate-check, verify) read notes from a workspace and code from an app repo instead of one repo; a leak check that refuses framework files or notes in an app repo. | With a sample workspace and a sample app repo on disk, the scripts work across them, and the leak check PASSes on the app repo and FAILs when a framework file or note is added. |
| **6b** One GitHub App for all customers | One App owned by the person (contents, pull requests and checks on the repos it is installed on). An onboarding command, built from `scripts/setup-repo.sh`, sets up a fresh customer repo: plain CI and branch protection that requires the App's merge-gate check. | Installing the App on an empty test repo and running one command gives a protected repo. |
| **6c** Runner on the person's PC | A program that takes a customer task, clones the app repo and workspace, runs the agents with the framework, runs the leak check, pushes a branch, opens a PR, runs the security and review gates on the person's side and posts merge-gate as the App. | One task goes from brief to merged PR on a test repo with nothing of the framework in it. |
| **6d** First app from scratch | Build a new test app end to end with 6a-6c (replaces the ERP project). | A small real app is built and merged without hand-holding; every rough spot is a lesson with a fix. |
| **6e** Company server | The runner as a service: task queue, logs, keys stored encrypted, several customers at once. | The 6d flow works from the server with the person's PC off. |
| **6f** Price levels and other models | Bring-your-own stack and AI keys (cheaper) vs the full service; a model adapter (Claude, Gemini, GPT) with a spend cap per task; each model tested against the gates before it is offered. | One task runs on a second model and passes the gates. |
| **6g** Desktop app | The front end (old step 10): pick a customer, start a task, watch the gates, approve merges; subscriptions. | — |

## Old steps 5-10 of `tasks/4/PLAN.md` (proposal; only step 9 confirmed by the person)

| Old step | Where it goes |
|----------|---------------|
| 5 second app from the template | replaced by 6d (ERP halted) |
| 6 orchestration as scripts | part of 6c: the runner is the orchestration |
| 7 metrics | part of 6c and 6e: the runner records time, fix loops, gate catches and API cost per task |
| 8 multi-person hardening | 6b (App gate, least-privilege tokens) and 6e (rotation and incident runbooks) |
| 9 to-do app release | kept as a test task for the new model (the person, 17:27 UTC); placed in 6d by the orchestrator. Its code lives in this repo today, so it first moves into its own app repo and workspace |
| 10 UI | 6g |

## Security design notes (security gate of PR 50, `specs/6/security-gate.md`)

- **6b/6c: two tokens, never one.** The agents' push token is limited to the one app repo with contents and pull
  requests permission only. The token that posts merge-gate is made only by the gate step and never enters the
  agents' environment, so agents can't approve their own PRs. The App is never installed on workspace repos.
- **Customer repos still need a person for risky merges.** Until 6g, a merge that deploys to the customer's
  production, changes their `.github/**`, or runs a destructive migration needs the person's recorded approval, not
  only the App's check.
- **6f: customer AI keys** are never written to a workspace or app repo, and are revoked when the customer leaves.
  With the customer's own key, the framework's prompts pass through their provider account, where they may see logs;
  the price level that allows this must say so.
- **Workspaces hold customer data:** gitleaks runs on them too, and customer values never flow into framework lessons.
- **Going private:** a fresh first commit doesn't undo what was public. Treat everything ever committed as public and
  rotate any secret that might have been in it.

## Rules that carry over

- The person's `framework-change-approved` label still guards this repo's protected paths. On customer repos the
  App's merge-gate check is the gate, plus the person's recorded approval for risky merges (security design notes);
  agents can't create or edit either. Customers never see or change the rules.
- Agents never see App private keys and never touch production. In 6c-6e the runner holds the App key, not the agents.
- No `Co-Authored-By: Claude` line in commits from 2026-12-07 17:05 UTC on, and no "Generated with Claude Code" line
  or Claude session link in PR descriptions or commits from 17:42 UTC on (the person). The framework repo gets a
  fresh start (one first commit, no history) when it becomes private.
- Full test suite on CI only; locally only the touched tests, one at a time (`scripts/db-lock.sh`).

## Open (ask when the phase starts)
- Before this repo goes private: GitHub Pro (a private repo on the free plan loses branch protection and
  environments, so the label guard and merge-gate stop working), then the fresh start.

- 6b: the App's exact permissions, and whether the merge-gate check needs a webhook (a hosted endpoint) or the runner
  posts it directly.
- 6e: whether the company allows customer code and this product on its server.
- 6f: how customer AI keys are stored and revoked.
