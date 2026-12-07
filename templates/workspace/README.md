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
- Gate files (`security-gate.md`, `review.md`) count only on this repo's `main`, as regular files (a symlink never
  counts), and each names the app repo, the pull request and the exact app commit it checked. They start like this
  (`scripts/gate-check.sh --workspace <this repo> --app <app clone> --pr <n>` checks every line):

  ```
  Result: PASS
  App-Repo: <owner>/<repo>
  PR: <number>
  Head: <the full 40-character commit id of the pull request's head>
  Workspace: <the customer: line of WORKSPACE>

  <free text>
  ```

  `Result:` is line 1 (`APPROVE` for `review.md`); the four fields follow in any order, each once, then a blank line.
  An unknown, repeated or missing field, an empty value or one of the wrong shape, or one of the four names starting a
  line further down, fails the gate. A new push to the pull request needs new gate files.
- By design, gate-check also fails a pull request whose app repo has a workflow under `.github/workflows/` without
  `permissions:` (at the top or on every job), one that grants write on checks, statuses, issues, pull-requests,
  actions or security-events, one using the reserved names `merge-gate` or `gate` (job id, job name, environment) or the
  text `merge-gate`. Every app workflow is checked; none is exempt.
- `board.sh`, `lessons.sh`, `gate-check.sh` and `verify.sh` take `--workspace <this repo> --app <app clone>`: they
  read this repo's `main` only and write nothing here.
- Nothing in this repo is ever copied into the app repo. `scripts/leak-check.mjs` in the framework checks a push
  range for framework files, these notes and the `deny.txt` values; gate-check runs it on every pull request (task
  6a-2) and the runner before every push (6c). Known limit: it catches exact copies of framework files and known
  framework phrases, not reworded ones.
- Customer values (names, hosts, keys) stay in this workspace. They never go into the framework's own lessons or
  files. No secret is ever written here either: keys live in the runner's encrypted store.
