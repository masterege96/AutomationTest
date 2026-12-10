#!/usr/bin/env bash
# onboard-customer.sh: checks one CUSTOMER app repo and records it for the one GitHub App (task 6b; reworked in task
# 6fix, tasks/decisions/2026-12-10-6fix-customer-in-charge.md). The customer owns the repo (their own account or their
# organization), installs the App on it with "Only select repositories" and sets up its safety rules themselves. This
# only READS the repo, through short-lived App tokens: no gh login, no admin rights, nothing in the repo changes.
#
#   bash scripts/onboard-customer.sh <owner>/<repo> [--merge manual|auto] [--dry-run]
#
# Stops on any doubt: the repo is not a fork, archived, renamed, a workspace or the framework; the App is installed on
# the account that owns it, on selected repos only, with no workspace or the framework among them. Then reads the
# customer's safety rules and prints what is missing as the customer's checklist. REQUIRED (not recorded without):
#   - the default branch requires the merge-gate check from this App (branch protection or a ruleset)
#   - no ruleset lets an app or a role bypass the pull request rule on the default branch
#   - the labels destructive-approved and risky-approved exist (the customer adds them; scripts/lib/approval.mjs)
# Advice (printed, not required): pull request rule, no force push or deletion, a tag ruleset, Actions' workflow token
# read-only; a WARN for workflows a push token could start (tags, releases, create, repository_dispatch).
# --merge: the customer's choice, manual (the customer merges each PR; the default) or auto (the App merges once
# merge-gate passes and the customer's own rules allow it). Recorded with the repo's id in repos.json next to the key.
# --dry-run checks and reports, records nothing. Key: GATE_APP_KEY_FILE (default ~/.gate-app/key.pem).
# Exit codes: 0 done, 1 a check or call failed or a required item is missing, 2 usage.
case $- in *x*) echo "onboard-customer: refusing to run with xtrace (bash -x / set -x)" >&2; exit 2 ;; esac
set -uo pipefail

usage() { sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 3) )) \
  || { echo "onboard-customer: needs bash 4.3 or newer" >&2; exit 2; }
REPO_RE='^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$' # = WS_APP_RE in scripts/lib/workspace.sh
[ $# -ge 1 ] && [ $# -le 4 ] && [[ $1 =~ $REPO_RE ]] || usage
for a in "${@:2}"; do case $a in --dry-run|--merge|manual|auto) ;; *) usage ;; esac; done
if [ -n "${GATE_GITHUB_API+x}" ] && ! [[ $GATE_GITHUB_API =~ ^http://127\.0\.0\.1:[1-9][0-9]{0,4}$ ]]; then
  echo "onboard-customer: GATE_GITHUB_API may only be http://127.0.0.1:<port> (a test override)" >&2; exit 2
fi
command -v node >/dev/null 2>&1 || { echo "onboard-customer: node is not installed (install Node at the version in .nvmrc)" >&2; exit 1; }
HERE=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || exit 2
if [ -n "${GATE_APP_KEY_FILE+x}" ]; then KEY_SET=1; KEY=$GATE_APP_KEY_FILE
else KEY_SET=0; KEY="${HOME:?HOME is not set}/.gate-app/key.pem"; fi
case "${OSTYPE:-}" in msys*|cygwin*) OS=windows ;; *) OS=posix ;; esac
unset GATE_APP_KEY_FILE
# K4, K5, U4: node starts with an allow-listed environment. Every other exported variable is taken out of the environment (not passed on
# argv, so no value is shown in a process list; `export -n`, so a name the shell also uses, such as OS on Windows, keeps
# its value here): what an agent's or a runner's environment adds (tokens such as
# GITHUB_TOKEN or ACTIONS_*, NODE_OPTIONS, NODE_DEBUG, NODE_TLS_REJECT_UNAUTHORIZED, NODE_EXTRA_CA_CERTS,
# NODE_USE_ENV_PROXY, GIT_* overrides) never reaches the process that holds the key. Kept: what node, git, gh (your
# login, for create, onboarding and gate-check's read) and Windows need, the GATE_* settings, and GATE_TEST_* (names
# used only by the tests' fakes; never read by the scripts).
for v in $(compgen -e); do
  case "${v^^}" in
    PATH|HOME|USER|USERNAME|LOGNAME|LANG|LANGUAGE|LC_ALL|LC_CTYPE|LC_MESSAGES|TERM|TZ|TMPDIR|TEMP|TMP|SHELL) ;;
    SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA) ;;
    PROGRAMFILES|COMPUTERNAME|USERDOMAIN|MSYSTEM|XDG_CONFIG_HOME|GH_CONFIG_DIR|GH_TOKEN|HTTPS_PROXY|HTTP_PROXY|NO_PROXY) ;;
    GATE_GITHUB_API|GATE_API_TIMEOUT|GATE_CHECK_TIMEOUT|GATE_CREATE_WAIT|GH_API_TIMEOUT|LEAK_CHECK_TIMEOUT|GATE_TEST_*) ;;
    *) export -n "$v" 2>/dev/null ;; # not passed on; the shell keeps its own value (Windows exports OS)
  esac
done
exec node "$HERE/lib/gate-app.mjs" onboard --os "$OS" --key-set "$KEY_SET" --key "$KEY" --bash "$BASH" -- "$@"
