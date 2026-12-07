# Task 6b: one GitHub App for all customer repos (phase 6b of the new model)

| Field | Value |
|-------|-------|
| State | IN_PROGRESS |
| Owner role | devops-cicd (onboarding script, App manifest); qa-test (tests); security (threat model first) |
| Branch | `feat/6b-gate-app` |
| Worktree | `/home/claude/wt-6b` (agent machine) |
| Depends on | 6a merged (PR 51, PR 52) |

## Why

In the new model (`tasks/6/PLAN.md`, `tasks/decisions/2026-12-07-6-new-model.md`) every customer's app repo is
guarded by one GitHub App that the person owns. Agents push only app code; the person's side runs the gates and the
App reports the `merge-gate` check. Today `scripts/setup-repo.sh` makes one App per repo from a manifest and stores
its key as a GitHub environment secret, because the gate runs in that repo's own Actions. In the new model the gate
runs on the person's side (6c), so the App is made once, its key stays on the person's computer, and each customer
repo only needs the App installed and protected.

## Decisions (orchestrator defaults; the person can change them)

- **The runner posts `merge-gate` directly** with an App token; no webhook and no hosted server. Nothing of ours
  listens on the internet. (Open item from the plan: asked on a decision card when this brief was written.)
- **App permissions, least privilege:** repository Contents read/write, Pull requests read/write, Checks read/write,
  Metadata read. No `workflows` permission, so nothing pushed with an App token can add or change
  `.github/workflows/**`; workflow changes on a customer repo stay with the person. No Administration, no Secrets,
  no Environments, no organization permissions, no webhook (inactive).
- **Two tokens from one App, never one** (security design notes): `push` token = one repo, Contents and Pull
  requests write only; `gate` token = one repo, Checks write only, made only by the gate step and never in the
  agents' environment. Both are installation tokens requested with an explicit `repositories` and `permissions` list
  and live one hour.
- **The App key** stays on the person's computer, outside every repo, readable only by the person; scripts read it
  from a path given by an environment variable and never print it. Agents never see it.
- **Never installed on workspace repos** (security design notes); onboarding refuses a repo that has a `WORKSPACE`
  file or is the framework repo.

## Acceptance criteria

- [ ] AC1: `scripts/gate-app.sh create` makes the one App from a manifest (permissions exactly as above, webhook
  inactive, private App), the person clicks "Create GitHub App" in the browser, and the key goes from GitHub's answer
  straight to the key file (mode 600, outside any git work tree; refuses to overwrite). It prints the App id and
  slug, never the key. A second run sees the App exists and changes nothing.
- [ ] AC2: `scripts/onboard-customer.sh <owner>/<repo>` (the person's own `gh` login) checks the App is installed on
  exactly that repo, then sets: Actions workflow token read-only and Actions can't approve PRs; labels
  `destructive-approved` and `risky-approved`; branch protection on the default branch (PR required, branch up to date
  (`strict: true`), the App's `merge-gate` check required with the App's id as its only allowed source (an existing
  `merge-gate` from another App, e.g. an old per-repo one, is not "done"), admins included, no force push, no
  deletion). It refuses a workspace repo, the framework repo, a fork, a repo of another owner, or an App installed on
  all repositories. It warns about default-branch workflows triggered by tags, releases or `repository_dispatch`
  (a push token can create those) and adds a tag ruleset where the plan allows. The person's approval labels are
  read by one shared reader in `scripts/lib` that counts only the person's own `labeled` events after the last push
  (threat model L1-L2). Every step reads first and changes only what is missing; `--dry-run` changes nothing.
- [ ] AC3: `scripts/gate-app.sh token push <owner>/<repo>` prints one installation token (stdout only, never to a
  terminal) scoped to that one repo and the push permissions, and FAILs (revoking the token) if GitHub's answer has
  any other repo or permission. There is no `token gate`: the gate token is made only inside `report`, never printed,
  and revoked after use (threat model T*).
- [ ] AC4: `scripts/gate-app.sh report <owner>/<repo> <head-sha> pass|fail <summary-file>` posts the `merge-gate`
  check run on that exact head. It runs the 6a gate-check (workspace mode) itself: `pass` is only a request, posted
  as success only when gate-check PASSes on that head; `fail` is taken as given. It is the only thing that writes
  `merge-gate` (threat model R1-R6).
- [ ] AC5: tests with a fake `gh`/GitHub API cover AC1-AC4, including: a token answer with an extra repo or
  permission, a key file that already exists or sits inside a repo, onboarding a workspace repo, the framework
  repo, an all-repositories install, and a second run that changes nothing.
- [ ] AC6: the live check (person, by hand, once): install the App on an empty private test repo, run
  `onboard-customer.sh`, and confirm a PR can't merge until the runner posts `merge-gate` success.
- [ ] AC7: new tracked files are pilot-only lines in `scripts/template/manifest.txt`.

## Security rows covered

Security writes `specs/6b/threat-model.md` before the build: the App key on the person's computer, token scope and
lifetime, the gate token never reaching agents, the check source pinned to the App, a stolen push token, onboarding
the wrong repo, and the API answers as untrusted input.

## Scope

**Allowed paths** (`tasks/**` and this task's gate files `specs/6b/{security-gate,review,post-deploy}.md` are
always allowed):

```
specs/6b/threat-model.md      # written by security before the build
scripts/gate-app.sh
scripts/onboard-customer.sh
scripts/lib/**
scripts/template/manifest.txt
templates/workspace/README.md # one section: how a workspace's app repo is onboarded
tests/integration/**
```

`scripts/**` and `templates/**` are protected: the PR needs the person's `framework-change-approved` label after
its last script push.

**Out of scope:** the runner itself (6c), the old per-repo `setup-repo.sh` path (kept as it is), deploys.

## Destructive change?

No. New scripts only; nothing existing changes. Rollback: revert the PR, uninstall the App.

## Handoff (each role appends; never delete earlier entries)

### orchestrator, 2026-12-07

- Security's threat model (`specs/6b/threat-model.md`, ce21276) recommended seven brief changes; all are taken into
  AC2-AC4 above: no `token gate`; `report` runs gate-check itself; selected-repos install instead of "exactly that
  repo"; `strict: true`; tag/release/dispatch warning and tag ruleset; `merge-gate` source compared by App id; the
  L1 label reader in `scripts/lib`.
- How `merge-gate` is posted (runner directly vs a hosted webhook) is on a decision card to the person; the brief
  follows the recommended option (runner posts directly) until the person answers.
