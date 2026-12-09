# Task 6c: the runner on the person's PC (phase 6c of the new model)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS |
| Owner role | devops-cicd (runner); qa-test (tests); security (threat model first) |
| Branch | `feat/6c-runner` |
| Worktree | `/home/claude/wt-6b` (agent machine) |
| Depends on | 6a, 6b merged (PR 51-57); 6b live check passed 2026-12-09 |

## Why

6a and 6b give the pieces: a workspace per customer, a leak check, one GitHub App, push tokens for agents and a
`merge-gate` report only the person's side can post. Today the person runs each piece by hand (the 6b live check took
about a dozen commands). 6c is the program that runs one customer task from brief to merged-ready PR, so the person
only writes the brief and approves the merge. Done when (`tasks/6/PLAN.md`): one task goes from brief to merged PR
on a test repo with nothing of the framework in it.

## Decisions (orchestrator defaults; the person can change them)

- **Engine: Claude Code CLI behind an adapter** (the person, decision card 2026-12-09). The runner calls
  one engine command per agent step through `scripts/lib/engine/<name>`; the first adapter runs `claude -p` with the
  person's own Claude login. Ollama, Gemini or GPT adapters come in 6f and need no runner change.
- **Agents get no GitHub token and no App key.** The agent step only edits files in a scratch copy of the app repo.
  The runner (the person's side) checks the result, commits under a neutral identity, mints the push token, pushes,
  opens the PR and runs `gate-app.sh report`. This is stricter than 6b's plan (agents pushing with the push token):
  an agent that can't reach GitHub can't push around the gate, and the 6b live check showed the commit identity must
  be the runner's choice, not the agent's.
- **The agent runs isolated from the person's files: Docker container** (the person, decision card 2026-12-09): the App key
  (`~/.gate-app`), `gh` login, SSH keys and the framework checkout must be out of the agent's reach. Default: a Docker
  container that sees only the scratch app copy and the task's brief; the framework's roles and skills are passed in
  as the prompt, not mounted. Without isolation, a prompt-injected agent on the person's PC could read the App key.
- **One task at a time** on the PC (a lock per customer); queues and parallel customers are 6e.
- **Metrics** (old step 7): each run writes `runs/<task>/<time>.json` in the workspace: start and end time, steps,
  fix loops, gate results, and engine cost when the engine reports it.

## Acceptance criteria (slice 6c-1; agents' quality is 6d)

- [ ] AC1: `scripts/run-task.sh --workspace <ws> --task <id>` reads `tasks/<id>/TASK_BRIEF.md` from the workspace,
  clones the workspace's app repo into a fresh scratch folder, and creates branch `<type>/<id>-<name>` from the
  default branch.
- [ ] AC2: the build step calls the engine adapter with the brief, the framework's role prompts and the scratch
  folder, isolated as above; the adapter returns a result code and cost only. A fake engine (writes a file) is used
  in tests.
- [ ] AC3: after the build step the runner refuses (no push) any change outside the brief's Allowed paths, any
  `.github/workflows/**` change, any symlink or submodule, and runs the 6a leak check on the new commits.
- [ ] AC4: the runner commits under the neutral identity, mints a push token (`gate-app.sh token push`), pushes the
  branch with it (token never in argv, files or logs), and opens the PR with a body made from the brief.
- [ ] AC5: security and review steps run as engine calls that write `specs/<id>/security-gate.md` and `review.md` in
  the workspace, bound to the PR head (6a format); the runner commits them in the workspace.
- [ ] AC6: the runner calls `gate-app.sh report ... pass` and prints the PR link and the merge-gate result. It never
  merges; the person merges.
- [ ] AC7: every failure stops with one line saying which step and why, leaves the PR (if any) open, and leaves the
  scratch folder for inspection; a rerun of the same task resumes from the branch on GitHub.
- [ ] AC8: metrics file written for every run, pass or fail; it holds no token, key or customer secret.
- [ ] AC9 (live, the person): on a fresh public test repo, one brief (a small change) goes to a PR with a green
  merge-gate, and the person merges it.

## Security rows covered

Security writes `specs/6c/threat-model.md` before the build: agent isolation from the person's keys and logins,
prompt injection from the app repo and the brief, the push path (token handling, what is pushed), gate files written
by engine calls the agent can't influence, the metrics file as a leak path, and the scratch folders on disk.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6c/{security-gate,review,post-deploy}.md` are
always allowed):

```
specs/6c/threat-model.md
scripts/run-task.sh
scripts/lib/**
scripts/template/manifest.txt
templates/workspace/**        # runs/ folder and README section
tests/integration/**
```

`scripts/**` and `templates/**` are protected: the PR needs the person's `framework-change-approved` label.

**Out of scope:** the server, queues, several customers at once (6e); other engines (6f); UI (6g).

## Destructive change?

No. New scripts only. Rollback: revert the PR.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-09

- Brief drafted after the 6b live check passed. The person chose the Claude Code CLI engine (swappable) and Docker
  isolation (decision cards, 2026-12-09). Threat model: `specs/6c/threat-model.md`. Next: the build (State
  IN_PROGRESS).
