#!/usr/bin/env bash
# gate-app.sh: the one GitHub App that guards every customer app repo (task 6b, phase 6b of the new model). Run on the
# person's own computer, never by an agent. The work is done by scripts/lib/gate-app.mjs (node), so the App key, the
# App token and installation tokens never pass through bash (threat model specs/6b K4, K5).
#
#   bash scripts/gate-app.sh create
#       makes the App from a manifest (you click "Create GitHub App" in the browser); the key goes from GitHub's
#       answer straight into the key file (owner-only, outside every git repo; never overwritten). A second run checks
#       the App and changes nothing.
#   TOKEN=$(bash scripts/gate-app.sh token push <owner>/<repo>)
#       one push token (contents + pull requests write, that one repo, 1 hour) on stdout; refused when stdout is a
#       terminal. There is no "token gate".
#   TOKEN=$(bash scripts/gate-app.sh token read <owner>/<repo>)
#       one read token (contents + pull requests read, that one repo, 1 hour), the same way: the runner clones and
#       fetches the customer's repo with it (task 6fix), so a private customer repo needs no login of the operator's
#   bash scripts/gate-app.sh report <owner>/<repo> <head-sha> pass|fail <summary-file> \
#        --workspace <workspace dir> --app <app clone> --pr <number>
#       runs scripts/gate-check.sh in workspace mode itself and posts the merge-gate check run on <head-sha>:
#       success only when you asked pass AND gate-check PASSed on that head; failure otherwise. When the customer
#       chose automatic merging for the repo (onboard-customer.sh --merge auto), a success is then merged by the App
#       into the customer's own repo, if the customer's own rules allow it; else the PR stays open for the customer.
#
# Key: GATE_APP_KEY_FILE (absolute path; default ~/.gate-app/key.pem). The App record (app.json), the onboarded repos
# (repos.json) and report's lock files sit in the same folder. Needs node; `create` also needs gh (your login).
# Exit codes: 0 done, 1 a check or call failed, 2 usage or unsafe environment (xtrace, terminal stdout, bad override).
case $- in *x*) echo "gate-app: refusing to run with xtrace (bash -x / set -x): it could print a secret" >&2; exit 2 ;; esac
set -uo pipefail

usage() { sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 3) )) \
  || { echo "gate-app: needs bash 4.3 or newer" >&2; exit 2; }
REPO_RE='^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$' # = WS_APP_RE in scripts/lib/workspace.sh

case "${1-}" in
  create) [ $# = 1 ] || usage ;;
  token)
    [ "${2-}" = gate ] && { echo "gate-app: there is no 'token gate': the gate token is made only inside 'report' and never printed" >&2; exit 2; }
    { [ $# = 3 ] && { [ "$2" = push ] || [ "$2" = read ]; } && [[ $3 =~ $REPO_RE ]]; } || usage
    [ -t 1 ] && { echo "gate-app: stdout is a terminal: capture the token (TOKEN=\$(...)); it is never shown on screen" >&2; exit 2; } ;;
  report) [ $# = 11 ] || usage ;;
  *) usage ;;
esac
# U4: the only override is a loopback test API
if [ -n "${GATE_GITHUB_API+x}" ] && ! [[ $GATE_GITHUB_API =~ ^http://127\.0\.0\.1:[1-9][0-9]{0,4}$ ]]; then
  echo "gate-app: GATE_GITHUB_API may only be http://127.0.0.1:<port> (a test override)" >&2; exit 2
fi
command -v node >/dev/null 2>&1 || { echo "gate-app: node is not installed (install Node at the version in .nvmrc)" >&2; exit 1; }
HERE=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || exit 2
# K1, K5: the key's path, then the variable is gone before any child process starts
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
exec node "$HERE/lib/gate-app.mjs" "$1" --os "$OS" --key-set "$KEY_SET" --key "$KEY" --bash "$BASH" -- "${@:2}"
