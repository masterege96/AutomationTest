<!-- Moved from agent-team-framework commit d642f43 (tasks/project/lessons.md) on 2026-12-07; ids kept as Lproject.N. -->
# Lessons: step 5 (ERP dashboard from template 0.1.1)

Every place the framework was too to-do-specific or needed hand-holding, found while making the second app.

## Lproject.1. Phase 0 needed ~10 manual GitHub settings steps (fixed)

The person had to click through labels, environments, App creation, key upload, Actions settings, policy and branch
protection by hand. Fix: `scripts/setup-repo.sh` does them in one run with the owner's own `gh` login. First live
run on erp-test (2026-12-07) ended `bootstrap-check: PASS 43/43`. The Actions policies REST endpoint worked as
documented.

## Lproject.2. App install check used an endpoint gh can't use (fixed)

`GET /user/installations` works only with a GitHub App user token, so the first live run saw "no installation" and
stopped although the install was right. Fix: check with the App's own JWT while the key is still in memory; on later
runs ask the person. Rule: for any GitHub endpoint, check which token types it accepts before relying on it.

## Lproject.3. Bootstrap refuses Enter on "Production URL" (fixed)

Pressing Enter at "Production URL (https://...) or 'not decided'" is refused as empty, twice in the live run. Most
new projects have no URL yet. Fix: Enter there now means "not decided" (`tests/integration/bootstrap-new-project.test.ts`, interactive Enter case).

## Lproject.4. verify.sh scope check expects branch names `<type>/<task-id>-<name>` (open)

A branch like `claude/project-thread-hzx9zo` (what Claude Code creates) gives task id `project`, so CI failed until a
`tasks/project/TASK_BRIEF.md` existed. Fix: say in ORCHESTRATOR.md and the PR template that the branch name picks
the brief, or accept a `Task:` line in the PR body.

## Lproject.5. Repos made from an older template can't use new scripts (open)

erp-test (0.1.1) has no `setup-repo.sh`, so it ran from a framework clone. Fix: README documents running it from a
clone; a later template update flow should bring new framework scripts into existing copies.

## Lproject.6. The template leaves app conventions blank, so the first task can't start (open)

`PROJECT_CONTEXT.md` ships folder layout, naming, API style, validation library and error format as "not decided
yet", and AGENT_RULES 9 tells agents to stop and ask. Every new app hits this before its first task, although the
template already fixes the stack (Next.js App Router, `@supabase/ssr`, zod in `package.json`). Fix: ship these as the
template's defaults (the person can change them), so bootstrap leaves only project-specific blanks.

## Lproject.7. No entry point for the orchestrator (open)

The plugin loads the nine roles as `/agent-team:<role>`, but nothing loads `ORCHESTRATOR.md` as the agent that
takes the person's request and routes it to roles. The person has to know to say "read ORCHESTRATOR.md and act as
the orchestrator". Fix: add an orchestrator command to the plugin and a "Your first task" section to the README.

## Lproject.8. Roles run as skills in the orchestrator's own context (open)

First live run (erp-test, 2026-12-07): the orchestrator called `Skill(agent-team:product-spec)`, which loads the role
into the same conversation. Orchestrator and every role then share one memory, so the "stateless handoffs via
files" principle isn't tested: a role can rely on chat history instead of the brief. Fix: ship the roles also as
Claude Code subagents (`agents/<role>.md`, fresh context, tools limited to the role) and have the orchestrator start
each role as a subagent that gets only the brief path.

## Lproject.9. Role map names middleware.ts; Next.js 16 calls it proxy.ts (open)

product-spec flagged it in the first live run: `roles/README.md` and `roles/backend-dev.md` give backend-dev
`middleware.ts`, but the pinned Next.js 16 uses `proxy.ts`. Fix: own `proxy.ts` (and keep `middleware.ts` for older
copies) in the ownership map and backend-dev's allowed paths.

Also seen: Lproject.6 confirmed (product-spec asked for the conventions), and the brief's id came out as `001`
while ORCHESTRATOR.md examples use `1`: say which one in `templates/TASK_BRIEF.md`.

## Lproject.10. The full process is heavy for a single-owner internal app (open)

First live run: ~45 minutes, 6 + 6 questions to the person and 7 decision files before design ended, for a login that
only the owner uses. Every security row is evaluated as for a public multi-user app. Fix: a "single-owner internal
tool" profile in PROJECT_CONTEXT.md that marks the usual N/A rows up front (payments, multi-tenant, sign-up) and lets
product-spec and security skip their questions.

## Lproject.11. Handoff files stay uncommitted between roles (open)

After product-spec, security and db-architect had written the brief, threat model and 7 decisions, nothing was
committed: a closed session or a fresh agent elsewhere would lose it, which defeats "stateless handoffs via files".
Fix: each role ends by committing its own outputs on the task branch (ORCHESTRATOR.md handoff rule), and the
orchestrator checks `git status` is clean before moving a task's state.

## Lproject.12. The template copies the whole framework into every customer repo (open, product decision)

The person sells app building as a service: a customer who gets their repo would get the roles, rules, orchestrator
and scripts too. Direction (to plan as its own phase): framework and per-customer workspace (briefs, specs,
decisions, lessons) stay in the person's private repos; agents run from there and write only app code to the customer
repo; gates run as the person's GitHub App and post checks, so customer CI holds only plain build/test jobs.

## Lproject.13. A project's own server env var forces edits to protected CI files (open)

Task 001a needs `OWNER_EMAIL`: CI must set a throwaway value at run time and `verify.sh`'s client-bundle scan must
check it, so the task touches `.github/workflows/**` and `scripts/verify.sh` (protected, needs the label) for an
ordinary app setting. The orchestrator also had to add these paths to the brief by hand, or the scope check would have
failed. Fix: `verify.sh` reads the server-only variable names from PROJECT_CONTEXT.md's env table, and CI fills test
values for them, so adding a variable changes only PROJECT_CONTEXT.md.
