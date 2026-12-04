# Task 4i threat model: the framework packaged as the template repo `agent-team-framework`

Author: security (Design), 2026-12-04. Fresh context. No code written, no settings, labels or secrets read or changed,
no GitHub write API called. Two read-only `gh api` GETs (repo metadata of `masterege96/automationtest` and
`masterege96/agent-team-framework`).

Inputs read (branch `docs/4i-template-packaging` at `e923783`): `roles/security.md`, `ORCHESTRATOR.md` (all),
`rules/security-baseline.md`, `tasks/4i/TASK_BRIEF.md` (all: definitions, inventory, "How the template is produced",
AC-A1..AC-H2, Q1-Q10, handoff notes), `tasks/decisions/2026-12-03-4i-framework-own-repo.md`,
`.github/workflows/gate.yml`, `.github/workflows/ci.yml`, `.github/workflows/drift.yml` (triggers, environment),
`scripts/gate-check.sh` (header, protected pathspec, label-actor rule), `scripts/bootstrap-check.sh` (`[github]`,
S19, `[merge-gate]`, exit logic), `scripts/verify.sh` (scope, gitleaks), `scripts/prod-auth.mjs` (header, constants,
expected/target logic), `supabase/production/auth.json`, `.env.example`, `.gitignore`, `.gitattributes`, `.npmrc`,
`package-lock.json` (registries), `specs/4ca/threat-model.md` (T12, T13), `specs/4c/security-gate.md` (label actor).
`git grep` over the F and G files for the deny-list values, e-mail addresses, hosted URLs, GitHub owner paths and
20-letter project-ref shapes; `git ls-files -s` for modes and binaries.

Facts that shape this model (read 2026-12-04):

- `masterege96/automationtest` is **public**. The framework source, its task history and the owner values are
  already public there. The template's privacy protects only what the template adds (README, packaging) and the
  customer list, not the framework itself (decision D1).
- `masterege96/agent-team-framework`: private, template, empty, `allow_forking: true`.
- The F and G files hold the deny-list values in exactly 6 places today (`ORCHESTRATOR.md:72,118`,
  `package.json:2`, `package-lock.json:2,8`, `scripts/bootstrap-check.sh:194`, `supabase/config.toml:6`). No pilot
  project ref, production URL, personal e-mail or session link was found in F/G files; tests use example domains.
- Tracked modes are only `100644`/`100755`; no symlinks, no submodules. Binary files are all pilot (`public/*.svg`,
  `app/favicon.ico`).
- No `.gitleaks.toml` is tracked; gitleaks auto-loads one from the scanned directory if it exists.

**What this task protects.** Today the merge gate protects one repo (AutomationTest), whose `main` deploys to one
production. After 4i, **whatever lands on the template's `main` is copied into every new customer repo**, and each
customer runs it with their own Claude credentials, their own GitHub App key and their own Supabase production.
An unreviewed change on the template's `main` is therefore a supply-chain compromise of every later customer, and a
pilot value left in the template is either a leak (owner names, history) or a wrong trust anchor (a customer
pointing their gate or tooling at the pilot's App or project). The template repo has **no merge gate of its own**
(Q5), so its protection is only: what AutomationTest's gate already approved, plus how the template's `main` is
allowed to change.

Ratings: **High** = plausible and lets an unreviewed change reach customers, exposes a secret or key, or lets a
customer's gate pass when it shouldn't; **Medium** = needs a mistake by the person or customer plus a second
failure, or leaks non-secret identifying data; **Low** = fail closed (only blocks) or cosmetic.

---

## 1. Assets

| Asset | Who may access / change it |
|-------|----------------------------|
| A1. Template repo `main` (what customers copy) | Changes only through a PR whose tree is the export of a gated AutomationTest `main` commit, merged by the person (Q5). Nobody, agents included, pushes to it directly. |
| A2. Export inputs in AutomationTest: export script, classification (F/G/P/T), substitution list, deny list, T source files | Changed only by a PR in AutomationTest that passes `merge-gate` with the person's `framework-change-approved` label (AC-B3). |
| A3. Exported tree (an output dir) | Produced from git objects of a named commit; trusted only when produced from an AutomationTest `main` commit by main's export script. A tree from a PR head (CI) is evidence, never a publish input. |
| A4. Owner values and pilot data: deny-list values, pilot task history (`tasks/**`, `specs/**`), pilot production state (`supabase/production/auth.json` `expected`, sources), pilot App name/id, pilot project id | Stay in AutomationTest. Never in the template's files, file names or commit messages (except the publisher identity, D3). |
| A5. Customer secrets: their Claude credentials/API key, merge-gate App private key, Supabase tokens, drift DB URL | The customer only, in Claude / GitHub environment secrets. Never asked for, read, written or stored by any framework script; never in a repo file. |
| A6. Customer's merge approval: their App's `merge-gate` check, their branch protection pin, their `merge-gate` environment | The customer (admin) only. The template's job is to make the correct setup the only one that passes Phase 0. |
| A7. Workflow tokens in customer and template repos (`GITHUB_TOKEN` of `gate-run`, `ci`, `drift`) | Each job's declared permissions; the new private-repo fetch credential (4ic) is the `gate-run` job's read-only token, in one step only. |
| A8. Customer workstation (plugin, skills, self-checks, bootstrap script) | Runs framework code locally; must run nothing network-facing or automatic beyond what the customer invokes. |

No end-user data, route, UI, role model, payment, upload or AI feature is added.

## 2. Baseline rows

| # | Applies? | Control | Owner | Abuse test |
|---|----------|---------|-------|------------|
| 1, 2, 4-8, 10-12 | **N/A (confirmed)** | No route, UI, data model, price, payment, single-use item, user role, AI call, HTML rendering of user input or upload is added. The placeholder page (Q4) renders static text only. Row 11's CSP stays the project's job (the template keeps the baseline headers in `next.config.ts`). | - | - |
| 3 Key in the browser | **Yes** | Client-bundle scan still runs and passes in the exported tree with the placeholder app (AC-B11); Q4 default (a) kept, no "framework only" switch that turns the L27 FAIL off. | devops-cicd | AC-B11; F17 |
| 9 Login code guessing | **Yes** | `config.toml` auth baseline ships unchanged (`auth-config.test.ts`); `auth.json` target values unchanged; `expected` = documented hosted defaults (T16). | devops-cicd, security | `auth-config.test.ts`, `prod-auth.test.ts` (template pins); F16 |
| 13 Secrets in Git | **Yes, main row** | Export reads git objects only (no working tree), checks deny list + shape scan + gitleaks with a fixed config; fresh history; bootstrap never asks for, reads or writes secrets; customer App key only as environment secret, never repo-level. | devops-cicd, qa-test, the person | AC-B5 (+F3, F4), AC-C2, AC-C4, F12 |
| 14 Agents never write production | **Yes, indirectly** | Each customer's `merge-gate` guards their deploy path; the template must make a correct gate setup the only one that passes Phase 0 (T11-T14). | devops-cicd, the person, the customer | AC-A3 (+F11, F12), AC-G3 |
| Gate integrity (S14 family, 4ca/4cb) | **Yes** | 4ic fetch credential design (section 4, T8); protected export inputs (AC-B3); no merge gate in the template repo replaced by restricted updates + provenance (T15). | devops-cicd, qa-test, the person | AC-E1..E6, AC-G4 |
| Supply chain to customers | **Yes, main subject** | Section 4, T1-T7, T15, T17. | all | listed per finding |

## 3. Trust boundaries

```
 AutomationTest (public)                                 template repo (private)            customer repo (theirs)
 ------------------------                                ----------------------            ----------------------
 PR author (agents, forks) --[B1]--> PR head
   |  ci.yml + export CI job (pull_request, no secret) --[B2]--> exported tree in runner temp (evidence only)
   |  gate.yml (pull_request_target, main's code) judges; the person labels protected changes
   v
 main commit S (gated) --[B3]--> export by main's script, fresh clone, git objects only
                                    |  checks: classification, deny list, shape scan, gitleaks, tree id
                                    v
                               exported tree T(S) --[B4]--> release/template-<v> branch (pushed by git-release)
                                                               |  template CI: verify, db-check, secrets
                                                               |  provenance: HEAD^{tree} == tree id of T(S)
                                                               v
                                                          template main (only the person updates it) --[B5]-->
                                                                                  "Use this template" (GitHub copy)
                                                                                         |
                                                     customer runs bootstrap-new-project.sh --[B6]--> local files
                                                     customer creates App, envs, protection --[B7]--> GitHub settings
                                                     customer PRs: gate.yml pull_request_target, private fetch --[B8]
```

| Boundary | Untrusted side | Trusted side | Control |
|----------|----------------|--------------|---------|
| B1 PR -> AutomationTest CI | PR content (any GitHub user; repo is public) | runner with `contents: read`, no secret | `pull_request` only; no environment; no artifact (T6) |
| B2 export of a PR head | the PR's own export script and lists | nothing downstream | its tree is never published (T5) |
| B3 gated `main` -> export | AutomationTest working tree, untracked files, `.git/config`, attributes | git objects of commit S + main's export script | object-only reads, fixed config, fail closed (T1-T4) |
| B4 exported tree -> template repo | the push channel (Claude GitHub App write access) | the person's merge | restricted updates to `main`, provenance tree-id check (T15) |
| B5 template -> customer copy | everything in template `main` | customer's trust in the template | A1 controls; release notes / security notices (D5) |
| B6 customer input -> bootstrap | customer answers, `git remote` URL | repo files edited by the script | validation, literal writes, no network (T9, T10) |
| B7 customer settings | customer mistakes, free plan limits | the gate's assumptions (App pin, main-only envs, no bypass) | bootstrap-check FAILs any unsafe setup (T11-T14) |
| B8 customer PR -> gate-run | PR commits, refs, packfiles | gate-run's read-only token | credential only in the fetch step, never persisted (T8) |

## 4. Threats

### Leakage into the template (export, slices 4ia/4ib)

**T1. Working-tree and generated files exported (High).** The brief defines the export as "run in an AutomationTest
checkout at a named commit". A checkout holds untracked and ignored files: `.env.local`, `supabase/.temp/` (holds the
linked project ref after `supabase link`), `.next/` (can embed env values in built chunks), `tsconfig.tsbuildinfo`,
`node_modules/`, `test-results/`. A copy from the working tree also picks up uncommitted edits (an agent's local,
unreviewed change). Control: the export reads **only git objects** of the resolved commit (`git ls-tree -r -z`,
`git cat-file blob`), never the working tree or index, and never `git archive` (F1).

**T2. Git attribute and config side effects (Medium).** `git archive` applies `export-subst` (can expand
`$Format:%an <%ae>$` to the committer's name and e-mail) and `export-ignore` (silently drops files, breaking the
"F + G + T exactly" check's meaning). Checkout-based copies apply `eol`/`filter`/`textconv` from `.git/config` and
attributes, making output depend on the machine (breaks reproducibility, can run a configured filter program).
Control: F1 (object reads only, no filters).

**T3. Unusual tree entries (Medium).** A symlink (mode `120000`) in a future commit could point to `/home/...` or
`../`, and a gitlink (`160000`) to another repo; a classification or substitution entry could name `../x` or an
absolute path, and two sources could map to one output path (a T source overwriting an F file). Control: fail closed
on any mode other than `100644`/`100755`, any output path that is absolute, contains `..`, or is duplicated (F2).

**T4. Deny list is the only content stop, and it is narrow (High).** The deny list is six literal strings matched
case-insensitively. It misses: identifying values that are not on it (the pilot's Supabase project ref, production
URL, hosting project name, the person's real name or e-mail, Claude session links `claude.ai/code/session_...`),
split or encoded forms (`master` + `ege96`, URL-encoding, base64, zero-width or homoglyph characters), and binary
files. Adding the pilot's project ref or production URL to the deny list would **publish them** in AutomationTest,
which is public. Gitleaks finds key shapes, not owner values, and loads `.gitleaks.toml` from the scanned tree, so a
committed allowlist there can mute it. Controls (F3, F4): (a) a **shape scan** next to the deny list: fail on any
`[a-z]{20}` token not on a reviewed allowlist (project-ref shape), any `*.supabase.co` / `*.supabase.com` host other
than `api.supabase.com` and documented `<ref>` placeholders, any `*.vercel.app` host, any e-mail address outside
`example.com`, `example.test`, `example.invalid`, `test.local`, `email.com` placeholders and `noreply@anthropic.com`,
any `github.com/<owner>/` path outside a reviewed allowlist (`gitleaks/gitleaks`, `actions/*`, ...), any
`claude.ai/code/session` link; (b) values that must not become public in AutomationTest go in as **SHA-256 hashes**
compared against every token of the same shape in the tree; (c) gitleaks runs in directory mode over the exported
tree with the export's own fixed config (default rules, no allowlist from the tree); (d) any non-text file fails
unless it is on a reviewed allowlist with its blob hash (the placeholder page may need none).

**T5. A PR's tree published (High).** The AC-B10 CI job exports PR heads with the PR's own export script and lists;
a PR can weaken its own checks for that run (expected: it is the same trust as `verify`). The risk is only if that
tree, or any artifact of it, becomes a publish input. Control: publish exports are produced by main's export script
in a fresh clone of AutomationTest at a commit that `git merge-base --is-ancestor <S> origin/main` proves is on
`main`; nothing is downloaded from CI (F5, F6).

**T6. AutomationTest CI job as a new attack surface (Low).** It runs PR code (`npm ci`, Vitest, `supabase start`) like
`verify`. It must not get more than `verify`: no secret, no environment, `contents: read`, `pull_request` trigger
only. The brief's list of forbidden job names omits `gate`, which gate-check's S14-A also reserves (a job with that id
makes every PR changing the workflow FAIL the gate, a false FAIL, not a bypass). An uploaded artifact in a public repo
is downloadable by anyone and invites "publish from the artifact" (T5). F6.

**T7. Pilot production state and history in G files (Medium).** `supabase/production/auth.json` holds the pilot's
production `expected` values and `source` lines citing pilot runs; `package-lock.json` holds the pilot name twice;
comments cite pilot tasks (Q6). The values are not secrets and AutomationTest is public, so the leak is low; the
real harm is a customer tool comparing their production with **the pilot's** state (T16). Commit metadata is separate:
the template repo's commits carry the publisher's identity and the source sha, which a GitHub search maps back to
the public pilot (D3). Q6 comments are acceptable for the same reason (already public), provided they contain no
deny-list value (today true).

### The private-repo fetch in gate.yml (slice 4ic)

**T8. Fetch credential for `pull_request_target` in a private repo (High if done wrong).** Today `gate-run` checks out
`main` with `persist-credentials: false` and then runs `git fetch origin +refs/pull/<n>/head:refs/pr/head` with no
credential, which works only in public repos. Wrong fixes and why:

| Option | Verdict |
|--------|---------|
| `actions/checkout` of the PR ref, or `persist-credentials: true` | **Rejected.** Checks out PR files into the trusted workspace / leaves the token in `.git/config` for every later step, `gate-check.sh` included (which then runs `git` on PR data with a credential in reach). |
| App token (`GATE_APP_*`) for the fetch | **Rejected.** Puts the merge-gate key in the judge job; B4 forbids it, and the judge must hold no secret. |
| PAT or deploy key stored as a secret | **Rejected.** Long-lived, broader than one repo, a new secret per customer, and a repo-level secret is visible to every branch's workflows. |
| `http.extraheader` with `AUTHORIZATION: basic <base64>` | **Rejected as written.** The base64 form is not auto-masked by Actions, so any echo or trace prints a usable credential; `git config` writes it to disk unless only `-c`. |
| **The job's own `GITHUB_TOKEN` (already `contents: read`, `pull-requests: read`) handed to one `git fetch` through a one-shot, URL-scoped credential helper that reads it from an environment variable** | **Chosen.** No new secret, no environment, read-only, valid only for this repo and this job (expires at job end), auto-masked, never written to disk. |

Safe design (required, F8):

1. Only the step "Fetch PR head" gets the token, as `env: FETCH_TOKEN: ${{ github.token }}` (a name neither git nor
   gh reads by itself). No other step's `env:` gains it; the `Gate` step keeps no token.
2. The fetch is one command:
   `git -c credential.helper= -c "credential.$GITHUB_SERVER_URL.helper=!f() { test \"\$1\" = get || exit 0; echo username=x-access-token; echo \"password=\$FETCH_TOKEN\"; }; f" fetch --no-tags --no-recurse-submodules --no-write-fetch-head origin "+refs/pull/${PR}/head:refs/pr/head"`
   (exact quoting is devops-cicd's; the requirements are: the first `credential.helper=` clears any inherited helper;
   the helper is scoped to the server URL; the token value never appears on a command line, in a file, in base64, or
   in output; `GIT_TERMINAL_PROMPT=0`; no `GIT_TRACE*`, `GIT_CURL_VERBOSE` or `set -x` in the step).
3. `PR` and `HEAD_SHA` arrive through `env:`, never `${{ }}` in `run:`; `PR` is checked against `^[1-9][0-9]*$`
   before use; the existing "head moved" SHA pin stays.
4. A following step (no token) fails the job if `git config --show-origin --get-regexp '^(credential|http)\..*'`
   finds any credential helper or extraheader in the repo's config, and if `git config --get remote.origin.url`
   contains `@`.
5. One code path for public and private repos: no branch on `github.event.repository.private` or visibility (a
   visibility switch is a second path to test and a place for a fail-open bug).
6. What a PR can make the fetch do: nothing beyond sending a packfile for its own ref. The PR does not control the
   remote URL, host, refspec or PR number; submodules are not fetched; no hook runs on fetch; the 5-minute job
   timeout bounds a huge pack (fail closed). A git packfile parser bug is the residual (R3), unchanged from today.
7. Forks: `refs/pull/<n>/head` lives in the base repo, so the base token reads it; fork PRs keep failing protected
   changes (no push times). In private repos the README tells the customer to turn "Allow forking" off (D4).

**T9 (part of T8). Org-owned customer repos can never approve a protected change (Low, fail closed, but a pressure
to weaken).** The label counts only when its actor is a `User` whose login equals `github.repository_owner`. For an
organization repo the owner is the org, so no label ever counts and every protected-path PR fails forever. A customer
who hits this will look for a workaround (removing the label rule, or using a PAT as the org). Control: decision D2;
until decided, README states "personal-account repos only" and bootstrap-check prints a FAIL for org-owned repos
with that reason (F9).

### Bootstrap script (slice 4ib)

**T10. Input handling (Medium).** Answers end up in Markdown (`PROJECT_CONTEXT.md`), JSON (`package.json`,
`package-lock.json`) and TOML (`config.toml`). Risks: shell/sed injection (`$(...)`, `&`, `/`, `\` in a replacement);
JSON/TOML breakage or key injection (`"`, newline, `]`); second-order substitution (an answer containing another
placeholder token gets replaced later, or makes "no placeholder left" lie); a secret pasted into a free-text answer
and committed; the `git remote get-url origin` default containing a token (`https://user:ghp_...@github.com/...`) that
is then printed or written; a URL answer carrying credentials or tokens in userinfo or query; a `PROJECT_CONTEXT.md`
that is a symlink to a file outside the repo. Controls (F10): free text only ever goes into Markdown, as a literal
(replacement by a program that takes the value from the environment, not from an expression); JSON/TOML get only the
derived slug `^[a-z][a-z0-9-]{0,38}[a-z0-9]$`; answers containing the placeholder syntax are refused; single pass;
remote URL parsed to `owner/name` only, userinfo stripped and never printed (warn "your remote URL holds a credential:
remove it" without the value); URLs must be `https://<host>[/path]` with no userinfo, query or fragment; the secret
patterns are widened (F10 wording); writes go to temp files in the same directory then rename, all-or-nothing;
target files must be regular files inside the repo (no symlink).

**T11. Bootstrap doing remote or secret things (Low with AC-C4).** AC-C4's stubs cover `gh`, `curl`, `git push`. Also
needed: `wget`, `npm`, `npx`, `supabase`, `ssh`, `nc`, `git fetch`/`pull`/`clone`/`ls-remote`; and the script sources
no repo file and evaluates no answer (`eval`, `bash -c "$x"`, unquoted expansion). F10.

### Customer repo setup (Phase 0 for a new owner; slices 4ia/4ib README and bootstrap-check)

**T12. Customer's App key reachable by any branch (High).** Two ways: (a) GitHub **auto-creates** an environment the
first time a workflow job references it (`gate.yml` -> `merge-gate` on the first PR, `drift.yml` -> `production` on the
first nightly run). The auto-created environment allows **all branches**. A customer who then adds
`GATE_APP_PRIVATE_KEY` before setting "Selected branches: main" exposes the key to any workflow on any branch that a
writer (or agent) pushes, with no PR and no gate (an `on: push` workflow on a side branch). (b) On a free plan with a
private repo, environments are not available, and the customer stores the key as a **repository** (or organization)
secret, readable by every branch's workflows. Either gives "mint an App token, post `merge-gate: success` on any
PR". bootstrap-check checks the `merge-gate` environment's branch policy, but it does not check for `GATE_APP_*`
repository or organization secrets, and an unreadable environment only SKIPs (and the run still PASSes). F11, F12.

**T13. Customer pins `merge-gate` to the wrong App (High).** If the customer uses an App that agents also hold (for
example the Claude GitHub App, which has `checks: write` in many setups), or an App whose key they share, agents can
post the approval. bootstrap-check only compares the pinned id with `GATE_APP_ID`, and passes with "App id not
compared" when the variable is unreadable. A leftover pilot hint (app id 6043332) would at worst lock the customer
out (the pilot App is installable only on the pilot owner's account, 4ca P1), which 4ia removes anyway. F12.

**T14. Branch protection only partly checked (Medium).** bootstrap-check confirms that `required_pull_request_reviews`
and `required_status_checks` exist and pins `merge-gate`. It does not check "Do not allow bypassing" (admins
included; an agent acting with the owner's credentials is an admin), that `verify`, `db-check`, `secrets` are required
and come from GitHub Actions (15368), force-push/deletion off, or the repo's Actions settings (default workflow
token read-only; "Allow GitHub Actions to create and approve pull requests" off). For the pilot the person set these
by hand; a customer following a README has only bootstrap-check to tell them they got it right. F11.

**T20. Label added through the owner's own credentials (Medium, documented residual).** An agent working through a
user-to-server token (Claude acting as the customer) adds `framework-change-approved` as `User <owner>`, which counts
(`specs/4c/security-gate.md`, "Who can make the label count"). In the pilot this is a rule (AGENT_RULES 18a); for
customers it must be said plainly in the README, because their Claude setup may act as them. Note, no code fix in 4i.

### Template repo itself (slice 4id, Q5)

**T15. Unreviewed change on the template's `main` (High).** The template has no merge gate; required checks are
`verify`, `db-check`, `secrets` only (Q5), with 0 approvals. Once the Claude GitHub App has write access (the person's
step 1), any agent can push to `main` directly unless pushes are restricted, or open a PR with a hand-edited tree,
let CI go green and merge it itself (0 approvals; agents have write). "The person merges" is then a convention, not
a control. "Disable the gate workflow" changes nothing here: it is not a protection, and an Actions writer can
re-enable it. Additional paths: tags (Q9) created by agents on an unreviewed commit; a `release/*` branch merged with
"Include all branches" copies; the private repo needs a paid plan for any branch protection or ruleset (Q2 applies to
the template repo too). Controls (F13, F14): a ruleset (or classic protection) on the template's `main` that
**restricts updates to the person only** (bypass list: repository admin role; the Claude App is never admin and never
on a bypass list), requires a PR, blocks force-push and deletion, requires `verify`, `db-check`, `secrets`; a tag
ruleset restricting creation of `v*` / `template-*` tags to the same bypass list; and a **provenance check** the person
can run before merging: the PR head's tree id equals the tree id the export prints for commit S on AutomationTest
`main`. If the plan doesn't allow restricting updates, agents get no write access to the template repo (the person
pushes the release branch) (D6).

**T16. `auth.json` starting values (Medium).** The pilot's `expected` values describe the pilot's production after the
2b runs. In a customer project they make `prod-auth.mjs` report "REFUSED: production holds values nobody expected",
whose correct reaction is "don't edit auth.json to match". A customer stuck there will either edit `expected` to what
they see (fine only if recorded, harmful if done to silence a real difference) or loosen `ALLOWED_KEYS`. Targets that
the customer's Supabase plan can't reach (leaked-password protection, `password_hibp_enabled: true`, is a paid
Supabase feature as far as I know; devops-cicd confirms with source and date) push the same way. Control (F16): template
`expected` = a new hosted project's documented defaults, each `source` a public doc URL or "new project, read
<date>" (no pilot run), targets and `ALLOWED_KEYS` byte-identical to AutomationTest, and a README paragraph for the
first run: on REFUSED, record what production shows in a decision file by PR, never loosen `ALLOWED_KEYS` or a
target.

**T17. Plugin and skills run on customer machines (Medium, slice 4ie).** A Claude Code plugin can carry hooks, MCP
server definitions and commands, which run on the customer's workstation with their Claude credentials. The 4ie goal
needs only skills (Markdown) and self-check scripts the user calls. `.claude-plugin/**` is not a protected path today,
so a change to the plugin manifest would not need the person's label in AutomationTest. F15.

**T18. Lockfile and dependency sources (Low).** `package-lock.json` resolves 486 packages, all from
`registry.npmjs.org`. A G-file edit (Q4 dependency trim) regenerates it; a non-npm `resolved` URL or a missing
`integrity` would ship to every customer. Cheap check in the export: every `resolved` is
`https://registry.npmjs.org/...` and has `integrity` (F4).

**T19. Security fixes don't reach existing customers (Medium, process).** "Use this template" copies once. A later
framework security fix (for example a gate-check bypass) reaches only new customers. D5.

## 5. Findings (each is a required change to the brief unless marked "note")

- **F1 (T1, T2; "Definitions: Export" and "How the template is produced" 2).** Replace the Export definition with:
  "**Export:** a command that takes a commit id, resolves it with `git rev-parse --verify <id>^{commit}`, and writes a
  clean tree built **only from git objects of that commit** (`git ls-tree -r -z` and `git cat-file blob`): never the
  working tree, the index, untracked or ignored files, `git archive`, checkout filters or attributes. The
  classification, substitution list, deny list and T sources are read from the same commit. Output contains no `.git`
  of AutomationTest, no timestamp, host name, user name or absolute path." Add to AC-B2: "Negative control: an
  untracked `.env.local`, a file under `supabase/.temp/` and an uncommitted edit to an F file in the checkout are all
  absent from the exported tree, and a file with `$Format:%an$` is exported verbatim."
- **F2 (T3; AC-B1).** Append to AC-B1: "The export also exits non-zero and writes no tree when the commit has a tree
  entry with mode other than `100644`/`100755` (symlink, submodule), or when a classification, substitution or T
  entry names an absolute path, a path containing `..`, or an output path already produced by another entry. The
  output directory must not exist or be empty; on any failure it is removed. Exit codes and messages are in the
  devops-cicd contract; messages name the path, never a file's content."
- **F3 (T4; AC-B5).** Replace AC-B5 with: "Given the exported tree, When the export's checks run, Then (a) the deny
  list has 0 hits over contents and file names, case-insensitive, binary files included; (b) the shape scan has 0
  hits: `[a-z]{20}` tokens not on its reviewed allowlist, `*.supabase.co`/`*.supabase.com` hosts other than
  `api.supabase.com` and `<ref>` placeholders, `*.vercel.app` hosts, e-mail addresses outside the example/placeholder
  domains, `github.com/<owner>/` paths outside its allowlist, `claude.ai/code/session` links; (c) hashed deny entries
  (SHA-256 of values that must not be published in AutomationTest) match no token of the same shape; (d) `gitleaks`
  in directory mode over the tree with the export's own config (default rules, no allowlist, any `.gitleaks.toml` in
  the tree ignored) finds nothing; (e) no non-text file except those on a reviewed allowlist with their blob hash.
  Negative controls, each making the export exit non-zero: a planted `AutomationTest` in a comment, `Master Ege96`
  in mixed case in a file name, a planted fake key, a planted 20-letter ref, a planted `x@gmail.com`, a planted
  `.gitleaks.toml` with an allowlist that would mute the fake key." The allowlists and hashed entries are A2 files
  (protected, AC-B3).
- **F4 (T18; AC-B5).** Add: "(f) every `resolved` in the exported `package-lock.json` starts with
  `https://registry.npmjs.org/` and has an `integrity` field."
- **F5 (T5; "How the template is produced" 7 and AC-G1).** Add a new AC-G4: "**Provenance.** Given a release PR in
  the template repo, Then its head commit's tree id (`git rev-parse HEAD^{tree}`) equals the tree id printed by the
  export of the AutomationTest commit S named in the version file, where S passes
  `git merge-base --is-ancestor S origin/main` in a fresh clone of AutomationTest and the export ran from that clone
  with main's export script. Nothing used for publishing is downloaded from a CI run. git-release records S, the
  tree id and the ancestor check output in the PR body; the person re-runs the documented one-line check before
  merging." AC-B7 gains: "and the export prints the git tree id of the exported tree, the same on every run."
- **F6 (T6; AC-B10).** Replace the last sentence of AC-B10 with: "It is triggered by `pull_request` only (never
  `pull_request_target`, `workflow_run` or `push` of a non-main branch), declares `permissions: contents: read` at the
  workflow level, declares no `environment:`, references no secret, uploads no artifact, writes the exported tree
  under `$RUNNER_TEMP`, and its job id and name are none of `verify`, `db-check`, `secrets`, `merge-gate`, `gate`,
  `gate-run`, `gate-open`, `gate-report`."
- **F7 (T7, D3; AC-G1).** Replace "deny list 0 hits over all commits" with: "deny list and shape scan 0 hits over
  every commit's tree and message in the template repo; commit messages carry no `Claude-Session` or other session
  link; the author/committer identity is the publisher's GitHub identity (decision D3)."
- **F8 (T8; section E).** Replace AC-E2 and AC-E3 and add AC-E5, AC-E6:
  - "**AC-E2:** The fetch uses the `gate-run` job's own `GITHUB_TOKEN` (job permissions unchanged: `contents: read`,
    `pull-requests: read`); no new secret, variable or environment. Only the step 'Fetch PR head' receives it, through
    `env:` under a name git and gh don't read by themselves; git gets it from a credential helper given with `-c` on
    that one `git fetch` command, scoped to `$GITHUB_SERVER_URL`, preceded by `-c credential.helper=`; the token never
    appears in a command-line argument, a file, `.git/config`, base64 form or output. The fetch passes `--no-tags
    --no-recurse-submodules`; the step sets `GIT_TERMINAL_PROMPT=0` and no `GIT_TRACE*`/`GIT_CURL_VERBOSE`/`set -x`.
    `persist-credentials: false` stays; no PR code is checked out or run (the existing 4b/4c/4ca/4cb static tests
    still pass, updated only where the fetch step changes)."
  - "**AC-E3:** The fetch step has one code path for public and private repos: `gate.yml` contains no
    `repository.private` or `visibility` expression (static test), and a public-repo fixture/static test shows the
    same command."
  - "**AC-E5:** A step after the fetch, with no token, fails the job if the repo's git config holds any
    `credential.*` or `http.*extraheader` entry, or `remote.origin.url` contains `@`. Static tests: no step other than
    the fetch step has `github.token` or `secrets.*` in its `env:` in `gate-run` except the existing 'Read label time
    and push times' step; the `Gate` step has none; `PR` is matched against `^[1-9][0-9]*$` before use."
  - "**AC-E6 (live, in AC-G3):** in the person's private throwaway repo, a PR's `gate-run` log shows the fetch
    succeeding and contains no token, and `gate-check.sh` judges the PR."
- **F9 (T9; section E, README).** Add AC-E7: "For an organization-owned repo, `bootstrap-check.sh` prints a FAIL line
  'merge-gate label approval needs a personal-account repo (owner is an organization)' until decision D2 is made, and
  the README's Phase 0 step 1 says the same."
- **F10 (T10, T11; section C).** Changes:
  - AC-C2: widen the patterns to "at least `verify.sh`'s basic scan plus `ghp_`, `gho_`, `ghs_`, `ghu_`,
    `github_pat_`, `sb_secret_`, `sbp_`, `sk-ant-`, `sk_live_`, `sk-`, `AKIA`, `-----BEGIN`, `xox[abpr]-`, `AIza`, a JWT
    `eyJ...`, a URL with userinfo (`scheme://user:pass@`), any `postgres://`/`postgresql://` URL, a 20-lowercase-letter
    token (Supabase project ref), and any run of 32 or more characters with no space from `[A-Za-z0-9+/=_-]`".
  - AC-C3: add "Free-text answers are written only into `PROJECT_CONTEXT.md`; `package.json`, `package-lock.json` and
    `config.toml` receive only the slug, which matches `^[a-z][a-z0-9-]{0,38}[a-z0-9]$`. Replacement is a single pass;
    an answer containing the placeholder syntax is refused. All files are written all-or-nothing (temp file +
    rename); a failure leaves every file unchanged. A target that is not a regular file inside the repo (symlink,
    missing) stops the script with exit 1."
  - AC-C1: add "The `owner/name` default is parsed from `git remote get-url origin` (local only) as GitHub
    `owner/name`; userinfo is stripped and never printed or written; if the URL holds userinfo the script warns 'your
    git remote URL holds a credential: remove it' without the value. A URL answer must be `https://<host>[/<path>]`
    with no userinfo, query or fragment."
  - AC-C4: replace the test sentence with "Test: run with a `PATH` whose `gh`, `curl`, `wget`, `npm`, `npx`,
    `supabase`, `ssh`, `nc` stubs and a `git` wrapper record calls: 0 calls of the stubs, and `git` called only with
    `remote get-url`, `rev-parse`, `status` or `diff` (no `push`, `fetch`, `pull`, `clone`, `ls-remote`, `commit`).
    The script sources no repository file and uses no `eval`."
  - AC-C7: add "a value with `\r`, a NUL, U+2028/U+2029 or a bidi control character" to the refused list, and the
    negative control "an answer `{{PROJECT_SLUG}}` (or whatever placeholder syntax is chosen) is refused".
  - Q7: keep the default (in place); a `--target` mode is not added in 4ib (it would write outside the repo).
- **F11 (T12, T14; section A, new AC-A8).** Add: "**AC-A8 (bootstrap-check covers a customer's whole Phase 0):** with
  a stub `gh`, `bootstrap-check.sh` FAILs when (a) branch protection on `main` has `enforce_admins` off, allows
  force-pushes or deletions, or lacks any of `verify`, `db-check`, `secrets` with app id 15368; (b) the repo's default
  workflow token permission is not `read` or Actions may approve pull requests
  (`GET repos/{o}/{r}/actions/permissions/workflow`); (c) any repository secret or any organization secret visible to
  the repo (`GET repos/{o}/{r}/actions/organization-secrets`) is named `GATE_APP_*` or `SUPABASE_*`; (d) in full
  (non-offline) mode, the `merge-gate` environment, its branch policy, `GATE_APP_ID` or the `production` environment
  can't be read (today these SKIP and the run can still PASS). Each FAIL's fix names the README Phase 0 step. The
  pilot's own settings pass." (This changes bootstrap-check behaviour in AutomationTest too; the pilot is set up this
  way per ORCHESTRATOR 3a, so it should stay green; devops-cicd confirms before merge.)
- **F12 (T12, T13; AC-D1).** Add to the README checklist:
  - step 4: "The App is used for nothing else: not the Claude GitHub App, not any App an agent or another tool holds a
    key for. Its only permission is Checks read/write (+ Metadata read)."
  - step 5: "Create the environment and set 'Selected branches and tags: main' **before** adding the secret. GitHub
    creates an environment automatically the first time a workflow names it, with all branches allowed: if
    `merge-gate` or `production` already exists, fix its branches first. Never store `GATE_APP_PRIVATE_KEY` or any
    `SUPABASE_*` value as a repository or organization secret. On a free plan with a private repo there are no
    environments: stop here (Q2)."
  - step 7: "and in Settings > Actions > General: Workflow permissions 'Read repository contents', 'Allow GitHub Actions
    to create and approve pull requests' off; 'Allow forking' off for a private repo."
  - a new note after step 9: "If Claude (or any tool) acts with your GitHub identity, it can add
    `framework-change-approved` as you, and the gate counts it. Only you add that label; don't let an agent do it."
  - step 1: "Don't tick 'Include all branches'."
- **F13 (T15; Q5 default and "The person's steps").** Replace Q5's "The person disables the `gate` workflow in the
  template repo's Actions settings (no App there)." with: "The template repo's `main` is protected by a ruleset (or
  branch protection) the person sets before the first publish: restrict updates to the repository admin role only (the
  Claude GitHub App is never admin and never on a bypass list), require a pull request, required checks `verify`,
  `db-check`, `secrets` (GitHub Actions), block force pushes and deletion; a tag ruleset restricts creating and
  updating release tags to the same bypass list. The person merges a release PR only after the provenance check of
  AC-G4. Disabling the `gate` and `drift` workflows there is housekeeping, not a control. If the account's plan can't
  protect a private repo's `main`, agents get no write access to the template repo and the person pushes the release
  branch." Add to "The person's steps" 1: "Before granting access, set the ruleset above; give the Claude GitHub App
  write, never admin." Add AC-G5: "Given the template repo, Then `gh api repos/<template>/rules/branches/main` (read
  by git-release) shows the update restriction and required checks, and the Claude GitHub App is not a bypass actor;
  recorded in `tasks/4id/live-checks.md` before the first publish PR is opened."
- **F14 (T15; "How the template is produced" 1).** Append: "Any commit on the template's `main` whose tree doesn't
  match an AutomationTest export (AC-G4) is an incident: stop publishing, treat customers who copied since then as
  affected (D5)."
- **F15 (T17; section F).** Add AC-F5: "The plugin (`.claude-plugin/**`) ships skills only: `plugin.json` /
  `marketplace.json` declare no hooks, MCP servers or commands that run shell code (static test on the keys). Self-check
  scripts make no network call and write no file outside a temp dir (stub test as AC-C4). `.claude-plugin/**` is added
  to gate-check's protected paths in the 4ie PR (with its test) or the files live under an already protected path."
  And AC-B3: "Prefer placing the export script and lists under `scripts/` and the T sources under `templates/` (both
  already protected). If a new root such as `packaging/` is used, the same PR adds it to `PROTECTED_SPEC` in
  `scripts/gate-check.sh` and a test proves a change there without the label FAILs."
- **F16 (T16; G table row `supabase/production/auth.json`).** Replace "Made generic how" with: "devops-cicd with
  security: template `expected` = a new hosted project's defaults, each with `source` = a public doc URL or 'new
  project, read <date>' (no pilot run cited); `target` values, `managed` keys and `ALLOWED_KEYS` in `prod-auth.mjs`
  byte-identical to AutomationTest; each target that needs a paid Supabase plan is named in the README with its source
  and date. README: on 'REFUSED', record what production shows through a PR with a decision file; never loosen a
  target or `ALLOWED_KEYS` to make it pass." `prod-auth.test.ts` pins follow the template file (G table already says so).
- **F17 (Row 3; Q4).** Note: keep Q4 default (a). Option (b) needs a switch that disables the L27 bundle-scan FAIL;
  security would block it.
- **F18 (Security rows section).** Replace "Rows 1, 2, 4-8, 10-12: N/A (no app feature). Security confirms." with
  "Rows 1, 2, 4-8, 10-12: N/A (no app feature; confirmed in `specs/4i/threat-model.md` section 2). Applicable: 3, 9,
  13, 14, gate integrity, supply chain (findings F1-F16)."

## 6. The person decides or does differently

- **D1 (Q1 interplay).** AutomationTest is public, so the framework's source and history are public whatever the
  template's visibility. A private template hides only the packaging and who the customers are. Decide whether that
  matches the sale plan (making AutomationTest private would also need the 4ic fetch fix first, or its gate goes red).
- **D2 (org-owned customers).** Today an org-owned repo can never approve a protected change. Options: (a) 0.1.0 is for
  personal-account repos only (default, F9); (b) a later task adds a trusted approver list read by `gate-run` from a
  repository variable only admins can set (needs its own threat model).
- **D3 (identity in template history).** The template's commits will carry the publisher's identity (your login /
  noreply address) and the source sha, which maps to the public pilot. Accept, or publish with a neutral identity.
  Commit messages there should carry no Claude session links.
- **D4 (distribution).** A private template is used by adding customers as collaborators. Read collaborators see the
  template's PRs, Actions logs and branches, and can fork it while `allow_forking` is true (it is today). Decide the
  distribution channel before the first customer; turn forking off if collaborators are the channel.
- **D5 (security fixes after copy).** Decide how existing customers learn about a framework security fix (release
  notes with a "security" marker, an e-mail list, a GitHub advisory). Without it, a gate bypass fixed later stays open
  in every earlier copy.
- **D6 (plan).** Branch protection/rulesets and environments on private repos need a paid GitHub plan (Q2). This
  applies to the template repo too: without it, F13's restriction is impossible and agents must not get write access
  there.
- **Do differently in "The person's steps":** step 1 gains the ruleset before access (F13); step 2's "Disable the gate
  workflow" stays but is not relied on; before 4id, confirm the plan (D6).

## 7. Residuals (accepted unless the person decides otherwise)

- **R1.** Deny list + shape scan + gitleaks don't catch identifying text in an unexpected form (paraphrase, image text,
  a value split across lines). The fresh history and the provenance check limit where such text can come from: a
  reviewed AutomationTest commit.
- **R2.** Label added through the owner's own credentials counts (T20; existing 4c residual, now per customer).
- **R3.** A git packfile parser bug exploited by a PR's objects during the fetch (unchanged from today, now with a
  read-only, job-scoped token in the same process).
- **R4.** The template's protection rests on the person's account (ruleset bypass = admin). A compromised admin
  account can publish to customers; 2FA on that account is assumed.
- **R5.** Customers who skip bootstrap-check or ignore its FAILs run without a working gate; the framework can't
  enforce its own setup.
- **R6.** Q6 task citations in comments point into the public pilot's history (no secrets; accepted).

## 8. Abuse tests qa-test writes (from the findings)

| Test | Finding |
|------|---------|
| Export ignores untracked `.env.local`, `supabase/.temp/project-ref`, an uncommitted F edit; `$Format:%an$` stays verbatim | F1 |
| Export fails and leaves no dir on: symlink, gitlink, `../` entry, absolute entry, duplicate output path | F2 |
| Export fails on each planted value: deny value in a comment, deny value in a file name (mixed case), fake key, 20-letter ref, personal e-mail, `*.supabase.co` host, session link, muting `.gitleaks.toml`, unlisted binary, non-npm `resolved` | F3, F4 |
| Two exports of one commit: `diff -r` empty, same printed tree id | F5 (AC-B7) |
| Static: AC-B10 job trigger, permissions, no environment/secret/artifact, job names | F6 |
| Static: gate.yml fetch step token only in that step, helper form, no `extraheader`, no `set -x`/`GIT_TRACE`, no visibility branch, `Gate` step without token, `PR` regex check, post-fetch config check | F8 |
| Fixture: a private-style remote requiring auth (local `git http-backend` or a stub) fetches with the helper and leaves no credential in `.git/config` | F8 |
| Bootstrap: each secret pattern refused without echo; `$(touch x)`, `a/b&c`, `"`, `]`, newline, CR, NUL, bidi chars; placeholder-in-answer; remote URL with userinfo (value never printed); URL with query/userinfo; symlinked `PROJECT_CONTEXT.md`; failure mid-write leaves all files unchanged; stub recorder shows 0 network calls | F10 |
| bootstrap-check stub `gh`: enforce_admins off; missing `verify`/`db-check`/`secrets` or wrong source; workflow token write; Actions may approve PRs; repo secret `GATE_APP_PRIVATE_KEY`; org secret `SUPABASE_X`; unreadable `merge-gate` env in full mode; org-owned repo | F9, F11 |
| Static: plugin manifests have no hooks/MCP/commands; self-checks make no network call | F15 |
| Template `auth.json`: targets and `ALLOWED_KEYS` equal AutomationTest's; no `source` cites a pilot run | F16 |
| Live (person, AC-G3/E6/G5): private throwaway repo gate passes; log has no token; template ruleset read back | F8, F13 |

## 9. Done when (design)

Every applicable row in section 2 has a control, an owner and an abuse test. The brief is safe to build when F1-F16
and F18 are in the brief (or in the 4ia-4ie sub-briefs that copy its ACs), and D6 is answered before 4id. Security
re-reads the 4ic diff against section 4 T8 at its gate.

## 10. Brief re-read after the fold-in and the "template repo public" decision (2026-12-04)

Brief re-read: CHANGES NEEDED

Read: `tasks/4i/TASK_BRIEF.md` at `cacd050` (all) and `tasks/decisions/2026-12-04-4i-template-public.md`. F1-F18,
D1-D6 and R1-R6 are folded in faithfully (checked AC by AC against section 5). What remains comes from the public
decision and from one live check that can't be done on the person's plan.

### What the public decision changes in this model

- **D1:** moot, as the brief says. **D6:** answered. **F13/AC-G5:** unchanged and now possible without a paid plan.
- **D4 / forking / read collaborators:** a public repo is always forkable and its PRs, branches and Actions logs are
  world-readable. Nothing secret is in them (no environment, no secret in the template repo; CI uses only the local
  stack's fixed demo keys, masked). The provenance data in release PR bodies (source sha, tree id) is public, which is
  fine (D3 already accepts the sha).
- **Outsiders can open PRs to the template repo.** `ci.yml` runs on them with a read-only token and no secret (safe).
  `gate.yml` (`pull_request_target`) would also run on them: `gate-run` is read-only, but `gate-open`/`gate-report`
  name `environment: merge-gate`, and GitHub auto-creates that environment with all branches allowed (T12). Same for
  `drift.yml` -> `production` on its nightly run. Not a path to `main` (rulesets + provenance hold), but it leaves
  unprotected environments in the repo that customers copy from and invites a later "add the secret there" mistake.
  So disabling `gate` and `drift` in the template repo moves from housekeeping to a step **before** the switch (G2).
- **New residual R7 (look-alike templates).** Anyone can fork the public template, change it and offer the fork. The
  gate in a customer's copy protects only changes after the copy. Customers should copy only from the canonical repo;
  the version file's source sha lets anyone compare against the public AutomationTest. Accepted; README sentence (G4).
- **Window before the rulesets.** The Claude GitHub App already has access to the still-private, unprotected repo
  (since 12:11Z). "Agents push nothing until the rulesets exist" is a rule, not a control. Anything pushed in that
  window (a branch, a tag, a webhook, a deploy key) would become public and could outlive the rulesets. AC-G5 should
  prove the repo is still empty before the first publish (G3).
- **The live proof of the private-repo fetch (AC-E6 inside AC-G3) assumes a private throwaway repo with the full
  gate set up.** The person chose "public" instead of a paid plan, so a private throwaway repo can't have branch
  protection or environments, so bootstrap-check can't PASS there and the App jobs can't run. The fetch itself needs
  neither: `gate-run` uses only the job's `GITHUB_TOKEN` and runs in a free private repo. The check must be split (G1).
- R1-R6 unchanged. R4 now matters more (the account behind a public supply chain); 2FA stays assumed.

### Gaps and the exact wording the brief needs

- **G1 (AC-G3 and AC-E6).** Replace AC-G3 with: "**AC-G3:** (a) Given a **public** throwaway repo made from the
  template by the person, When the README checklist is followed, Then `bootstrap-check.sh` ends `PASS` and a throwaway
  PR gets the App `merge-gate` check. (b) Given a **private** throwaway repo made from the template (a free plan is
  enough), When a PR is opened, Then the `gate-run` job's log shows the PR-head fetch succeeding, contains no token,
  and shows `gate-check.sh` judging the PR (PASS or FAIL); `gate-open`/`gate-report` and bootstrap-check are not part of
  (b). Results recorded in `tasks/4id/live-checks.md`." Replace AC-E6's text with: "**AC-E6 (F8; live, AC-G3 (b)):**
  In a private throwaway repo, a PR's `gate-run` log shows the fetch succeeding and contains no token, and
  `gate-check.sh` judges the PR." Add residual "**R8:** a private customer copy with a paid plan is never proven end to
  end by us: the fetch is proven in a private repo (AC-G3 b), the App check in a public one (AC-G3 a)."
- **G2 ("The person's steps" 1 and Q5).** In step 1, replace "switch the repo to **public** (Q1/D6, decided
  2026-12-04), then set" with: "first, while it is still private: Actions > disable the `gate` and `drift` workflows;
  Settings > Actions > General: Workflow permissions 'Read repository contents', 'Allow GitHub Actions to create and
  approve pull requests' off, fork pull request workflows 'Require approval for all external contributors'; Settings >
  Environments: none exist (delete any). Then switch the repo to **public** (Q1/D6, decided 2026-12-04), then set".
  In Q5, replace "Disabling the `gate` and `drift` workflows there is housekeeping, not a control." with: "Disabling
  the `gate` and `drift` workflows there is done before the repo goes public (it stops outsider PRs and the nightly
  run from auto-creating unprotected `merge-gate` / `production` environments); it is hygiene, not the control for
  `main`." In step 2, drop "Disabling the `gate` and `drift` workflows there is housekeeping only (Q5)."
- **G3 (AC-G5).** Append to AC-G5: "Before the first publish PR, the repo is shown to be as the person left it: public,
  no branch other than an empty default (or none), no tags, no environments, no Actions secrets or variables, no deploy
  keys, no webhooks (`gh api` reads of `repos/<template>`, `/branches`, `/tags`, `/environments`, `/actions/secrets`,
  `/actions/variables`, `/keys`, `/hooks`; the person reads those git-release can't). Anything else found stops 4id and
  goes to security."
- **G4 (AC-B8, README).** Append to AC-B8: "and a 'Where to copy from' line: copy only from the canonical template
  repo; the version file names the source commit, so a copy can be compared with the source (R7)."
- **G5 (Security rows, residuals).** Append to the residuals bullet: "R7 look-alike forks of the public template; R8
  private customer copies proven only in parts (AC-G3)." In "Gate integrity", replace "(AC-E1-E4)" with "(AC-E1-E7)".
- **Note (not security):** the Orchestrator handoff line "ask the person for the Claude GitHub App access to
  `agent-team-framework` before 4id" is stale (access exists since 12:11Z); product-spec may drop it.

## 11. Re-check of G1-G5 in the brief (2026-12-04, brief at `550419f`)

Brief re-read: OK

Checked only the lines changed for G1-G5 (`git diff 5edab92 550419f -- tasks/4i/TASK_BRIEF.md`) against section 10:
G1 (AC-G3 split into public (a) and private (b), AC-E6 points to (b), R8), G2 (the person's step 1 settings before the
switch to public, Q5 wording, step 2 sentence dropped), G3 (AC-G5 empty-repo check), G4 (AC-B8 "Where to copy from",
R7), G5 (residuals R7, R8; "AC-E1-E7") all match the required wording. No further brief change needed.

Note (not a gap): the "fork pull request workflows: Require approval for all external contributors" option may only
appear once the repo is public. If it isn't shown while private, the person sets it right after the switch, before
setting the rulesets; nothing is pushed in between, so the order is still safe.
