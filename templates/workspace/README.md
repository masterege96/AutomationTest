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
| `runs/<id>/*.json` | metrics of each runner run (times, steps, cost, PR, merge-gate result; no secrets) | `scripts/run-task.sh` |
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

## Onboarding the app repo (the one GitHub App, task 6b; corrected by task 6fix)

The CUSTOMER owns the app repo, under their own GitHub account or their company's organization, and approves and merges
their own pull requests (decision `2026-12-10-6fix-customer-in-charge` in the framework repo). The operator never owns,
approves or merges customer work.

1. Once, for all customers (the operator): `bash scripts/gate-app.sh create` in the framework repo. The App's key goes
   to `~/.gate-app/key.pem` (or `GATE_APP_KEY_FILE`, an absolute path outside every git repo and cloud-synced folder),
   readable only by the operator, next to the App record `app.json`. It is never printed and never copied anywhere.
2. The customer installs the App on their app repo with "Only select repositories" (never on a workspace or the
   framework repo) and does the checklist in their repo's settings. Required: the default branch requires the status
   check `merge-gate` from this App (a branch ruleset or a branch protection rule), no ruleset lets an app or a role
   bypass the pull request rule there, and the labels `destructive-approved` and `risky-approved` exist. Advised: a
   pull request required, no force push or deletion, a tag ruleset, and the Actions workflow token read-only and unable
   to approve pull requests. (The App setting these up for the customer is a separate paid option, not built yet.)
3. `bash scripts/onboard-customer.sh <owner>/<repo> [--merge manual|auto] [--dry-run]` (the operator, no `gh` needed).
   It only READS the repo through short-lived App tokens and changes nothing there. It refuses a workspace, the
   framework, a fork, an archived or renamed repo, an installation on another account or on all repositories, and
   prints what is missing as the customer's checklist; the repo is recorded (its id and the customer's merge choice)
   only when every required item is there. `--merge auto`: the App merges a PR once merge-gate is green and the
   customer's own rules allow it; `manual` (the default): the customer merges each PR.

Only `scripts/gate-app.sh report` posts `merge-gate`, and only after gate-check PASSes on that head. A push token
(`gate-app.sh token push`, one repo, one hour) can still push branches, open and label pull requests, create tags and
releases (unless the tag ruleset is on) and send `repository_dispatch`; onboarding warns about workflows those
triggers start. Approval labels count only from a person of the customer's (a User with access to their repo, never a
bot and never the operator) after the last push (`scripts/lib/approval.mjs`).

- **If the App key is exposed or the PC is lost:** on the App's settings page generate a new private key, save it by
  hand as a new file in the same folder as `app.json` (mode 600; on Windows owner-only), point `GATE_APP_KEY_FILE` at
  it, check it with `gate-app.sh token push` on one repo, then delete the old key on GitHub and the old file. With no
  new key ready, suspend the App's installation: every merge then waits (fails closed).
- **If a customer leaves:** access stops at once: the customer uninstalls the App or removes the repo from its
  selected repositories (tokens stop at once; any issued ones expire within an hour), and the operator removes the
  repo's line from `repos.json`. The customer's data (this workspace) is deleted after a grace period (task 6h,
  planned). The customer's own repo settings stay theirs.

## Running a task (the runner, task 6c)

`bash scripts/run-task.sh --workspace <this repo's checkout> --task <id>` in the framework repo, on the person's own
computer, takes `tasks/<id>/TASK_BRIEF.md` from this repo's `main` to a pull request with a `merge-gate` result. The
brief needs a `# <title>`, a `Branch` row with `<type>/<id>-<name>` in it (or one is made from the title) and a
`**Allowed paths**` block. The PR body is the brief's `## Summary` section, written for the customer; without one it is
the title only. `## Why` and the rest of the brief never leave this repo, and a title or Summary that names a path of
this repo (`specs/<id>/...`, `tasks/<id>/...`), its name or its folder stops the run before anything is pushed. The
runner refuses any change outside Allowed paths, any `.github/` change, symlinks and submodules, then runs the leak
check and gitleaks before it pushes.
Every agent step runs in a fresh Docker container that sees only a scratch copy of the app and its prompt; it gets no
GitHub token, App key or file of this repo. The runner commits as `Task Runner <runner@noreply.invalid>`, writes
`specs/<id>/security-gate.md` and `review.md` here (pushed to `main`) and runs `gate-app.sh report`. It never merges:
the customer merges in their own repo, or the App does when the customer chose `--merge auto`. The PR body ends with a
plain "What happens next" note for the customer. The runner clones and fetches the customer's repo with a read token of
the App (`gate-app.sh token read`), so a private customer repo needs no login of the operator's.

**Fix rounds and spend cap (task 6fix).** When the security step says FAIL or the review asks for changes, the runner
sends the work back to the build step with the findings, as a new round on the same task branch, up to the brief's
`| Fix rounds | 2 |` row (0-10, default 2), while the whole task's engine cost stays under its `| Spend cap | 15 |` row
(USD; default and upper bound the plan's `RUNNER_MAX_COST`). The customer chooses both. Earlier runs of the same task
since its last pass count toward both limits.

**Which model each step uses** (fixed rules, no AI; each step line prints the model and its cost, and the metrics
file records the model per step). The runner picks a tier (small, default, strong) and the engine maps it to its own
model; for Claude Code that is `haiku`, `sonnet`, `opus` (the CLI's aliases, so always its current models):

| Step | Default | Small | Strong |
|------|---------|-------|--------|
| build | `sonnet` | `haiku` when the brief has `\| Size \| small \|` | `opus` when the brief has `\| Size \| large \|` |
| security, review | `sonnet` | `haiku` when the PR's diff is small: at most 3 files and 60 changed lines, no binary file | only through the Model row |

A brief row `| Model | sonnet |` sets the model of every engine step; `| Model | build=opus, review=haiku |` sets the
named steps only (the others follow the rules). Each value is one of the engine's names (`haiku`, `sonnet`, `opus`)
or a tier (`small`, `default`, `strong`); anything else (a dated model id, another engine's model, a misspelled step,
a second Model or Size row) stops the run at `workspace`, before anything is cloned. `Size` is `small`, `normal`
(the default) or `large`. Use `large` or `build=opus` for a hard change, `small` for a one-file fix.

**Dependencies and tests (task 6d).** When the app has a `package.json`, the runner installs its dependencies itself,
in a fresh container from its install image that gets no Claude token and reaches only `registry.npmjs.org` (through a
second proxy on its own network); lifecycle scripts never run. Only plain version ranges from the npm registry are
accepted (no git, URL, `file:`, `link:` or `npm:` specs). The build agent gets no `node_modules` and never runs npm: to
add a dependency it edits `package.json`, and the runner writes `package-lock.json` (taking no version published in
the last 7 days, `RUNNER_DEP_MIN_AGE_DAYS`) and installs again. Rows the brief can have:

| Row | Meaning |
|-----|---------|
| `\| Dependencies \| vitest, @testing-library/dom \|` | the new direct dependencies the agent may add, exact npm names; without the row it may add none |
| `\| Test \| npm test \|` | the test command: `npm test` (the default), `npm run <script>`, `npx vitest run`, `npx jest --ci` or `node --test`; nothing else |

Allow `package.json` and `package-lock.json` in Allowed paths when the task may change dependencies (an app without a
lockfile needs `package-lock.json` there for the runner to add one). After the build the runner runs the test command
on the exact tree it commits, in a container with no network and no token, `node_modules` read-only (it lives in a
Docker volume of the run, never in a folder on your drive, and is removed when the run ends); a failing test
stops the run before the commit, prints the last lines of the output and keeps the full output in `test.log` in the
scratch folder. A change to the dependencies is listed (added, removed, changed, with install-script and new-command
flags, and for each new direct package its publish date and when the package first appeared, with NEW PACKAGE for one
younger than 90 days) in the run's output and in the PR's Checks section. It is a risky change: the run ends
`WAITING`, and merge-gate stays red until the customer adds the `risky-approved` label after the last push (the
operator's label never counts). The same holds for a PR that deletes, empties or retypes a file, or adds a .sql
statement that deletes or rewrites data (DROP, TRUNCATE, DELETE, MERGE, UPDATE or upsert, ALTER ... RENAME or TYPE): it needs the
customer's `destructive-approved` label (task 6fix). This check reads .sql files only; the reviews read the rest. The customer reads the list and adds the label; then run `bash scripts/run-task.sh --workspace <dir> --task <id> --report`: it re-checks
the PR (no build, nothing pushed) and posts merge-gate success.

- **Once:** Docker Desktop 4.28 or newer (Windows; WSL2 on) or Docker Engine 26.0.0 or newer (Linux; 25.0.5+ and
  23.0.11+ on those lines); older ones let a container on the runner's internal network send DNS queries out, and the
  runner refuses them. In Docker Desktop's settings keep "Expose daemon on tcp://localhost:2375" off. Make a separate
  token for the runner with `claude setup-token` (not your own login), save it as `~/.gate-runner/claude-token` (or `RUNNER_CLAUDE_TOKEN_FILE`, an absolute path outside every git
  repo and cloud folder), then `bash scripts/run-task.sh setup`: it limits the file to you, builds the engine image
  and the egress proxy (only `api.anthropic.com` is reachable from the containers), the install image and the registry
  proxy (only `registry.npmjs.org`), and records the image ids. Run `setup` again after a framework update; a run
  whose recorded images or proxy filters are older than the framework's stops at preflight and says so.
- **A failed run** prints one last line, `run-task: <step>: <why>`, leaves the PR open and keeps its scratch folder
  (customer code) for you to look at: `bash scripts/run-task.sh --list-scratch` lists them; delete each when done. Run
  the same command again to resume from the task branch on GitHub. Ctrl+C (or closing the window) stops a run the
  same way: the runner removes its container, revokes its push token (waiting for a revoke already on its way),
  writes the metrics file and releases the lock. A second Ctrl+C while it does that exits at once and still releases
  the lock; a push token not yet revoked then expires within the hour. If the window was closed so fast that it
  couldn't, the next run removes the dead run's lock and container itself.
- **If the runner's Claude token is exposed** (a run stops with "holds the Claude token", or the PC is lost): revoke it
  in your Claude account settings, make a new one with `claude setup-token`, replace the token file, and run `setup`
  again. The token reaches only Anthropic; usage per run is capped by `RUNNER_MAX_COST` (US dollars, default 20) and
  `RUNNER_STEP_TIMEOUT` (seconds per step, default 1800).
