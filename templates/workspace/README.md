# Customer workspace

One private repo per customer, on the person's side (task 6a; decision
`tasks/decisions/2026-12-07-6-new-model.md` in the framework repo). It holds everything the agents write *about* the
customer's work. The customer's own app repo holds only app code, tests and plain CI, and never anything from here.

Made by `scripts/new-workspace.sh <customer> <owner>/<repo>` in the framework repo. The person creates the private
GitHub repo for it (name `ws-<customer>`) and pushes it; the script creates nothing on GitHub.

## Layout

| Path | Holds | Written by |
|------|-------|------------|
| `WORKSPACE` | `customer: <id>` and `app: <owner>/<repo>`, one line each, nothing else | `new-workspace.sh`, then never changed |
| `PROJECT_CONTEXT.md` | the customer's project facts (what the app is, stack, hosts decided) | product-spec, the person |
| `tasks/<id>/TASK_BRIEF.md` | one brief per task, same format as the framework's | product-spec, every role's Handoff |
| `tasks/<id>/lessons.md` | lessons from that task (`L<id>.<n>`) | any role |
| `tasks/decisions/*.md` | one decision per file | orchestrator, with the person's words |
| `specs/<id>/` | spec, threat model, `security-gate.md`, `review.md`, `post-deploy.md` | the roles that own them |
| `deny.txt` | this customer's own leak-check values: `deny` and `hash` lines only | the person |

## Rules

- The app repo is named only in `WORKSPACE`. The framework's scripts read it from there and nowhere else, so a gate
  result in this workspace can never pass another customer's pull request.
- Gate files (`security-gate.md`, `review.md`) count only on this repo's `main`, and each names the app repo, the pull
  request and the exact app commit it checked.
- Nothing in this repo is ever copied into the app repo. `scripts/leak-check.mjs` in the framework checks a push
  range for framework files, these notes and the `deny.txt` values; gate-check runs it on every pull request (task
  6a-2) and the runner before every push (6c). Known limit: it catches exact copies of framework files and known
  framework phrases, not reworded ones.
- Customer values (names, hosts, keys) stay in this workspace. They never go into the framework's own lessons or
  files. No secret is ever written here either: keys live in the runner's encrypted store.
