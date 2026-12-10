#!/usr/bin/env bash
# gate-check.sh: required CI check that replaces GitHub's "1 approving review"
# for single-account repos. A PR can only merge when the task's gate files say so.
#
# Terms (MB = git merge-base <base> <head>; no merge-base is a FAIL):
#   code path: every path except specs/<id>/security-gate.md, specs/<id>/review.md,
#     specs/<id>/post-deploy.md and tasks/**; but tasks/decisions.md and
#     tasks/decisions/** ARE code paths.
#   net change at commit X: git diff <merge-base(base, X)> X on the given paths, i.e.
#     what the branch changes compared with main at X. Changes main brought in through
#     a catch-up merge are not part of it; a conflict resolution or any other edit made
#     inside a merge commit is.
#   protected paths: .github/**, scripts/**, rules/**, roles/**, templates/**,
#     ORCHESTRATOR.md, AGENTS.md, .gitleaks.toml, package.json, package-lock.json,
#     supabase/config.toml, .claude-plugin/**.
#
# Passes only if, for the task named by the branch (<type>/<id>-<name>):
#   the FIRST non-empty line of specs/<id>/security-gate.md is "Result: PASS"
#   the FIRST non-empty line of specs/<id>/review.md         is "Result: APPROVE"
#   each gate file is fresh: its last commit (gate commit G) is in MB..HEAD (also for a
#     tasks-only PR), G's net code change equals its first parent's (G changes no code
#     itself), and the net code change at G equals the net code change at HEAD (no code
#     changed after the gate; a clean catch-up merge of main doesn't make it stale).
#     If equality can't be shown, the gate is stale (fail safe).
#   if the PR's net change (MB..HEAD) touches a protected path: the person's
#     framework-change-approved label is on the PR AND was applied (GitHub server time)
#     after GitHub received the push that brought the branch's net protected change to
#     its current value (rule below). Commit author/committer dates are never used.
#
# Label inputs (environment; set by gate.yml from the GitHub API, by tests directly;
# read only when protected paths changed; anything missing or malformed is a FAIL):
#   FRAMEWORK_CHANGE_APPROVED=1    the label is on the PR now
#   FRAMEWORK_LABEL_TIME           time of the most recent 'labeled' event for the label,
#                                  exactly YYYY-MM-DDTHH:MM:SSZ (UTC). gate.yml counts only
#                                  events by the repository owner with actor type User, and
#                                  none if an 'unlabeled' event is as late or later (task 4c)
#   PR_HEAD_PUSHES                one line per push GitHub recorded on the PR's head
#                                  branch: "<YYYY-MM-DDTHH:MM:SSZ> <40-hex tip sha after
#                                  the push>", any order; must include HEAD's sha
# Push time (task 4b, F1 fix): a push is "same" when its tip is a commit git knows AND
# the net protected change at that tip equals the net protected change at HEAD; every
# other push (different content, unknown tip such as 000... or a force-pushed-away
# commit, net change not computable) is "different". D = time of the latest different
# push. Push time = time of the earliest same push strictly later than D (the earliest
# same push if there is no different one); none -> FAIL. The label must be strictly
# later than the push time. So every push from the last one before the label onwards
# had exactly the protected change that merges. Whether a tip "contains" some commit
# doesn't matter: a later revert, a reset or an "ours" merge that brings old content
# back is a different push. Order within one second is unknown, so a same push in the
# same second as D doesn't count.
#
# Current-state inputs (task 4c, F2 and retarget; environment, set by gate.yml from read-only
# GitHub API calls made when the run starts, so a re-run never re-uses an old event payload).
# UNSET = not checked (fixtures, local runs, exactly the 4b behaviour); SET, even to "", = used:
#   PR_CURRENT_LABELS   the PR's labels now, one name per line (all pages). The label above counts
#                       as on only if FRAMEWORK_CHANGE_APPROVED=1 AND a line is exactly
#                       framework-change-approved (so un-labeling, then re-running an old
#                       'labeled' run, FAILs).
#   PR_CURRENT_BASE     the PR's base branch now; anything but exactly "main" is a FAIL (checked on
#                       every run, protected paths or not).
#
# merge-gate spoofing (task 4c, S14 stopgap; always checked, label or not):
#   Workflow files at the head = every blob of the HEAD COMMIT's tree (git ls-tree, git cat-file;
#   never the working tree, never checked out or run) under .github/workflows/, nested directories
#   included, named *.yml / *.yaml (any case). Changed = not at the base, or a different blob id.
#   Reserved name = merge-gate or gate, case-insensitive, trimmed, quotes removed.
#   Exempt gate file = exactly .github/workflows/gate.yml when (a) its blob equals the base's, or
#   (b) it changed but pull_request_target is its only trigger (then the head's copy can't run for
#   this PR; the protected-path label rule still applies to it). Under (b) only B2 and B3 apply.
#   S14-A (every workflow file but the exempt gate file): no job id or job name: is a reserved
#     name; a job name: containing ${{ fails whatever it evaluates to.
#   B1 (changed files): the text merge-gate appears nowhere (case-insensitive).
#   B2 (changed files): no workflow- or job-level permissions grant write-all or write on checks,
#     statuses (post a check run / commit status), issues, pull-requests (add the person's label),
#     actions (re-run the gate) or security-events (upload results shown as a check). These token
#     write scopes are how a workflow without stored secrets changes the gate's result or inputs.
#     Drift exception (task 4ea; decision tasks/decisions/2026-11-27-4ea-drift-issues-write-exception.md):
#     no B2 FAIL, one PASS line instead, only when the path is exactly .github/workflows/drift.yml
#     (no other path or case, not .yaml), the file's only B2 write grant is a single issues: write
#     (workflow or job level; any other scope, write-all or a second grant -> FAIL), and every trigger
#     in on: is schedule, workflow_dispatch or check_run (read as a scalar, a one-line flow sequence
#     or block-mapping keys; anything else, push included, a flow mapping, a block sequence, an empty
#     or missing on: -> no exception). Safe because the gate counts the label only from the owner's
#     User 'labeled' events (a bot label never counts) and these triggers never run PR code. Residual:
#     a writer can workflow_dispatch a branch's copy (writers can push anyway). B1, B3, S14-A still apply.
#   B3 (changed files): permissions: at the workflow level, or on every job (else the repo default
#     applies, which may include checks/statuses write).
#   B4 (changed files, task 4ca): the GitHub App that posts the merge-gate check stays in gate.yml. FAIL
#     when the file contains GATE_APP_ (the App's variable/secret names) or create-github-app-token (the
#     App token action), case-insensitive, or a job's environment: (scalar, flow mapping, or block
#     mapping name:) is merge-gate (case-insensitive) or contains ${{ }}, or can't be decoded.
#   Fail closed: the reader is a strict line-based subset of YAML (block mappings/sequences
#   indented with spaces, plain keys, one-line plain/quoted/flow values, block scalars without an
#   indentation indicator, comments, one leading ---, a leading BOM, CRLF). Anything else (anchors,
#   aliases, tags, merge keys, ? keys, quoted keys, tabs, multi-line plain/quoted/flow values, a
#   second document, directives, invalid UTF-8, control characters, a lone CR, duplicate top-level,
#   job-id or job-level keys, a job name it can't decode; symlinks or submodules under .github)
#   FAILs as "can't be read safely". A false FAIL is accepted; a PASS for a reserved job is not.
#
# Residuals (not visible to main's gate). Task 4ca (planned as 4c-app) adds a GitHub App check named
# merge-gate posted by gate.yml's gate-open/gate-report jobs. The first three are CLOSED only once the
# person has switched the required check's source to that App (P5 in tasks/4ca/TASK_BRIEF.md); until
# then they stay open exactly as in task 4c. Since task 4cb no GitHub Actions job posts a check named
# merge-gate (the judge job is gate-run), so a rollback to GitHub Actions (4ca's P6) no longer brings
# back the 4c state: re-pinning merge-gate to GitHub Actions locks main (no PR can merge). The rollback
# is step P6b of tasks/4cb/TASK_BRIEF.md:
#   - a green merge-gate produced by ANOTHER base branch's gate.yml: a PR opened against a side
#     branch (whose gate.yml may always pass), then retargeted to main, then that old run re-run.
#     The re-run judges with the side branch's copy, so main's checks here never execute.
#     Since 2025-12-08 GitHub runs pull_request_target from the DEFAULT branch's workflow file for any
#     base and checks environment rules against the default branch (changelog 2025-11-07, "Actions
#     pull_request_target and environment branch protections changes"), so a side branch's gate.yml
#     no longer runs at all for new runs; task 4ca AC32 records it live. The App pin closes it either way
#     (no copy but main's can mint the App token).
#   - a check run or commit status named merge-gate posted onto the PR's head SHA by a workflow
#     that is not at the head: on another branch (a different PR or push), or from an EARLIER push
#     of this same branch (a run still going, jobs last up to 6 h, or re-run later) whose token had
#     checks/statuses write. If that file is gone again at the head, the net protected change can
#     be empty, so not even the label is needed. (Closed by the pin: GITHUB_TOKEN posts as GitHub
#     Actions, never as the App.)
#   - re-runs of gate runs created before a change to gate.yml / gate-check.sh: a re-run executes
#     the workflow and this script from the main commit the ORIGINAL run used, so runs from before
#     task 4c merged keep the 4b logic (payload labels, no spoof check, no base read). After merge
#     every open PR needs a fresh gate run (a new push or label event), and the AC29 check uses only
#     runs created after merge. (Closed by the pin: runs from before task 4ca post no App check.)
#   - pull_request workflows run on the merge ref (refs/pull/N/merge: main's files plus the PR's),
#     not the head tree. Safe while main's own workflows grant no checks/statuses (B2) write; a
#     future main workflow with those scopes could combine with an unflagged step at the head.
#   - workflows at the head that post a check with a stored secret other than GITHUB_TOKEN (Q5;
#     the repo has none; the label review covers it).
#   - anything done through the person's own account (a label or status set with their login):
#     the gate can tell a workflow's bot from the owner, not the owner from an agent using the
#     same account (AGENT_RULES 18a).
# New residuals of task 4ca (tasks/4ca/TASK_BRIEF.md AC21-AC23; specs/4ca/threat-model.md R1-R6; the
# wording is confirmed by security at the gate):
#   - R1 (AC21) stale green on the same head: when the App token can't be minted (key revoked, App
#     suspended or uninstalled, outage), a run can't replace the App check already on that head, so an
#     earlier green App check still counts after a later label removal or retarget; the gate run is red.
#     Whoever merges follows the merge rule P9 (latest gate run for the head completed and green).
#   - R2 (AC22) who else can post an App check: any workflow on main declaring environment: merge-gate
#     (push, schedule, workflow_dispatch on main; pull_request_target is limited to gate.yml by the
#     repo's Actions policy, task 4ed), anyone holding the private key or a live token (<= 1 h), the
#     person's account (App settings, environment secret/variable/branch rule) and any agent or tool
#     using its credentials, repo admins widening the environment's branch rule. B4 reads only files
#     under .github/workflows/ of this repository, so a job that calls a reusable workflow from another
#     repository (uses: owner/repo/.github/workflows/x.yml@ref) declaring environment: merge-gate is not
#     seen by B4 (task 4cb AC19); the control is the environment's main-only branch rule (4ca AC34, live)
#     plus the gate and the label for any change on main.
#   - R3 bootstrap-check.sh (not run in CI) is the only automatic detector of an un-pin.
#   - R4 (widened by security, specs/4ca/security-gate.md section 8; task 4cb AC15) the fail-closed order
#     (equal, pending or malformed keys of another App check) can turn a correct PASS into failure after
#     a race. An App merge-gate check left "pending" that no run will ever complete made every later run
#     on that head report "another run is still open", fail closed until a new push gave a new head (a
#     label toggle or "Re-run all jobs" does not clear it). Causes: (a) the report job can't mint a token
#     or PATCH after the open job posted; (b) the open job is cancelled after its POST but before it
#     writes check_id, so its report job creates and completes a second check (seen live, 4ca AC33), or
#     the cancelled run's report steps don't run; (c) the report job's GET of its own open check fails
#     transiently, so it creates a second check and leaves its own open check pending. Also (d): an
#     older run cancelled before its read whose report job starts late gets a failure key later than a
#     newer run's read, so the newer PASS reports "superseded by a newer run".
#     What task 4cb cures: causes (b) and (c), where the run attempt's verdict is on the head as a
#     Sibling (a completed App check of the same run id and attempt with a time key; for (c) the other
#     run's report also completed a second check) and the runs lookup shows that run of main's gate.yml
#     (pull_request_target) has finished: its pending check is then ignored, never changed. A run's own
#     leftover (cause (c) in the same run) is skipped and marked failure ("replaced by check <id>").
#     Still residual (R4' in specs/4cb/threat-model.md): cause (a), a pending check whose run attempt
#     never completed any App check; a pending check whose run is still running or can't be looked up;
#     cause (d). All fail closed; the cure for all: the next event, or a new push (an empty commit, which
#     changes no net code and needs no re-label).
#   - R5 before the person's switch (P5) nothing in task 4ca protects main (the App check is informational).
#   - R6 a fork PR from a branch named main under older GitHub environment-rule behaviour; fork
#     pull_request runs get no secrets, so no key exposure.
#
# Usage: scripts/gate-check.sh [--base <branch>] [--head <sha>] [--branch <name>]
#        scripts/gate-check.sh --workspace <dir> --app <dir> --pr <number>     (workspace mode, task 6a-2)
#
# Workspace mode (a customer's app repo and its workspace repo; threat model specs/6a W2, W4, W5). The three flags go
# together, each once; --base/--head/--branch are refused there (exit 2). Both dirs are checked by
# scripts/lib/workspace.sh (W4.2, W4.3). Passes only if:
#   - this checkout's HEAD is its origin/main, with no change and no untracked file under scripts/ (W2.6);
#   - `gh api repos/<app: line of the workspace>/pulls/<number>` answers (any gh error, non-JSON or missing field is a
#     FAIL, W2.7) with that number, state open, base repo = the app: repo, head repo = base repo (no fork);
#   - the head and base commits are in the app clone (never fetched here), the PR's branch is <type>/<id>-<name> with
#     <id> matching ^[0-9]+[a-z0-9]*$;
#   - specs/<id>/security-gate.md (Result: PASS) and specs/<id>/review.md (Result: APPROVE), read from the workspace's
#     refs/heads/main with git cat-file only (a symlink, another branch or the working tree never counts), each begin:
#         Result: PASS                    line 1 (or **Result:** PASS, as in single-repo mode)
#         App-Repo: <owner>/<repo>        = the workspace's app: line (case-insensitive)
#         PR: <number>                    = --pr
#         Head: <40 hex>                  = the PR's head.sha from the API (case-insensitive, never abbreviated)
#         Workspace: <customer>           = the workspace's customer: line
#         <blank line>, then free text
#     The four fields come in any order on lines 2.., each exactly once, as "<Field>: <value>" (one space); an unknown
#     or repeated field, a missing one, or one of the four field names starting a line after the blank line FAILs.
#     Commit dates are never read: a gate is bound to the head commit, not to when it was written (W2.1);
#   - no workflow of the head tree's .github/workflows can report merge-gate: the S14-A and B1-B4 checks below run on
#     every file, with no exempt gate.yml and no drift.yml exception (W2.8);
#   - scripts/leak-check.mjs PASSes on <merge-base of the API's base.sha and head.sha>..<head.sha>, with the PR's
#     branch, its title and body from the API (--pr-text) and the workspace's deny.txt from main (required), within
#     LEAK_CHECK_TIMEOUT seconds (default 600; no result in time is a FAIL) (W2.9);
#   - a second API read, after every other check, reports the same head (W2.2).
# The label, push-time and current-state inputs (FRAMEWORK_*, PR_*) and GITHUB_* are not read in workspace mode, and
# every git call goes to the app clone with the safe options of scripts/lib/workspace.sh (W1.9, W4.5). Exit 2 on a
# usage or setup error, 1 on any FAIL.
#
# In CI this runs from a pull_request_target workflow: the script and workflow
# come from main, and the PR's commit is only READ with git (never checked out
# or executed). So a PR can't edit the gate that judges it.

set -uo pipefail
export LC_ALL=C  # byte order for sort and [[ < > ]], ASCII ranges in regexes, on any machine
BASE="origin/main"; HEAD_REF="HEAD"; BRANCH_ARG=""
# >>> 6a-2 workspace mode: everything up to the matching <<< line, and each line ending in "# 6a-2 workspace mode",
# is workspace mode only. No single-repo line is changed (pilot-history-gate.test.ts AC13/AC19 removes exactly these).
OLD_N=0; WS_N=0; APP_N=0; PR_N=0; WS_ARG=""; APP_ARG=""; PR_ARG=""
# Round 3: workspace flags count only in flag positions (a copy of the arguments, read in pairs like the loop below), so
# a value such as `--branch --pr` leaves single-repo mode and its arguments as they were.
WS_ARGV=("$@"); WS_ANY=0; WS_I=0
while [ $WS_I -lt ${#WS_ARGV[@]} ]; do
  case "${WS_ARGV[$WS_I]}" in --workspace|--app|--pr) WS_ANY=1 ;; esac; WS_I=$((WS_I + 2))
done
case $WS_ANY in
  1)
    while [ $# -gt 0 ]; do
      [ -n "${2:-}" ] || { echo "gate-check: FAIL $1 needs a value"; exit 2; }
      case "$1" in
        --base|--head|--branch) OLD_N=1 ;;
        --workspace) WS_ARG="$2"; WS_N=$((WS_N + 1)) ;; --app) APP_ARG="$2"; APP_N=$((APP_N + 1)) ;;
        --pr) PR_ARG="$2"; PR_N=$((PR_N + 1)) ;;
        *) echo "gate-check: FAIL unknown argument $1"; exit 2 ;;
      esac; shift 2
    done ;;
esac
# ---------- Workspace mode (task 6a-2, AC4; threat model specs/6a W2.1-W2.9, W4, W5; W2.10 from 6d-1b) ----------
# Every git call goes to the app clone with the safe options of scripts/lib/workspace.sh (W1.9, W4.5); no env input
# (FRAMEWORK_*, PR_*, GITHUB_*) is read. The PR comes from `gh api repos/<app: line>/pulls/<n>`, never from the gate
# file or the environment.
ws_end() { echo "gate-check: FAIL"; exit 1; }
ws_bad() { echo "  FAIL  $1"; FAIL=1; }
# ws_pr <k>: reads the PR (call k) into PR_* and, for k=1, the title and body into $WS_T/pr-text. Any trouble FAILs (W2.7).
ws_pr() {
  local j="$WS_T/pr$1.json" rc out gt
  # Round 2, security S4: the API read has a time limit too (GH_API_TIMEOUT seconds, 1-3600, default 60).
  if ! gt=$(ws_secs "${GH_API_TIMEOUT:-60}"); then ws_bad "GH_API_TIMEOUT is not a number of seconds from 1 to 3600"; return 1; fi
  (unset GH_HOST GH_REPO GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN; export GH_PROMPT_DISABLED=1 GH_NO_UPDATE_NOTIFIER=1
    ws_timeout "$gt" "$WS_T/gh$1.err" ws_to_file "$j" gh api "repos/$WS_APP_REPO/pulls/$PR_ARG"); rc=$?
  if [ $rc = 124 ]; then ws_bad "no answer from GitHub within $gt s"; return 1; fi
  if [ $rc != 0 ]; then ws_bad "could not read the PR from GitHub (gh exit $rc)"; return 1; fi
  out=$(ws_pr_fields "$j" "$WS_T/pr-text$1") || { ws_bad "could not read the PR's answer (the parser failed)"; return 1; }
  { IFS= read -r PR_OK; IFS= read -r PR_NUM; IFS= read -r PR_STATE; IFS= read -r PR_BASE_REPO; IFS= read -r PR_HEAD_REPO
    IFS= read -r PR_HEAD; IFS= read -r PR_BASE; IFS= read -r PR_REF; } <<< "$out"
  if [ "$PR_OK" != OK ]; then ws_bad "GitHub's PR answer can't be used (${out#ERR })"; return 1; fi
  local lc_app lc_base lc_head
  lc_app=$(printf '%s' "$WS_APP_REPO" | tr 'A-Z' 'a-z'); lc_base=$(printf '%s' "$PR_BASE_REPO" | tr 'A-Z' 'a-z')
  lc_head=$(printf '%s' "$PR_HEAD_REPO" | tr 'A-Z' 'a-z')
  if [ "$PR_NUM" != "$PR_ARG" ]; then ws_bad "GitHub answered for another PR number"; return 1; fi
  if [ "$lc_base" != "$lc_app" ]; then ws_bad "the PR is not in the app repo the workspace names (W2.3)"; return 1; fi
  if [ "$lc_head" != "$lc_base" ]; then ws_bad "the PR comes from a fork (or its head repo is gone): not gated (W2.3)"; return 1; fi
  if [ "$PR_STATE" != open ]; then ws_bad "the PR is not open"; return 1; fi
  return 0
}
# ws_gate_file <file> <result> <shown name>: the header of a gate file of workspace main (format: tasks/6a brief, 6a-2).
ws_gate_file() {
  local f=$1 want=$2 name=$3 ln=0 inhdr=1 line k v seen=" " errs="" app="" pr="" head="" wsn="" lc
  gerr() { errs="$errs${errs:+; }$1"; }
  while IFS= read -r line || [ -n "$line" ]; do
    ln=$((ln + 1)); line=${line%$'\r'}
    if [ $ln = 1 ]; then
      [[ $line =~ ^(\*\*)?Result:(\*\*)?[[:space:]]*$want[[:space:]]*$ ]] || gerr "first line is not 'Result: $want'"
      continue
    fi
    if [ $inhdr = 1 ]; then
      if [ -z "$line" ]; then inhdr=0; continue; fi
      if [[ $line =~ ^([A-Za-z-]+):\ (.*)$ ]]; then
        k=${BASH_REMATCH[1]}; v=${BASH_REMATCH[2]}
        case "$k" in
          App-Repo|PR|Head|Workspace) ;;
          *) gerr "unknown header field on line $ln"; continue ;;
        esac
        case "$seen" in *" $k "*) gerr "header field $k given twice"; continue ;; esac
        seen="$seen$k "
        case "$k" in App-Repo) app=$v ;; PR) pr=$v ;; Head) head=$v ;; Workspace) wsn=$v ;; esac
      else
        gerr "header line $ln is not '<Field>: <value>'"
      fi
    elif [[ $line =~ ^(App-Repo|PR|Head|Workspace): ]]; then
      gerr "a header field outside the header (line $ln)"
    fi
  done < "$f"
  [ $ln -ge 1 ] || gerr "empty file"
  for k in App-Repo PR Head Workspace; do case "$seen" in *" $k "*) ;; *) gerr "header field $k missing" ;; esac; done
  # Every field that is present is checked, an empty value included (round 2, review 1): its pattern, then its binding.
  case "$seen" in *" App-Repo "*)
    lc=$(printf '%s' "$app" | tr 'A-Z' 'a-z')
    if ! [[ $app =~ $WS_APP_RE ]]; then gerr "App-Repo is not '<owner>/<repo>'"
    elif [ "$lc" != "$(printf '%s' "$WS_APP_REPO" | tr 'A-Z' 'a-z')" ]; then gerr "App-Repo is not the workspace's app repo"; fi ;;
  esac
  case "$seen" in *" PR "*)
    if ! [[ $pr =~ ^[1-9][0-9]{0,9}$ ]]; then gerr "PR is not a PR number"
    elif [ "$pr" != "$PR_ARG" ]; then gerr "PR is not this PR's number"; fi ;;
  esac
  case "$seen" in *" Head "*)
    if ! [[ $head =~ ^[0-9a-fA-F]{40}$ ]]; then gerr "Head is not a full 40-hex commit id"
    elif [ "$(printf '%s' "$head" | tr 'A-F' 'a-f')" != "$PR_HEAD" ]; then gerr "Head is not the PR's current head"; fi ;;
  esac
  case "$seen" in *" Workspace "*)
    if ! [[ $wsn =~ $WS_CUSTOMER_RE ]]; then gerr "Workspace is not a customer id"
    elif [ "$wsn" != "$WS_CUSTOMER" ]; then gerr "Workspace is not this workspace"; fi ;;
  esac
  if [ -z "$errs" ]; then echo "  PASS  $name: $want (bound to this app repo, PR, head commit and workspace)"; return 0; fi
  ws_bad "$name: $errs"; return 1
}
ws_gate() {
  local t rc tmo g want
  FAIL=0
  echo "gate-check (workspace mode) for PR $PR_ARG"
  for t in $(ws_missing_tools gh); do ws_bad "$t not found on PATH (required in workspace mode)"; done
  [ $FAIL = 0 ] || ws_end
  WS_T=$(mktemp -d) || { ws_bad "could not create a temp dir"; ws_end; }
  trap 'rm -rf -- "$WS_T"' EXIT
  # W2.6: this script and its helpers are the framework's main, unchanged (the 6c runner makes this binding).
  local h o u
  h=$(wsg -C "$WS_FW" rev-parse --verify -q "HEAD^{commit}" 2>/dev/null)
  o=$(wsg -C "$WS_FW" rev-parse --verify -q "refs/remotes/origin/main^{commit}" 2>/dev/null)
  if [ -z "$h" ] || [ "$h" != "$o" ]; then
    ws_bad "the framework checkout is not at origin/main: gate-check runs from the framework's main only"
  elif ! wsg -C "$WS_FW" diff --quiet HEAD -- scripts/ 2>/dev/null; then
    ws_bad "the framework checkout has changes under scripts/"
  else
    u=$(wsg -C "$WS_FW" ls-files --others -z -- scripts/ 2>/dev/null | tr '\000' '\n' | grep -vxF scripts/template/checks.local.txt)
    if [ -n "$u" ]; then ws_bad "the framework checkout has untracked files under scripts/"
    else echo "  PASS  the framework checkout is a clean origin/main"; fi
  fi
  ws_pr 1 || ws_end
  echo "  PASS  PR read from GitHub: open, in the workspace's app repo, not from a fork, head $PR_HEAD"
  HEAD_REF=$PR_HEAD
  if ! wsg -C "$WS_APP" cat-file -e "$PR_HEAD^{commit}" 2>/dev/null || ! wsg -C "$WS_APP" cat-file -e "$PR_BASE^{commit}" 2>/dev/null; then
    ws_bad "the PR's head or base commit is not in the app clone (fetch the PR first)"; ws_end
  fi
  # The task id from the PR's branch <type>/<id>-<name>; <id> is checked before it is used in a path (W4.4).
  ID=""; [[ $PR_REF =~ ^[a-z]+/([0-9]+[a-z0-9]*)- ]] && ID=${BASH_REMATCH[1]}
  if [ -z "$ID" ] || ! [[ $ID =~ $WS_TASK_ID_RE ]]; then
    ws_bad "the PR's branch doesn't name a task (<type>/<id>-<name>, <id> like 6a or 42)"; ws_end
  fi
  echo "  (task $ID)"
  # W2.1-W2.5: the gate files of workspace main, bound to this app repo, PR, head and workspace.
  for g in security-gate.md:PASS review.md:APPROVE; do
    want=${g#*:}; g=${g%%:*}
    if ! ws_blob "specs/$ID/$g" "$WS_T/$g"; then ws_bad "specs/$ID/$g on the workspace's main: $WS_ERR"; continue; fi
    ws_gate_file "$WS_T/$g" "$want" "specs/$ID/$g"
  done
  # W2.9: leak-check on the PR's range, branch, title and body, with the workspace's deny list (W3.12), in time.
  local mb
  if ! ws_blob deny.txt "$WS_T/deny.txt"; then ws_bad "leak check: deny.txt on the workspace's main: $WS_ERR"
  elif ! mb=$(wsg -C "$WS_APP" merge-base "$PR_BASE" "$PR_HEAD" 2>/dev/null) || [ -z "$mb" ]; then
    ws_bad "leak check: the PR's base and head have no merge-base"
  elif ! tmo=$(ws_leak_timeout); then
    ws_bad "leak check: LEAK_CHECK_TIMEOUT is not a number of seconds from 1 to 3600"
  else
    ws_leak_check "$tmo" "$WS_T/leak.out" "$mb..$PR_HEAD" "$PR_REF" "$WS_T/deny.txt" "$WS_T/pr-text1"; rc=$?
    case $rc in
      0) echo "  PASS  leak check: the PR's commits, branch, title and body hold nothing of the person's side" ;;
      124) ws_bad "leak check: no result within $tmo s" ;;
      *) ws_bad "leak check failed (exit $rc):"; sed 's/^/          /' "$WS_T/leak.out" ;;
    esac
  fi
  ws_risky
}
# W2.10 (task 6d-1b; who approves changed by task 6fix, tasks/decisions/2026-12-10-6fix-customer-in-charge.md, answer
# 4): a risky change to the CUSTOMER's repo passes only with the customer's own approval label on the PR, added by a
# person (never a bot, never the operator named in GATE_OPERATOR unless they own the app repo) strictly after GitHub
# recorded the push of the PR's head, and not removed since (scripts/lib/approval.mjs gh mode; push times from the
# repo's activity list, never commit dates). gate-app.sh report sets GATE_OPERATOR to the App's owner; without it the
# check FAILs (it can't tell the operator's label from the customer's). Two kinds, each with its label:
#   - a dependency change (risky-approved): the net change touches a package manifest, lockfile or config file (the
#     list below, at any depth, any case) or a file under a node_modules folder;
#   - a destructive change (destructive-approved, task 6fix): the PR deletes a file, empties one, changes a file's type
#     (a file to a symlink, say), adds or changes a symlink or submodule (it can point a migrations folder elsewhere) or
#     a .gitattributes file, changes a .sql file that git converts on checkout (working-tree-encoding, filter, ident),
#     or renames a .sql file or renames a file to a .sql name (any other rename is not a deletion); a .sql path anywhere
#     in the head's tree is not a regular file (its real content isn't in the blob); or a .sql file it adds or changes
#     holds a statement that deletes or rewrites data (scripts/lib/destructive-sql.awk, whose header lists the words:
#     DROP, TRUNCATE, DELETE FROM, MERGE, UPDATE ... SET and upserts, ALTER ... RENAME or TYPE, and more; strings and
#     comments read as Postgres reads them, the whole file at once).
ws_risky() {
  local mb dep="" del="" f b gt rc owner op head_q lab what st old mode meta
  # Names come NUL-separated and unquoted (-z, core.quotePath=false), so a folder with non-ASCII or control characters
  # can't hide a file; names match without case (Windows and macOS checkouts ignore it, and npm reads them there);
  # npm's, yarn's, pnpm's and bun's manifests, lockfiles and config, and any file under a node_modules folder, count.
  if ! mb=$(wsg -C "$WS_APP" merge-base "$PR_BASE" "$PR_HEAD" 2>/dev/null) || [ -z "$mb" ] \
     || ! wsg -C "$WS_APP" -c core.quotePath=false diff -z --no-renames --name-only "$mb" "$PR_HEAD" -- > "$WS_T/names" 2>/dev/null \
     || ! wsg -C "$WS_APP" -c core.quotePath=false diff -z --find-renames --raw --abbrev=40 "$mb" "$PR_HEAD" -- > "$WS_T/status" 2>/dev/null; then
    ws_bad "dependency or destructive change: the PR's changed files can't be listed"; return
  fi
  while IFS= read -r -d '' f; do
    b=${f##*/}; b=${b,,}
    case "$b" in
      package.json|package-lock.json|npm-shrinkwrap.json|.npmrc|yarn.lock|.yarnrc|.yarnrc.yml|.pnpmfile.cjs|.pnp.cjs|.pnp.loader.mjs|pnpm-lock.yaml|pnpm-workspace.yaml|bun.lock|bun.lockb|bunfig.toml)
        dep=$b; break ;;
    esac
    f=${f,,}
    # a node_modules folder or a node_modules entry itself (a symlink to a committed folder), and yarn's .yarn/ folder
    case "/$f" in */node_modules/*|*/node_modules) dep=node_modules; break ;; esac
    case "/$f" in */.yarn/*) dep=.yarn; break ;; esac
  done < "$WS_T/names"
  # only fixed words are printed for a destructive change, never the PR's paths or SQL. --raw -z gives
  # ":<old mode> <new mode> <old oid> <new oid> <status>\0<path>\0", or with R<score> (C likewise) "<old>\0<new>\0".
  while [ -z "$del" ] && IFS= read -r -d '' meta; do
    st=${meta##* }; mode=${meta#:* }; mode=${mode%% *}
    old=""
    case "$st" in R*|C*) IFS= read -r -d '' old || { ws_bad "destructive change: the PR's changed files can't be listed"; return; } ;; esac
    IFS= read -r -d '' f || { ws_bad "destructive change: the PR's changed files can't be listed"; return; }
    case "$st" in
      D) del="a deleted file"; break ;;
      T) del="a file whose type changed"; break ;;
      R*) case "${old,,}" in *.sql) del="a renamed .sql file"; break ;; esac
          case "${f,,}" in *.sql) del="a renamed .sql file"; break ;; esac ;;
      A|M|C*) ;;
      *) del="a change git can't classify"; break ;;
    esac
    # a symlink or submodule the PR adds or changes can point a path (a migrations folder, say) at other content
    case "$mode" in 100644|100755) ;; 120000|160000) del="a changed symlink or submodule"; break ;; *) del="a change git can't classify"; break ;; esac
    # git attributes can make the checked-out file differ from the blob scanned here (working-tree-encoding, filter,
    # ident): a PR that adds or changes a .gitattributes file counts
    case "/${f,,}" in */.gitattributes) del="a changed .gitattributes file"; break ;; esac
    # a file emptied by the PR is a deleted file
    if [ "$st" = M ] && [ "$(wsg -C "$WS_APP" cat-file -s "$PR_HEAD:$f" 2>/dev/null)" = 0 ]; then del="an emptied file"; break; fi
    case "${f,,}" in *.sql) ;; *) continue ;; esac
    # the same attributes already on the base: the scan reads the blob, the customer's tools read the checkout
    if ! wsg -C "$WS_APP" -c core.ignorecase=true check-attr -z --source="$PR_HEAD" working-tree-encoding filter ident -- "$f" > "$WS_T/attr" 2>/dev/null; then
      ws_bad "destructive change: a changed .sql file's git attributes can't be read"; return
    fi
    if tr '\0' '\n' < "$WS_T/attr" | awk 'NR % 3 == 0' | grep -qvx unspecified; then
      del="a .sql file that git converts on checkout"; break
    fi
    if ! wsg -C "$WS_APP" cat-file blob "$PR_HEAD:$f" > "$WS_T/sql" 2>/dev/null; then
      ws_bad "destructive change: a changed .sql file can't be read"; return
    fi
    case "$(LC_ALL=C awk -f "$WS_FW/scripts/lib/destructive-sql.awk" "$WS_T/sql" 2>/dev/null)" in
      no) ;;
      yes) del="a .sql statement that deletes or rewrites data"; break ;;
      *) ws_bad "destructive change: a changed .sql file can't be scanned"; return ;;
    esac
  done < "$WS_T/status"
  # a .sql symlink already on the base can point at a file the PR changes: any .sql path in the head's tree that is not
  # a regular file counts (git ls-tree -r -z: "<mode> <type> <oid>\t<path>\0")
  if [ -z "$del" ]; then
    if ! wsg -C "$WS_APP" -c core.quotePath=false ls-tree -r -z "$PR_HEAD" > "$WS_T/tree" 2>/dev/null; then
      ws_bad "destructive change: the PR's files can't be listed"; return
    fi
    while IFS= read -r -d '' f; do
      mode=${f%% *}; f=${f#*$'\t'}
      case "${f,,}" in *.sql) case "$mode" in 100644|100755) ;; *) del="a .sql path in the repo that is not a regular file"; break ;; esac ;; esac
    done < "$WS_T/tree"
  fi
  if [ -z "$dep" ]; then echo "  PASS  dependency change: none (no npm, yarn, pnpm or bun manifest, lockfile or config file, nothing under node_modules)"; fi
  if [ -z "$del" ]; then echo "  PASS  destructive change: none (no file deleted, emptied or retyped, no symlink or submodule changed; no DROP, TRUNCATE, DELETE, MERGE, UPDATE, upsert or ALTER ... RENAME/TYPE in a changed .sql file)"; fi
  [ -n "$dep$del" ] || return
  what=dependency; [ -z "$dep" ] && what=destructive
  if ! gt=$(ws_secs "${GH_API_TIMEOUT:-60}"); then ws_bad "GH_API_TIMEOUT is not a number of seconds from 1 to 3600"; return; fi
  if ! [[ $PR_REF =~ ^[a-z]+/[0-9a-z]+(-[a-z0-9]+)+$ ]]; then ws_bad "$what change: the PR's branch name can't be used in a query"; return; fi
  owner=${WS_APP_REPO%%/*}; op=${GATE_OPERATOR:-}
  if ! [[ $op =~ ^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$ ]]; then ws_bad "$what change: GATE_OPERATOR (the operator's GitHub login) is not set, so the customer's approval can't be told apart (run it through gate-app.sh report)"; return; fi
  (unset GH_HOST GH_REPO GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN; export GH_PROMPT_DISABLED=1 GH_NO_UPDATE_NOTIFIER=1
    ws_timeout "$gt" "$WS_T/gha.err" ws_to_file "$WS_T/activity.json" gh api "repos/$WS_APP_REPO/activity?ref=refs/heads/$PR_REF&per_page=100" \
    && ws_timeout "$gt" "$WS_T/ghe.err" ws_to_file "$WS_T/events.jsonl" gh api --paginate "repos/$WS_APP_REPO/issues/$PR_ARG/events?per_page=100" --jq '.[]' \
    && ws_timeout "$gt" "$WS_T/ghl.err" ws_to_file "$WS_T/labels.txt" gh api --paginate "repos/$WS_APP_REPO/issues/$PR_ARG/labels?per_page=100" --jq '.[].name'); rc=$?
  if [ $rc = 124 ]; then ws_bad "$what change: no answer from GitHub within $gt s"; return; fi
  if [ $rc != 0 ]; then ws_bad "$what change: could not read the PR's labels, label events or pushes from GitHub (gh exit $rc)"; return; fi
  for lab in risky-approved destructive-approved; do
    if [ $lab = risky-approved ]; then [ -n "$dep" ] || continue; what="dependency change ($dep and maybe more)"
    else [ -n "$del" ] || continue; what="destructive change ($del)"; fi
    head_q=$(node "$WS_FW/scripts/lib/approval.mjs" gh "$lab" "$op" "$owner" "$PR_HEAD" "$WS_T/activity.json" "$WS_T/events.jsonl" "$WS_T/labels.txt" 2>&1); rc=$?
    if [ $rc = 0 ] && [ "$head_q" = approved ]; then
      echo "  PASS  $what: $lab by the customer after the last push"
    elif [ $rc != 1 ]; then
      # not a missing label: GitHub's answer can't be read (a label would not help, so this is not the label line)
      ws_bad "${what%% (*}: GitHub's pushes, label events or labels can't be read (approval exit $rc)"
    else
      ws_bad "$what needs the customer's $lab label, added after the last push: ${head_q#not approved: }"
    fi
  done
}
# W2.2: the head GitHub reports now must be the head that was checked.
ws_recheck() {
  local first=$PR_HEAD
  if ws_pr 2; then
    if [ "$PR_HEAD" != "$first" ]; then ws_bad "the PR's head moved while it was checked: run the gate again"
    # Round 2, security S1: the title and body leak-check scanned must still be the PR's.
    elif ! cmp -s "$WS_T/pr-text1" "$WS_T/pr-text2"; then ws_bad "the PR's title or body changed while it was checked: run the gate again"
    else echo "  PASS  the PR's head, title and body are unchanged since the check started"; fi
  fi
}
WS_MODE=0
if [ $WS_N -gt 0 ] || [ $APP_N -gt 0 ] || [ $PR_N -gt 0 ]; then
  WS_MODE=1
  ws_usage() { echo "gate-check: FAIL $1"; echo "usage: scripts/gate-check.sh --workspace <dir> --app <dir> --pr <number>"; exit 2; }
  [ $OLD_N = 0 ] || ws_usage "--base, --head and --branch are not used in workspace mode (the PR is read from GitHub)"
  { [ $WS_N = 1 ] && [ $APP_N = 1 ] && [ $PR_N = 1 ]; } || ws_usage "--workspace, --app and --pr go together, each once"
  case "$WS_ARG" in -*) ws_usage "the value of --workspace can't start with '-'" ;; esac
  case "$APP_ARG" in -*) ws_usage "the value of --app can't start with '-'" ;; esac
  [[ $PR_ARG =~ ^[1-9][0-9]{0,9}$ ]] || ws_usage "--pr must be a PR number"
  WS_LIB="$(dirname -- "${BASH_SOURCE[0]}")/lib/workspace.sh"
  [ -f "$WS_LIB" ] || ws_usage "workspace mode needs the framework's scripts/lib/workspace.sh"
  # shellcheck source=lib/workspace.sh
  . "$WS_LIB" || exit 2
  ws_setup "$WS_ARG" "$APP_ARG"; rc=$?
  [ $rc = 0 ] || { echo "gate-check: FAIL $WS_ERR"; exit $rc; }
  git() { wsg -C "$WS_APP" "$@"; }
  ws_gate
fi
# <<< 6a-2 workspace mode
while [ $# -gt 0 ]; do
  [ -n "${2:-}" ] || { echo "gate-check: FAIL $1 needs a value"; exit 2; }
  case "$1" in
    --base) BASE="$2" ;; --head) HEAD_REF="$2" ;; --branch) BRANCH_ARG="$2" ;;
    *) echo "gate-check: FAIL unknown argument $1"; exit 2 ;;
  esac; shift 2
done
if [ "$WS_MODE" = 0 ]; then  # 6a-2 workspace mode (single-repo mode below, unchanged and not indented, up to its "fi")
cd "$(git rev-parse --show-toplevel)" || exit 2
BRANCH="${BRANCH_ARG:-${GITHUB_HEAD_REF:-$(git rev-parse --abbrev-ref HEAD)}}"
ID=$(printf '%s' "$BRANCH" | sed -nE 's#^[a-z]+/([A-Za-z0-9]+)-.*#\1#p')
if [ -z "$ID" ]; then
  echo "gate-check: FAIL branch '$BRANCH' doesn't match <type>/<id>-<name>"; exit 1
fi

FAIL=0
check() {  # file, required result
  f="specs/$ID/$1"
  if ! git cat-file -e "$HEAD_REF:$f" 2>/dev/null; then echo "  FAIL  $f missing"; FAIL=1; return 1; fi
  # The Result line must be the FIRST non-empty line (a later line can't override a FAIL).
  first=$(git show "$HEAD_REF:$f" | grep -m1 -vE '^[[:space:]]*$' | tr -d '\r')
  if printf '%s' "$first" | grep -qE "^(\*\*)?Result:(\*\*)?[[:space:]]*$2[[:space:]]*$"; then echo "  PASS  $f: $2"
  else echo "  FAIL  $f: first line is not 'Result: $2'"; FAIL=1; fi
  return 0
}
echo "gate-check for task $ID ($BRANCH)"
HAVE_SEC=0; HAVE_REV=0
check security-gate.md PASS && HAVE_SEC=1
check review.md APPROVE && HAVE_REV=1

# Pathspecs. Git can't re-include a path a negative pathspec excluded, so the decision
# files are a second, separate diff.
CODE_SPEC=(. ":(exclude)specs/$ID/security-gate.md" ":(exclude)specs/$ID/review.md"
           ":(exclude)specs/$ID/post-deploy.md" ":(exclude)tasks/**")
DECISION_SPEC=(tasks/decisions.md tasks/decisions)
PROTECTED_SPEC=(.github scripts rules roles templates ORCHESTRATOR.md AGENTS.md .gitleaks.toml
                package.json package-lock.json supabase/config.toml .claude-plugin)

# net_diff <commit> <kind>: the PR's net change at <commit> (from its own merge-base with
# the base branch). If ANY step fails (no merge-base, a git diff error, unknown kind) it
# prints exactly "ERR" and nothing else; callers treat ERR as "not equal", i.e. stale /
# different: fail safe. A real result is never "ERR" (code always has "--decisions--",
# a protected diff starts with "diff --git" or is empty).
net_diff() {
  local mb out dec
  { mb=$(git merge-base "$BASE" "$1" 2>/dev/null) && [ -n "$mb" ]; } || { echo "ERR"; return 1; }
  case "$2" in
    code)
      { out=$(git diff --no-ext-diff --no-textconv --no-color "$mb" "$1" -- "${CODE_SPEC[@]}" 2>/dev/null) &&
        dec=$(git diff --no-ext-diff --no-textconv --no-color "$mb" "$1" -- "${DECISION_SPEC[@]}" 2>/dev/null); } ||
        { echo "ERR"; return 1; }
      printf '%s\n--decisions--\n%s\n' "$out" "$dec" ;;
    protected)
      out=$(git diff --no-ext-diff --no-textconv --no-color "$mb" "$1" -- "${PROTECTED_SPEC[@]}" 2>/dev/null) ||
        { echo "ERR"; return 1; }
      printf '%s\n' "$out" ;;
    *) echo "ERR"; return 1 ;;
  esac
}

MB=$(git merge-base "$BASE" "$HEAD_REF" 2>/dev/null || true)
if [ -z "$MB" ]; then
  echo "  FAIL  no merge-base with $BASE (fetch full history: fetch-depth 0), so freshness can't be checked"; FAIL=1
else
  HEAD_CODE=$(net_diff "$HEAD_REF" code)
  for g in security-gate.md review.md; do
    if [ "$g" = security-gate.md ] && [ $HAVE_SEC = 0 ]; then continue; fi
    if [ "$g" = review.md ] && [ $HAVE_REV = 0 ]; then continue; fi
    G=$(git log -1 --format=%H "$MB".."$HEAD_REF" -- "specs/$ID/$g" 2>/dev/null)
    if [ -z "$G" ]; then
      echo "  FAIL  specs/$ID/$g was not committed on this branch: run that gate on this branch, in its own commit"; FAIL=1
      continue
    fi
    G_CODE=$(net_diff "$G" code)
    P_CODE=$(net_diff "$G^1" code)
    if [ "$G_CODE" = "ERR" ] || [ "$P_CODE" = "ERR" ] || [ "$HEAD_CODE" = "ERR" ] ||
       [ "$G_CODE" != "$P_CODE" ] || [ "$G_CODE" != "$HEAD_CODE" ]; then
      echo "  FAIL  specs/$ID/$g was not written after the last code change: re-run that gate in its own commit"; FAIL=1
    fi
  done
fi

# Framework and pipeline files can only change with the person's label, applied after
# the last push that changed them. Agents may never add this label (AGENT_RULES 18a).
TIME_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
if [ -n "${MB:-}" ]; then
  if ! PROTECTED=$(git diff --name-only "$MB" "$HEAD_REF" -- "${PROTECTED_SPEC[@]}" 2>/dev/null); then
    echo "  FAIL  could not list the protected paths this PR changes (git diff failed)"; FAIL=1; PROTECTED=""
  fi
  if [ -n "$PROTECTED" ]; then
    # F2 (task 4c): with PR_CURRENT_LABELS set, the label must also be in the PR's current labels.
    LABEL_ON=0; [ "${FRAMEWORK_CHANGE_APPROVED:-}" = "1" ] && LABEL_ON=1
    if [ -n "${PR_CURRENT_LABELS+set}" ] &&
       ! printf '%s\n' "$PR_CURRENT_LABELS" | tr -d '\r' | grep -qxF 'framework-change-approved'; then
      LABEL_ON=0
    fi
    if [ $LABEL_ON != 1 ]; then
      echo "  FAIL  pipeline/framework files changed without the person's 'framework-change-approved' label:"
      printf '%s\n' "$PROTECTED" | sed 's/^/          /'; FAIL=1
    elif ! [[ "${FRAMEWORK_LABEL_TIME:-}" =~ $TIME_RE ]]; then  # whole value (a grep would accept any one line of a multi-line value)
      echo "  FAIL  framework-change-approved label time could not be read (FRAMEWORK_LABEL_TIME='${FRAMEWORK_LABEL_TIME:-}'), so the label can't be tied to the last protected change"; FAIL=1
    else
      # Push time (see header): the earliest "same" push strictly later than the latest
      # "different" one. Every line is validated first: any bad line fails closed.
      HEAD_SHA=$(git rev-parse --verify -q "$HEAD_REF^{commit}")
      HEAD_PROT=$(net_diff "$HEAD_SHA" protected)
      PUSH_ERR=""; PUSH_TIME=""; PUSH_TIP=""; LAST_DIFF=""; SAW_HEAD=0; CLASSIFIED=""
      [ "$HEAD_PROT" = "ERR" ] && PUSH_ERR="the net protected change at HEAD could not be computed"
      SORTED=$(printf '%s\n' "${PR_HEAD_PUSHES:-}" | tr -d '\r' | sed '/^[[:space:]]*$/d' | sort -s -k1,1)
      [ -n "$PUSH_ERR" ] || [ -n "$SORTED" ] || PUSH_ERR="PR_HEAD_PUSHES is empty"
      while read -r t sha rest; do
        [ -n "$PUSH_ERR" ] && break
        if ! [[ "$t" =~ $TIME_RE ]] || ! [[ "$sha" =~ ^[0-9a-fA-F]{40}$ ]] || [ -n "$rest" ]; then
          PUSH_ERR="malformed line '$t $sha${rest:+ $rest}'"; break
        fi
        sha=$(printf '%s' "$sha" | tr 'A-F' 'a-f')
        [ "$sha" = "$HEAD_SHA" ] && SAW_HEAD=1
        SAME=0  # unknown tip or net protected change not computable (ERR) -> different
        if git cat-file -e "$sha^{commit}" 2>/dev/null && [ "$(net_diff "$sha" protected)" = "$HEAD_PROT" ]; then SAME=1; fi
        [ $SAME = 0 ] && LAST_DIFF="$t"  # lines are in time order, so this ends as the latest
        CLASSIFIED+="$t $sha $SAME"$'\n'
      done <<< "$SORTED"
      if [ -z "$PUSH_ERR" ]; then
        while read -r t sha same; do
          [ "$same" = 1 ] || continue
          if [ -z "$LAST_DIFF" ] || [[ "$t" > "$LAST_DIFF" ]]; then PUSH_TIME="$t"; PUSH_TIP="$sha"; break; fi
        done <<< "$CLASSIFIED"
      fi
      [ -z "$PUSH_ERR" ] && [ $SAW_HEAD = 0 ] && PUSH_ERR="no push recorded for the head commit $HEAD_SHA"
      [ -z "$PUSH_ERR" ] && [ -z "$PUSH_TIME" ] && PUSH_ERR="no push later than the last push with a different protected change ($LAST_DIFF) has HEAD's protected change"
      if [ -n "$PUSH_ERR" ]; then
        echo "  FAIL  push time of the last protected change could not be read ($PUSH_ERR), so the label can't be checked"; FAIL=1
      elif [[ "$FRAMEWORK_LABEL_TIME" > "$PUSH_TIME" ]]; then
        echo "  PASS  pipeline/framework files changed, approved by the person (framework-change-approved label $FRAMEWORK_LABEL_TIME, after the push that brought the current protected change: tip $PUSH_TIP at $PUSH_TIME)"
      else
        echo "  FAIL  framework-change-approved label is older than the last change to protected files (label $FRAMEWORK_LABEL_TIME, push that brought the current protected change: tip $PUSH_TIP at $PUSH_TIME): the person re-applies the label:"
        printf '%s\n' "$PROTECTED" | sed 's/^/          /'; FAIL=1
      fi
    fi
  fi
fi

# Retarget (task 4c): the PR's base branch as GitHub reports it when the run starts, not the payload's.
if [ -n "${PR_CURRENT_BASE+set}" ]; then
  if [ "$PR_CURRENT_BASE" = "main" ]; then
    echo "  PASS  PR base is main (read from GitHub when the run started)"
  else
    echo "  FAIL  PR base is not main (GitHub reports '$(printf '%s' "$PR_CURRENT_BASE" | tr -d '\000-\037' | cut -c1-100)'): merge-gate only approves PRs into main"; FAIL=1
  fi
fi
fi  # 6a-2 workspace mode (end of single-repo mode)

# merge-gate spoofing (task 4c, S14; header). The awk reader prints facts, one per line:
#   U<TAB><line><TAB><why>  file can't be read safely (nothing else is printed)
#   A<TAB><reason>          S14-A: reserved job id / name, or an expression in a job name
#   W<TAB><line><TAB><scope> B2: a write grant on a B2 scope, or <scope> = write-all
#   T<TAB>prt|other         pull_request_target is the only trigger, or not
#   D<TAB>ok|no             every trigger is schedule, workflow_dispatch or check_run (task 4ea), or not
#   TP                      workflow-level permissions: present
#   NP<TAB><job id>         a job without its own permissions:
#   E<TAB><line><TAB><what>  B4 (task 4ca): a job's environment: is merge-gate, has a ${{ }} expression, or
#                           can't be decoded with certainty
read -r -d '' SPOOF_AWK <<'AWK'
function unsafe(why) { if (!bad) print "U\t" NR "\t" why; bad = 1; exit }
function trim(s) { sub(/^ +/, "", s); sub(/ +$/, "", s); return s }
function tailok(t) { if (t !~ /^( *| +#.*)$/) unsafe("text after a quoted or flow value") }
# classify(v): VK = E empty, B block scalar, P plain, S single-quoted, D double-quoted, F flow;
# VV = the value (decoded for P/S, D without its escapes: VBS=1 if it had any), F raw.
function classify(v,    c, i, n, ch, out, st, q, prev) {
  VK = ""; VV = ""; VBS = 0
  sub(/^ +/, "", v)
  if (v == "" || substr(v, 1, 1) == "#") { VK = "E"; return }
  c = substr(v, 1, 1); n = length(v)
  if (c == "|" || c == ">") {
    if (v !~ /^[|>][-+]?( *| +#.*)$/) unsafe("block scalar header with an indentation indicator or extra text")
    VK = "B"; return
  }
  if (c == DQ) {
    out = ""
    for (i = 2; i <= n; i++) {
      ch = substr(v, i, 1)
      if (ch == "\\") { VBS = 1; i++; continue }
      if (ch == DQ) break
      out = out ch
    }
    if (i > n) unsafe("double-quoted value not closed on its line")
    tailok(substr(v, i + 1)); VK = "D"; VV = out; return
  }
  if (c == SQ) {
    out = ""
    for (i = 2; i <= n; i++) {
      ch = substr(v, i, 1)
      if (ch == SQ) { if (substr(v, i + 1, 1) == SQ) { out = out SQ; i++; continue }; break }
      out = out ch
    }
    if (i > n) unsafe("single-quoted value not closed on its line")
    tailok(substr(v, i + 1)); VK = "S"; VV = out; return
  }
  if (c == "[" || c == "{") {
    st = ""; q = ""; prev = " "
    for (i = 1; i <= n; i++) {
      ch = substr(v, i, 1)
      if (q == DQ) { if (ch == "\\") { i++; continue }; if (ch == DQ) q = ""; prev = ch; continue }
      if (q == SQ) { if (ch == SQ) { if (substr(v, i + 1, 1) == SQ) { i++; continue }; q = "" }; prev = ch; continue }
      if (ch == DQ || ch == SQ) {
        if (!index("[{,: ", prev)) unsafe("quote inside a plain flow value")
        q = ch; prev = ch; continue
      }
      if (index("&*!|>%@`?", ch) && index("[{,: ", prev)) unsafe("anchor, alias, tag or indicator inside a flow value")
      if (ch == "#" && prev == " ") unsafe("comment inside a flow value")
      if (ch == "[" || ch == "{") st = st ch
      else if (ch == "]" || ch == "}") {
        if (substr(st, length(st), 1) != (ch == "]" ? "[" : "{")) unsafe("unbalanced flow value")
        st = substr(st, 1, length(st) - 1)
        if (st == "") break
      }
      prev = ch
    }
    if (st != "" || i > n) unsafe("flow value not closed on its line")
    tailok(substr(v, i + 1)); VK = "F"; VV = substr(v, 1, i); return
  }
  if (index(",]}&*!%@`?:", c) || (c == "-" && (n == 1 || substr(v, 2, 1) == " ")))
    unsafe("value starts with a YAML indicator (anchor, alias, tag, ...)")
  i = index(v, " #"); if (i) v = substr(v, 1, i - 1)
  v = trim(v)
  if (index(v, ": ") || v ~ /:$/) unsafe("': ' inside a plain value")
  VK = "P"; VV = v
}
function permlevel(k, v) {
  k = tolower(trim(k)); v = tolower(trim(v))
  if (v != "read" && v != "write" && v != "none") unsafe("permissions: unknown level for '" k "'")
  # B2 scopes: checks/statuses post a check; issues/pull-requests can add the person's label;
  # actions can re-run the gate; security-events can upload results shown as a check (security F1, F3).
  if (v == "write" && (k == "checks" || k == "statuses" || k == "issues" || k == "pull-requests" || k == "actions" || k == "security-events")) print "W\t" NR "\t" k
}
function permval(col,    v, parts, np, i, p, kk, vv) {
  if (VK == "E") { inperm = 1; permparent = col; permcind = 0; permcount = 0; return }
  if (VK == "P" || VK == "S" || (VK == "D" && !VBS)) {
    v = tolower(trim(VV))
    if (v == "write-all") print "W\t" NR "\twrite-all"
    else if (v != "read-all") unsafe("permissions: value is not read-all, write-all or a mapping")
    return
  }
  if (VK == "F" && substr(VV, 1, 1) == "{") {
    v = trim(substr(VV, 2, length(VV) - 2))
    if (v == "") return
    np = split(v, parts, ",")
    for (i = 1; i <= np; i++) {
      p = trim(parts[i])
      if (p !~ /^["']?[A-Za-z-]+["']? *: *["']?[A-Za-z]+["']?$/) unsafe("permissions: flow mapping can't be read")
      gsub(/["']/, "", p); kk = p; sub(/ *:.*$/, "", kk); vv = p; sub(/^[^:]*: */, "", vv)
      permlevel(kk, vv)
    }
    return
  }
  unsafe("permissions: value can't be read")
}
function endperm() {
  if (inperm && permcount == 0) unsafe("empty permissions:")
  inperm = 0
}
# DMODE (task 4ea, drift exception): "ok" only when every trigger is in DOK (events GitHub runs from
# the default branch's file, or that only a writer can start). Fail closed: flow mappings, block
# sequences, empty lists, unknown or differently cased names, no on: at all -> "no".
function onval(    v, parts, np, i, p) {
  ONMODE = "other"; DMODE = "no"
  if (VK == "E") { inon = 1; onind = 0; oncount = 0; onprt = 0; onother = 0; ondbad = 0; ONMODE = "block"; DMODE = "block"; return }
  if (VK == "P" || VK == "S" || (VK == "D" && !VBS)) {
    if (trim(VV) == "pull_request_target") ONMODE = "prt"
    if (trim(VV) in DOK) DMODE = "ok"
    return
  }
  if (VK == "F" && substr(VV, 1, 1) == "[") {
    v = trim(substr(VV, 2, length(VV) - 2)); if (v == "pull_request_target") ONMODE = "prt"
    if (v == "") return
    np = split(v, parts, ",")
    for (i = 1; i <= np; i++) {
      p = trim(parts[i])
      if (p ~ /^"[a-z_]+"$/ || p ~ /^'[a-z_]+'$/) p = substr(p, 2, length(p) - 2)
      if (!(p in DOK)) return
    }
    DMODE = "ok"
  }
}
function jobname(    n) {
  if (VK == "E" || VK == "B" || VK == "F" || (VK == "D" && VBS)) unsafe("job '" curjob "' name: can't be decoded with certainty")
  if (VV ~ HI) unsafe("job '" curjob "' name: has non-ASCII characters")
  if (index(VV, "${{")) { print "A\tjob '" curjob "' name contains a ${{ }} expression (fails closed, whatever it evaluates to)"; return }
  n = tolower(trim(VV))
  if (n in R) print "A\tjob '" curjob "' is named '" n "', a reserved check name"
}
# B4 (task 4ca): a job-level environment: (scalar, flow mapping or block mapping with name:) whose name is
# merge-gate (case-insensitive, trimmed, quotes removed) or contains ${{ fails; anything it can't decode fails.
function envscalar(what,    n) {
  if (!(VK == "P" || VK == "S" || (VK == "D" && !VBS))) { print "E\t" NR "\t" what " can't be decoded with certainty"; return }
  if (VV ~ HI) { print "E\t" NR "\t" what " has non-ASCII characters"; return }
  if (index(VV, "${{")) { print "E\t" NR "\t" what " contains a ${{ }} expression"; return }
  n = tolower(trim(VV))
  if (n == "merge-gate") print "E\t" NR "\t" what " is merge-gate"
}
function envval() {
  if (VK == "E") { inenv = 1; envjk = JK; envcind = 0; return }
  if (VK == "F") {
    if (VV ~ HI) { print "E\t" NR "\tenvironment has non-ASCII characters"; return }
    if (index(VV, "${{")) print "E\t" NR "\tenvironment contains a ${{ }} expression"
    # Quotes and escapes inside a flow mapping aren't decoded here: fail closed (may be merge-gate).
    else if (index(VV, DQ) || index(VV, SQ) || index(VV, "\\")) print "E\t" NR "\tenvironment flow mapping has quotes or escapes, can't be decoded with certainty"
    else if (index(tolower(VV), "merge-gate")) print "E\t" NR "\tenvironment names merge-gate"
    return
  }
  envscalar("environment")
}
BEGIN { CR = "\r"; TAB = "\t"; BOM = "\357\273\277"; DQ = "\""; SQ = "'"; R["merge-gate"] = 1; R["gate"] = 1; ONMODE = "other"
  DOK["schedule"] = 1; DOK["workflow_dispatch"] = 1; DOK["check_run"] = 1; DMODE = "no" }
{
  line = $0
  if (NR == 1 && substr(line, 1, 3) == BOM) line = substr(line, 4)
  if (substr(line, length(line), 1) == CR) line = substr(line, 1, length(line) - 1)
  if (index(line, CR)) unsafe("carriage return inside a line")
  match(line, /^ */); ind = RLENGTH; rest = substr(line, ind + 1)
  if (inblock) {
    if (rest == "") next
    if (ind > bkey) {
      if (bcind == 0) bcind = ind
      else if (ind < bcind) unsafe("block scalar line less indented than its first line")
      next
    }
    inblock = 0
  }
  if (rest == "") next
  if (index(line, TAB)) unsafe("tab outside a block scalar")
  if (substr(rest, 1, 1) == "#") next
  if (ind == 0 && rest ~ /^(---|\.\.\.)( |$)/) {
    if (substr(rest, 1, 1) == ".") unsafe("document end marker '...'")
    if (started || docmark) unsafe("second YAML document")
    if (rest !~ /^---( *| +#.*)$/) unsafe("content after '---'")
    docmark = 1; next
  }
  if (ind == 0 && substr(rest, 1, 1) == "%") unsafe("YAML directive")
  started = 1
  # Structure: "key: value", "- item" or "- key: value"; kcol = the key's column.
  seq = 0; kcol = ind; s = rest
  if (s ~ /^-( |$)/) {
    seq = 1; s = substr(s, 2); match(s, /^ */); kcol = ind + 1 + RLENGTH; s = substr(s, RLENGTH + 1)
    if (s ~ /^-( |$)/) unsafe("nested sequence on one line")
  }
  iskey = 0; key = ""
  if (match(s, /^[A-Za-z0-9_][A-Za-z0-9_.-]* *:( |$)/)) {
    iskey = 1; key = substr(s, 1, RLENGTH); sub(/ *:.*$/, "", key); val = substr(s, RLENGTH + 1)
  } else {
    if (!seq) unsafe("not a plain 'key: value' line or a '- ' item")
    val = s
  }
  if (lastscalar && ind > lastcol) unsafe("value continued on the next line")
  classify(val)
  if (VK == "B") { inblock = 1; bkey = (iskey ? kcol : ind); bcind = 0 }
  lastscalar = (VK == "P" || VK == "S" || VK == "D" || VK == "F")
  lastcol = (iskey ? kcol : ind)
  if (inperm && ind <= permparent) endperm()
  if (inenv && ind <= envjk) inenv = 0
  if (ind == 0) {
    if (seq) unsafe("top-level sequence item")
    k = tolower(key)
    if (k in top) unsafe("duplicate top-level key '" key "'")
    top[k] = 1; topkey = k; injobs = 0; inon = 0
    if (k == "jobs") { if (VK != "E") unsafe("jobs: is not a block mapping"); injobs = 1; J = 0 }
    else if (k == "permissions") { TP = 1; permval(0) }
    else if (k == "on") onval()
    next
  }
  if (topkey == "") unsafe("indented content before the first top-level key")
  if (inperm) {
    if (permcind == 0) permcind = ind
    if (ind != permcind || seq || !iskey) unsafe("permissions: is not a flat 'scope: level' mapping")
    if (!(VK == "P" || VK == "S" || (VK == "D" && !VBS))) unsafe("permissions: level can't be read")
    permlevel(key, VV); permcount++
    next
  }
  if (inon) {
    if (onind == 0) onind = ind
    if (ind < onind) unsafe("bad indentation under on:")
    if (ind == onind) {
      if (seq || !iskey) { onother = 1; ondbad = 1 }
      else { oncount++; if (key == "pull_request_target") onprt = 1; if (!(key in DOK)) ondbad = 1 }
    }
    next
  }
  if (injobs) {
    if (inenv && ind > envjk) {
      if (envcind == 0) envcind = ind
      if (ind == envcind && iskey && !seq && tolower(key) == "name") envscalar("environment name")
      next
    }
    if (J == 0) J = ind
    if (ind < J) unsafe("job line indented less than the first job")
    if (ind == J) {
      if (seq) unsafe("jobs: entry is a sequence item")
      if (VK != "E") unsafe("job '" key "' is not a block mapping")
      k = tolower(key)
      if (k in jobseen) unsafe("duplicate job id '" key "'")
      jobseen[k] = 1; curjob = key; njobs++; jobs[njobs] = key; JK = 0; lastJKempty = 0
      if (k in R) print "A\tjob id '" key "' is a reserved check name"
      next
    }
    if (JK == 0) { if (seq) unsafe("job '" curjob "' is not a mapping"); JK = ind }
    if (ind < JK) unsafe("bad indentation in job '" curjob "'")
    if (ind == JK && !seq) {
      k = tolower(key)
      if ((curjob SUBSEP k) in jk) unsafe("duplicate key '" key "' in job '" curjob "'")
      jk[curjob, k] = 1; lastJKempty = (VK == "E")
      if (k == "name") jobname()
      else if (k == "permissions") { jobperm[curjob] = 1; permval(JK) }
      else if (k == "environment") envval()
      next
    }
    if (ind == JK && seq && !lastJKempty) unsafe("sequence item after a key with a value")
  }
}
END {
  if (bad) exit
  if (inperm) endperm()
  if (bad) exit
  if (ONMODE == "block") ONMODE = ((oncount == 1 && onprt && !onother) ? "prt" : "other")
  print "T\t" ONMODE
  if (DMODE == "block") DMODE = ((oncount >= 1 && !ondbad) ? "ok" : "no")
  print "D\t" DMODE
  if (TP) print "TP"
  for (i = 1; i <= njobs; i++) if (!(jobs[i] in jobperm)) print "NP\t" jobs[i]
}
AWK

# Valid UTF-8 without NUL (a line that doesn't match is invalid), and the bytes YAML 1.1 reads as
# line breaks (NEL, LS, PS). Bytes are written with $'...' so the check is locale-independent.
U8_RE=$'^([\x01-\x7f]|[\xc2-\xdf][\x80-\xbf]|\xe0[\xa0-\xbf][\x80-\xbf]|[\xe1-\xec\xee\xef][\x80-\xbf][\x80-\xbf]|\xed[\x80-\x9f][\x80-\xbf]|\xf0[\x90-\xbf][\x80-\xbf][\x80-\xbf]|[\xf1-\xf3][\x80-\xbf][\x80-\xbf][\x80-\xbf]|\xf4[\x80-\x8f][\x80-\xbf][\x80-\xbf])*$'
CTRL_RE=$'[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]|\xc2\x85|\xe2\x80[\xa8\xa9]'
SPOOF_FAIL=0; TB=$'\t'
# Case-insensitive by bracket classes: GNU grep -iF aborts in the C locale on Git Bash.
MG_RE='[Mm][Ee][Rr][Gg][Ee]-[Gg][Aa][Tt][Ee]'
# B4 (task 4ca): the App's variable/secret prefix and the App token action.
GA_RE='[Gg][Aa][Tt][Ee]_[Aa][Pp][Pp]_'
TA_RE='[Cc][Rr][Ee][Aa][Tt][Ee]-[Gg][Ii][Tt][Hh][Uu][Bb]-[Aa][Pp][Pp]-[Tt][Oo][Kk][Ee][Nn]'
sfail() { echo "  FAIL  merge-gate spoofing: $1: $2"; SPOOF_FAIL=1; }
# b4_text <path>: B4 text rules on the blob in $SPOOF_TMP (changed, non-exempt files only).
b4_text() {
  local l
  l=$(grep -m1 -naE "$GA_RE" "$SPOOF_TMP" | cut -d: -f1)
  [ -n "$l" ] && sfail "$1" "names the merge-gate App's variable or secret (GATE_APP_, line $l): only gate.yml's App jobs may use them"
  l=$(grep -m1 -naE "$TA_RE" "$SPOOF_TMP" | cut -d: -f1)
  [ -n "$l" ] && sfail "$1" "uses the GitHub App token action create-github-app-token (line $l): only gate.yml's App jobs may mint the merge-gate App's token"
}
# spoof_file <path> <blob> <changed 0|1>
spoof_file() {
  local p="$1" b="$2" changed="$3" size facts why line exempt=0 is_gate=0 r T w D
  [ "$p" = ".github/workflows/gate.yml" ] && is_gate=1
  [ "$WS_MODE" = 1 ] && is_gate=0  # 6a-2 workspace mode (W2.8: no exempt file)
  # The blob is written once to a temp file and every check reads the file: each decision is made on
  # the captured output ([ -n "$line" ]), never on a pipeline's status, so a big file can't make a
  # check skip through SIGPIPE (review B-1), and the reader's line and reason are always reported.
  if ! git cat-file blob "$b" > "$SPOOF_TMP" 2>/dev/null || ! size=$(git cat-file -s "$b" 2>/dev/null); then
    sfail "$p" "can't be read safely (git cat-file failed)"; return
  fi
  if [ "$(tr -d '\000' < "$SPOOF_TMP" | wc -c | tr -d ' ')" != "$size" ]; then
    sfail "$p" "can't be read safely (NUL byte)"; return
  fi
  line=$(grep -m1 -naxvE "$U8_RE" "$SPOOF_TMP" | cut -d: -f1)
  if [ -n "$line" ]; then sfail "$p" "can't be read safely (line $line: not valid UTF-8)"; return; fi
  line=$(grep -m1 -naE "$CTRL_RE" "$SPOOF_TMP" | cut -d: -f1)
  if [ -n "$line" ]; then sfail "$p" "can't be read safely (line $line: control character or YAML 1.1 line break)"; return; fi
  if ! facts=$(awk -v HI=$'[\x80-\xff]' "$SPOOF_AWK" < "$SPOOF_TMP"); then
    sfail "$p" "can't be read safely (the reader failed)"; return
  fi
  line=""; [ "$changed" = 1 ] && line=$(grep -m1 -naE "$MG_RE" "$SPOOF_TMP" | cut -d: -f1)  # B1, used below
  why=$(printf '%s\n' "$facts" | sed -n "s/^U$TB\([0-9]*\)$TB\(.*\)\$/line \1: \2/p")
  if [ -n "$why" ]; then
    sfail "$p" "can't be read safely ($why)"
    [ -n "$line" ] && sfail "$p" "contains the text 'merge-gate' (line $line)"
    [ "$changed" = 1 ] && b4_text "$p"
    return
  fi
  T=$(printf '%s\n' "$facts" | sed -n "s/^T$TB//p")  # sed reads all its input (no early exit, no SIGPIPE)
  if [ "$T" != prt ] && [ "$T" != other ]; then sfail "$p" "can't be read safely (the reader gave no result)"; return; fi
  # Exempt gate file (b): changed, but pull_request_target is its only trigger: only B2 and B3 apply.
  [ $is_gate = 1 ] && [ "$changed" = 1 ] && [ "$T" = prt ] && exempt=1
  if [ $exempt = 0 ]; then
    while IFS= read -r r; do sfail "$p" "$r"; done < <(printf '%s\n' "$facts" | sed -n "s/^A$TB//p")
    [ $is_gate = 1 ] && sfail "$p" "changed gate.yml has a trigger other than pull_request_target (or its triggers can't be read), so it isn't exempt"
    [ -n "$line" ] && sfail "$p" "contains the text 'merge-gate' (line $line)"
  fi
  [ "$changed" = 1 ] || return
  # B4 (task 4ca): the App's environment, variable/secret and token action stay in gate.yml.
  if [ $exempt = 0 ]; then
    while IFS= read -r r; do
      sfail "$p" "declares an environment that may be merge-gate, the GitHub App's environment (line ${r%%$TB*}: ${r#*$TB})"
    done < <(printf '%s\n' "$facts" | sed -n "s/^E$TB//p")
    b4_text "$p"
  fi
  # B2. Drift exception (task 4ea, decision 2026-11-27-4ea-drift-issues-write-exception.md): exactly
  # .github/workflows/drift.yml, its only B2 write grant is one issues: write, all triggers allowlisted.
  w=$(printf '%s\n' "$facts" | sed -n "s/^W$TB//p")
  if [ "$WS_MODE" = 1 ] && [ -n "$w" ]; then  # 6a-2 workspace mode (W2.8: no drift.yml exception, a B2 grant FAILs)
    r=$(printf '%s\n' "$w" | sed -n 1p); sfail "$p" "grants write access to checks, statuses, issues, pull-requests, actions or security-events (line ${r%%$TB*})"; w=""  # 6a-2 workspace mode
  fi  # 6a-2 workspace mode
  if [ -n "$w" ]; then
    D=$(printf '%s\n' "$facts" | sed -n "s/^D$TB//p")
    if [ "$p" = ".github/workflows/drift.yml" ] && [ "$(printf '%s\n' "$w" | grep -c .)" = 1 ] && [ "${w#*$TB}" = issues ] && [ "$D" = ok ]; then
      echo "  PASS  merge-gate spoofing: .github/workflows/drift.yml: issues: write allowed (decision 2026-11-27-4ea-drift-issues-write-exception.md; triggers schedule/workflow_dispatch/check_run only)"
    else
      r=$(printf '%s\n' "$w" | sed -n 1p); r="${r%%$TB*}"
      sfail "$p" "grants write access to checks, statuses, issues, pull-requests, actions or security-events (line $r)"
    fi
  fi
  if [ -z "$(printf '%s\n' "$facts" | sed -n '/^TP$/p')" ]; then
    r=$(printf '%s\n' "$facts" | sed -n "s/^NP$TB//p" | sed -n 1p)
    [ -n "$r" ] && sfail "$p" "leaves the token permissions to the repo default (no workflow-level permissions:, job '$r' has none)"
  fi
}
SPOOF_TMP=$(mktemp) || { echo "  FAIL  merge-gate spoofing: could not create a temp file"; echo "gate-check: FAIL"; exit 1; }
trap 'rm -f "$SPOOF_TMP"' EXIT
[ "$WS_MODE" = 1 ] && trap 'rm -f "$SPOOF_TMP"; rm -rf -- "$WS_T"' EXIT  # 6a-2 workspace mode
if ! HEAD_C=$(git rev-parse --verify -q "$HEAD_REF^{commit}") || ! TREE=$(git -c core.quotePath=true ls-tree -r --full-tree "$HEAD_C"); then
  sfail "$HEAD_REF" "the head commit's tree can't be listed"
else
  while IFS= read -r entry; do
    meta="${entry%%$'\t'*}"; p="${entry#*$'\t'}"; mode="${meta%% *}"; b="${meta##* }"
    lp="${p,,}"  # bash lower-case, LC_ALL=C: ASCII only
    case "$lp" in
      .github|.github/workflows) sfail "$p" "is a symlink or submodule, can't be read safely"; continue ;;
      \".github/workflows/*) sfail "$p" "can't be read safely (git has to quote this path)"; continue ;;
      .github/workflows/*) ;;
      *) continue ;;
    esac
    if [ "$mode" != 100644 ] && [ "$mode" != 100755 ]; then
      sfail "$p" "is a symlink or submodule, can't be read safely"; continue
    fi
    case "$lp" in *.yml|*.yaml) ;; *) continue ;; esac
    base_b=$(git rev-parse -q --verify "$BASE:$p" 2>/dev/null || true)
    changed=1; [ -n "$base_b" ] && [ "$base_b" = "$b" ] && changed=0
    [ "$WS_MODE" = 1 ] && changed=1  # 6a-2 workspace mode (W2.8: every app workflow gets every check)
    # Exempt gate file (a): exactly this path, same blob as the base's.
    [ "$p" = ".github/workflows/gate.yml" ] && [ $changed = 0 ] && continue
    spoof_file "$p" "$b" "$changed"
  done < <(printf '%s\n' "$TREE" | grep -E "$TB\"?\\.[Gg][Ii][Tt][Hh][Uu][Bb](/|\$)")  # only .github entries (speed); the case above decides
fi
if [ $SPOOF_FAIL = 0 ]; then
  echo "  PASS  merge-gate spoofing: no workflow at the head can report merge-gate"
else
  FAIL=1
fi

[ "$WS_MODE" = 1 ] && ws_recheck  # 6a-2 workspace mode (W2.2: last, after every other check)
if [ $FAIL = 0 ]; then echo "gate-check: PASS"; exit 0; else echo "gate-check: FAIL"; exit 1; fi
