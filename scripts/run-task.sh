#!/usr/bin/env bash
# run-task.sh: the runner (task 6c, phase 6c of the new model). Runs one customer task from its brief to a PR with a
# merge-gate result, on the person's own computer. The work is done by scripts/lib/runner.mjs (node); every agent
# step runs in a fresh Docker container that sees only a scratch copy of the app and the step's prompt (threat model
# specs/6c). The runner never merges: the customer merges the PR in their own repo, or the App merges it when the
# customer chose automatic merging for that repo (task 6fix); the operator never merges customer work.
#
#   bash scripts/run-task.sh setup
#       checks Docker and the Claude token file, builds the engine image and the egress proxy, the install image and
#       the registry proxy (task 6d), and records the image ids next to the token file (engine.json). Run it once, and again after a framework update that changes
#       scripts/lib/engine/.
#   bash scripts/run-task.sh --workspace <workspace dir> --task <id>
#       reads tasks/<id>/TASK_BRIEF.md from the workspace's main (fetched fresh), clones the app repo into a scratch
#       folder, installs the app's npm dependencies (no token, registry only, scripts off), runs the build step,
#       runs the brief's Test command in a no-network container, checks the result (Allowed paths, no workflow, symlink or submodule, leak check,
#       gitleaks), commits under the runner's neutral identity, pushes with a one-hour App token, opens the PR, runs
#       the security and review steps, commits their gate files to the workspace and runs `gate-app.sh report`.
#       A rerun of the same task resumes from the task branch on GitHub. A PR that changes dependencies, or deletes
#       files or data, ends WAITING: merge-gate stays red until the customer adds risky-approved or destructive-approved
#       on their PR (tasks 6d-1b, 6fix; the operator's label never counts), then:
#   bash scripts/run-task.sh --workspace <workspace dir> --task <id> --report
#       re-checks the task's open PR at its branch's head (no build, nothing pushed) and posts merge-gate again.
#   bash scripts/run-task.sh --list-scratch
#       lists the scratch folders kept after failed runs (delete them when you are done looking).
#
# Settings (environment): RUNNER_CLAUDE_TOKEN_FILE (absolute; default ~/.gate-runner/claude-token, made with
# `claude setup-token`, readable by you only), RUNNER_SCRATCH_ROOT (absolute; default ~/.gate-runner/scratch),
# RUNNER_STEP_TIMEOUT (seconds per engine step, default 1800), RUNNER_MAX_COST (US dollars per run, default 20),
# RUNNER_ENGINE (default claude), RUNNER_INSTALL_TIMEOUT / RUNNER_TEST_TIMEOUT (seconds, default 900 / 600),
# RUNNER_DEP_MIN_AGE_DAYS (newest version the runner resolves, default 7), RUNNER_MODULES_MAX_MB, RUNNER_TEST_MAX_MB
# (default 1024 each), RUNNER_TEST_MAX_FILES (files the tests may make, default 100000), GATE_APP_KEY_FILE
# (as gate-app.sh). Needs node, git, docker, gitleaks.
# Exit codes: 0 PR open with merge-gate success (or WAITING for the customer's approval label), 1 a step failed (one line says which and why), 2 usage or unsafe setup.
case $- in *x*) echo "run-task: refusing to run with xtrace (bash -x / set -x): it could print a secret" >&2; exit 2 ;; esac
set -uo pipefail

usage() { sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 3) )) \
  || { echo "run-task: needs bash 4.3 or newer" >&2; exit 2; }
case "${1-}" in
  setup|--list-scratch) [ $# = 1 ] || usage ;;
  --workspace|--task)
    { [ $# = 4 ] || { [ $# = 5 ] && [ "$5" = --report ]; }; } || usage
    REPORT=""; [ $# = 5 ] && REPORT=report
    # P4: the task id is a fixed shape before anything uses it
    if [ "$1" = --workspace ] && [ "$3" = --task ]; then ID=$4; WS=$2
    elif [ "$1" = --task ] && [ "$3" = --workspace ]; then ID=$2; WS=$4
    else usage; fi
    [[ $ID =~ ^[0-9]+[a-z0-9]*$ ]] && [ ${#ID} -le 20 ] || { echo "run-task: --task must look like 6c or 42" >&2; exit 2; }
    case "$WS" in -*|"") usage ;; esac ;;
  *) usage ;;
esac
if [ -n "${GATE_GITHUB_API+x}" ] && ! [[ $GATE_GITHUB_API =~ ^http://127\.0\.0\.1:[1-9][0-9]{0,4}$ ]]; then
  echo "run-task: GATE_GITHUB_API may only be http://127.0.0.1:<port> (a test override)" >&2; exit 2
fi
if [ -n "${RUNNER_NPM_REGISTRY_API+x}" ] && ! [[ $RUNNER_NPM_REGISTRY_API =~ ^http://127\.0\.0\.1:[1-9][0-9]{0,4}(/[a-z-]{1,30})?$ ]]; then
  echo "run-task: RUNNER_NPM_REGISTRY_API may only be http://127.0.0.1:<port>[/<path>] (a test override)" >&2; exit 2
fi
command -v node >/dev/null 2>&1 || { echo "run-task: preflight: node is not installed (install Node at the version in .nvmrc)" >&2; exit 1; }
HERE=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || exit 2
: "${HOME:?HOME is not set}"
if [ -n "${GATE_APP_KEY_FILE+x}" ]; then KEY_SET=1; KEY=$GATE_APP_KEY_FILE; else KEY_SET=0; KEY="$HOME/.gate-app/key.pem"; fi
if [ -n "${RUNNER_CLAUDE_TOKEN_FILE+x}" ]; then TOK_SET=1; TOK=$RUNNER_CLAUDE_TOKEN_FILE; else TOK_SET=0; TOK="$HOME/.gate-runner/claude-token"; fi
case "${OSTYPE:-}" in msys*|cygwin*) OS=windows ;; *) OS=posix ;; esac
unset GATE_APP_KEY_FILE RUNNER_CLAUDE_TOKEN_FILE
# I3, K5: node starts with an allow-listed environment. Every other exported variable is taken out (`export -n`: not
# passed on, the shell keeps its value): GH_TOKEN, GITHUB_TOKEN, SSH_AUTH_SOCK, GIT_ASKPASS, GIT_* overrides,
# NODE_OPTIONS and the like never reach the runner, so they can't reach an engine container either (which gets a
# fixed environment of its own). gate-check reads the customer's PR with a short-lived App read token that gate-app.sh
# report gives it as GH_TOKEN (task 6fix), never with your own login.
for v in $(compgen -e); do
  case "${v^^}" in
    PATH|HOME|USER|USERNAME|LOGNAME|LANG|LANGUAGE|LC_ALL|LC_CTYPE|LC_MESSAGES|TERM|TZ|TMPDIR|TEMP|TMP|SHELL) ;;
    SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA) ;;
    PROGRAMFILES|COMPUTERNAME|USERDOMAIN|MSYSTEM|XDG_CONFIG_HOME|GH_CONFIG_DIR|HTTPS_PROXY|HTTP_PROXY|NO_PROXY) ;;
    DOCKER_HOST|DOCKER_CONTEXT|DOCKER_CONFIG|DOCKER_CERT_PATH|DOCKER_TLS_VERIFY) ;;
    RUNNER_SCRATCH_ROOT|RUNNER_STEP_TIMEOUT|RUNNER_MAX_COST|RUNNER_ENGINE) ;;
    RUNNER_INSTALL_TIMEOUT|RUNNER_TEST_TIMEOUT|RUNNER_DEP_MIN_AGE_DAYS|RUNNER_MODULES_MAX_MB|RUNNER_TEST_MAX_MB|RUNNER_TEST_MAX_FILES|RUNNER_NPM_REGISTRY_API) ;;
    GATE_GITHUB_API|GATE_API_TIMEOUT|GATE_CHECK_TIMEOUT|GH_API_TIMEOUT|LEAK_CHECK_TIMEOUT|GATE_TEST_*) ;;
    *) export -n "$v" 2>/dev/null ;;
  esac
done
if [ "${1-}" = setup ] || [ "${1-}" = --list-scratch ]; then CMD=${1#--}; set --; else CMD=run; set -- "$WS" "$ID" ${REPORT:+"$REPORT"}; fi
exec node "$HERE/lib/runner.mjs" "$CMD" --os "$OS" --bash "$BASH" --key-set "$KEY_SET" --key "$KEY" \
  --token-set "$TOK_SET" --token "$TOK" -- "$@"
