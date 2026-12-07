# shellcheck shell=bash
# workspace.sh: workspace mode (--workspace <dir> --app <dir>) shared by board.sh, lessons.sh, gate-check.sh and
# verify.sh (task 6a-2, AC3; threat model specs/6a W1.3, W1.9, W4.1-W4.6, W5), used only when a workspace flag is
# given; without the flags those scripts never touch it and behave as before. Pilot-only (not exported): an exported
# copy of the four scripts has no workspace mode (it stops with a usage error).
#
# Two ways in. gate-check.sh sources it (functions and constants only; sourcing runs nothing). verify.sh, board.sh and
# lessons.sh source nothing (verify.sh: db-lock AC34): they run it as a separate process, `bash workspace.sh
# <command> ...`, with the commands listed at the end of this file. Nothing here evaluates repo text: every value read
# from a repo is data (compared, matched against fixed patterns, or written to a temp file).
#
#   ws_args <script> <args...>  parses the arguments of board.sh/lessons.sh: exactly --workspace <dir> --app <dir>.
#   ws_setup <workspace> <app>  checks both dirs (W4.2, W4.3) and sets WS_DIR, WS_APP, WS_FW, WS_CUSTOMER,
#                               WS_APP_REPO and WS_MAIN; returns 0, 2 (usage or setup error) or 1 (origin mismatch),
#                               with the reason in WS_ERR. Never prints.
#   ws_blob <path> <out>        a regular file (mode 100644/100755) of the workspace's main, written to <out>
#                               (W1.3: a symlink or submodule is refused); returns 0, or 1 with WS_ERR.
#   ws_extract_tasks <dest> <kind>  board|lessons: the briefs or lesson files of workspace main, copied as regular
#                               files under <dest>/tasks (symlinks and unsafe paths are reported, never followed).
#   ws_timeout <secs> <out> <cmd...>  runs cmd with stdout+stderr to <out>; 124 when it ran out of time.
#   ws_leak_check <secs> <out> <range> <branch> <deny file> [<pr-text file>]  the framework's leak-check.mjs on the
#                               app clone, in time (ws_timeout's exit codes; leak-check's own otherwise).
#   ws_missing_tools <tool...>  prints node and each given tool that isn't on PATH (W5).
#   ws_pr_fields <json> <text out>  gate-check's reader of a `gh api .../pulls/<n>` answer (W1.7, W2.7).
#
# Workspace layout (templates/workspace/README.md): WORKSPACE at the root of main holds exactly two lines,
# "customer: <id>" and "app: <owner>/<repo>". The app repo holds no WORKSPACE file. Neither dir is the framework.

# Git with the repo's own config unable to run anything (W1.9): no fsmonitor, hooks, attributes file, external diff
# or signature program; replace refs ignored. The same settings go to every child git (verify's tools, gitleaks)
# through GIT_CONFIG_COUNT, which overrides the repo's .git/config.
WS_GIT_OPTS=(-c core.fsmonitor=false -c core.hooksPath=/dev/null -c core.attributesFile=/dev/null -c diff.external=
  -c core.untrackedCache=false -c log.showSignature=false --no-replace-objects)
ws_env() {
  local v
  WS_UNSET=()
  while IFS= read -r v; do unset "$v"; WS_UNSET+=("$v"); done < <(compgen -e | grep '^GIT_' \
    | grep -Ev '^GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL|DATE)$|^GIT_CONFIG_GLOBAL$' || true)
  export GIT_CONFIG_NOSYSTEM=1 GIT_NO_REPLACE_OBJECTS=1 GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0
  export GIT_CONFIG_COUNT=6
  export GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0=false
  export GIT_CONFIG_KEY_1=core.hooksPath GIT_CONFIG_VALUE_1=/dev/null
  export GIT_CONFIG_KEY_2=core.attributesFile GIT_CONFIG_VALUE_2=/dev/null
  export GIT_CONFIG_KEY_3=diff.external GIT_CONFIG_VALUE_3=
  export GIT_CONFIG_KEY_4=core.untrackedCache GIT_CONFIG_VALUE_4=false
  export GIT_CONFIG_KEY_5=log.showSignature GIT_CONFIG_VALUE_5=false
}
wsg() { command git "${WS_GIT_OPTS[@]}" "$@"; }

WS_CUSTOMER_RE='^[a-z0-9][a-z0-9-]{0,38}$'
WS_APP_RE='^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$'
WS_TASK_ID_RE='^[0-9]+[a-z0-9]*$'

# ws_args <script name> <args...>: board.sh and lessons.sh. Sets WS_ARG and APP_ARG, or prints one usage line to
# stderr and returns 2. W4.1: one flag alone, a flag twice, an empty value or a value starting with '-' is an error.
ws_args() {
  local name=$1 nw=0 na=0; shift
  WS_ARG=""; APP_ARG=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --workspace|--app)
        if [ $# -lt 2 ] || [ -z "$2" ]; then echo "$name: $1 needs a value" >&2; return 2; fi
        case "$2" in -*) echo "$name: the value of $1 can't start with '-'" >&2; return 2 ;; esac
        if [ "$1" = --workspace ]; then nw=$((nw + 1)); WS_ARG=$2; else na=$((na + 1)); APP_ARG=$2; fi
        shift 2 ;;
      *) echo "usage: bash scripts/$name [--workspace <dir> --app <dir>]" >&2; return 2 ;;
    esac
  done
  if [ $nw -gt 1 ] || [ $na -gt 1 ]; then echo "$name: --workspace and --app may each be given once" >&2; return 2; fi
  if [ $nw != 1 ] || [ $na != 1 ]; then echo "$name: --workspace and --app go together (both or neither)" >&2; return 2; fi
  return 0
}

ws_real() { (cd -P -- "$1" 2>/dev/null && pwd -P); }
# ws_top <dir>: the dir's git toplevel, resolved like ws_real (so Git Bash's C:/ and /c/ forms compare equal).
ws_top() { local t; t=$(wsg -C "$1" rev-parse --show-toplevel 2>/dev/null) && [ -n "$t" ] && ws_real "$t"; }
ws_common() { local c; c=$(wsg -C "$1" rev-parse --git-common-dir 2>/dev/null) && [ -n "$c" ] && (cd -P -- "$1" && cd -P -- "$c" 2>/dev/null && pwd -P); }
ws_inside() { case "$1/" in "$2/"*) return 0 ;; esac; return 1; }  # $1 is $2 or below it
# ws_is_framework <dir>: ORCHESTRATOR.md and roles/ at the root, in the working tree or the HEAD tree.
ws_is_framework() {
  { [ -f "$1/ORCHESTRATOR.md" ] && [ -d "$1/roles" ]; } && return 0
  wsg -C "$1" cat-file -e HEAD:ORCHESTRATOR.md 2>/dev/null && wsg -C "$1" cat-file -e HEAD:roles 2>/dev/null
}
ws_fail() { WS_ERR=$1; return "${2:-2}"; }

ws_setup() {
  local ws app fw fwc wsc appc text line n_c=0 n_a=0 url u r k d
  WS_ERR=""; WS_DIR=""; WS_APP=""; WS_CUSTOMER=""; WS_APP_REPO=""; WS_MAIN=""
  ws_env
  command -v git >/dev/null 2>&1 || ws_fail "git not found on PATH" 1 || return
  WS_FW=$(ws_real "$(dirname -- "${BASH_SOURCE[0]}")/../..") || ws_fail "can't find the framework checkout" || return
  [ -d "$1" ] || ws_fail "--workspace is not a directory" || return
  [ -d "$2" ] || ws_fail "--app is not a directory" || return
  ws=$(ws_real "$1") && app=$(ws_real "$2") || ws_fail "can't resolve the --workspace or --app dir" || return
  [[ $ws$app$WS_FW != *$'\n'* ]] || ws_fail "--workspace, --app or the framework path holds a newline" || return
  # W4.2: two different repos, neither inside the other, neither the framework.
  [ "$ws" != "$app" ] || ws_fail "--workspace and --app are the same dir" || return
  if ws_inside "$ws" "$app" || ws_inside "$app" "$ws"; then ws_fail "--workspace and --app are nested in each other"; return; fi
  fw=$WS_FW
  for d in "$ws" "$app"; do
    if ws_inside "$d" "$fw" || ws_inside "$fw" "$d" || ws_is_framework "$d"; then
      ws_fail "--workspace or --app is the framework repo (or inside it)"; return
    fi
  done
  [ "$(ws_top "$ws")" = "$ws" ] || ws_fail "--workspace is not the top of a git repository" || return
  [ "$(ws_top "$app")" = "$app" ] || ws_fail "--app is not the top of a git repository" || return
  wsc=$(ws_common "$ws") && appc=$(ws_common "$app") || ws_fail "can't read the git dirs" || return
  fwc=$(ws_common "$fw" || true)
  [ "$wsc" != "$appc" ] || ws_fail "--workspace and --app share one git repository" || return
  { [ "$wsc" != "$fwc" ] && [ "$appc" != "$fwc" ]; } || ws_fail "--workspace or --app shares the framework's git repository" || return
  # The workspace: WORKSPACE on main, a regular file, exactly one customer: and one app: line, nothing else.
  WS_DIR=$ws; WS_APP=$app
  WS_MAIN=$(wsg -C "$ws" rev-parse --verify -q "refs/heads/main^{commit}" 2>/dev/null) && [ -n "$WS_MAIN" ] \
    || ws_fail "--workspace has no main branch" || return
  text=$(mktemp) || ws_fail "can't create a temp file" 1 || return
  if ! ws_blob WORKSPACE "$text"; then rm -f "$text"; ws_fail "--workspace is not a workspace (WORKSPACE on main: $WS_ERR)"; return; fi
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      "customer: "*) n_c=$((n_c + 1)); WS_CUSTOMER=${line#customer: } ;;
      "app: "*) n_a=$((n_a + 1)); WS_APP_REPO=${line#app: } ;;
      "") ;;
      *) n_c=99 ;;
    esac
  done < "$text"
  rm -f "$text"
  if [ $n_c != 1 ] || [ $n_a != 1 ] || ! [[ $WS_CUSTOMER =~ $WS_CUSTOMER_RE ]] || ! [[ $WS_APP_REPO =~ $WS_APP_RE ]]; then
    WS_CUSTOMER=""; WS_APP_REPO=""
    ws_fail "--workspace: WORKSPACE on main must hold exactly one 'customer: <id>' and one 'app: <owner>/<repo>' line"; return
  fi
  # The app: no workspace marker (working tree or HEAD).
  if [ -e "$app/WORKSPACE" ] || [ -L "$app/WORKSPACE" ] || wsg -C "$app" cat-file -e HEAD:WORKSPACE 2>/dev/null; then
    ws_fail "--app holds a WORKSPACE file (flags swapped, or a workspace given as the app)"; return
  fi
  # W4.3: the app clone's origin (and push URL, if set) is the repo the workspace names; no URL rewriting.
  if [ -n "$(wsg -C "$app" config --local --get-regexp '^url\..*insteadof$' 2>/dev/null)" ]; then
    ws_fail "--app: the clone rewrites URLs (url.*.insteadOf), so its origin can't be trusted" 1; return
  fi
  for k in remote.origin.url remote.origin.pushurl; do
    url=$(wsg -C "$app" config --get-all "$k" 2>/dev/null)
    if [ -z "$url" ]; then [ "$k" = remote.origin.url ] && { ws_fail "--app has no origin remote" 1; return; }; continue; fi
    [[ $url != *$'\n'* ]] || { ws_fail "--app: $k is set more than once" 1; return; }
    case "$url" in
      https://github.com/*) u=${url#https://github.com/} ;;
      git@github.com:*) u=${url#git@github.com:} ;;
      ssh://git@github.com/*) u=${url#ssh://git@github.com/} ;;
      *) ws_fail "--app: origin is not a github.com URL" 1; return ;;
    esac
    u=${u%/}; u=${u%.git}
    r=$(printf '%s' "$WS_APP_REPO" | tr 'A-Z' 'a-z'); u=$(printf '%s' "$u" | tr 'A-Z' 'a-z')
    [ "$u" = "$r" ] || { ws_fail "--app: origin is not the repo the workspace names (app: line)" 1; return; }
  done
  return 0
}

# ws_blob <path> <out>: a regular file of workspace main (W1.3, W2.5), never the working tree or another branch.
# ls-tree's record is "<mode> blob <oid>\t<path>".
ws_blob_oid() { local r=${1#* blob }; printf '%s' "${r%%$'\t'*}"; }
ws_blob() {
  local rec mode oid
  rec=$(wsg -C "$WS_DIR" ls-tree -z --full-tree "$WS_MAIN" -- "$1" 2>/dev/null | tr -d '\000') || { WS_ERR="can't be read"; return 1; }
  [ -n "$rec" ] || { WS_ERR="missing"; return 1; }
  [ "${rec#*$'\t'}" = "$1" ] || { WS_ERR="can't be read"; return 1; }
  mode=${rec%% *}
  case "$mode" in 100644|100755) ;; 120000) WS_ERR="is a symlink, not read"; return 1 ;; *) WS_ERR="is not a regular file"; return 1 ;; esac
  oid=$(ws_blob_oid "$rec")
  [[ $oid =~ ^[0-9a-f]{40,64}$ ]] || { WS_ERR="can't be read"; return 1; }
  wsg -C "$WS_DIR" cat-file blob "$oid" > "$2" 2>/dev/null || { WS_ERR="can't be read"; return 1; }
}

# ws_extract_tasks <dest> <board|lessons>: copies tasks/<dir>/TASK_BRIEF.md (board), or tasks/<dir>/lessons.md and
# the frozen archive tasks/lessons.md (lessons), from workspace main into <dest>/tasks. Prints one "<path>: <problem>"
# line per entry it refuses (a symlink, a submodule, an unsafe path) and returns 1 if there was one.
ws_extract_tasks() {
  local dest=$1 kind=$2 rec meta p mode oid rc=0 want
  [ "$(wsg -C "$WS_DIR" cat-file -t "$WS_MAIN:tasks" 2>/dev/null)" = tree ] || return 0  # no tasks/ folder on main
  mkdir -p -- "$dest/tasks" || return 2
  while IFS= read -r -d '' rec; do
    meta=${rec%%$'\t'*}; p=${rec#*$'\t'}; mode=${meta%% *}; oid=${meta##* }
    want=0
    case "$kind:$p" in
      lessons:tasks/lessons.md) want=1 ;;  # the frozen archive, as lessons.sh reads it
      board:tasks/*/TASK_BRIEF.md|lessons:tasks/*/lessons.md) [[ ${p#tasks/} != */*/* ]] && want=1 ;;
    esac
    [ $want = 1 ] || continue
    if ! [[ $p =~ ^tasks/([A-Za-z0-9][A-Za-z0-9._-]*/)?[A-Za-z_]+\.md$ ]] || [[ $p == *..* ]]; then
      printf '%s\n' "tasks/(an unsafe path): not read"; rc=1; continue
    fi
    case "$mode" in
      100644|100755) ;;
      *) printf '%s\n' "$p: is a symlink or not a regular file on workspace main, not read"; rc=1; continue ;;
    esac
    mkdir -p -- "$dest/$(dirname -- "$p")" && wsg -C "$WS_DIR" cat-file blob "$oid" > "$dest/$p" 2>/dev/null \
      || { printf '%s\n' "$p: can't be read"; rc=1; }
  done < <(wsg -C "$WS_DIR" ls-tree -r -z --full-tree "$WS_MAIN" -- tasks 2>/dev/null)
  return $rc
}

# ws_timeout <secs> <out> <cmd...>: stdout and stderr to <out>, stdin closed. Returns cmd's exit code, or 124 when it
# ran longer than <secs> (then it is killed). No coreutils timeout needed (Git Bash, macOS).
# The command runs in its own process group (job control on while it starts), so on a timeout the whole group is
# killed: leak-check's child git processes and gh's children stop too (round 2, review 2).
ws_timeout() {
  local secs=$1 out=$2 pid ticks=0 m=0; shift 2
  case $- in *m*) m=1 ;; esac
  set -m
  "$@" > "$out" 2>&1 < /dev/null &
  pid=$!
  [ $m = 1 ] || set +m
  while kill -0 "$pid" 2>/dev/null; do
    if [ $ticks -ge $((secs * 5)) ]; then
      kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
      sleep 1
      kill -KILL -- "-$pid" 2>/dev/null; kill -KILL "$pid" 2>/dev/null
      wait "$pid" 2>/dev/null; return 124
    fi
    sleep 0.2; ticks=$((ticks + 1))
  done
  wait "$pid"
}
# ws_to_file <file> <cmd...>: runs cmd with its stdout to <file> (stderr stays where it was).
ws_to_file() { local f=$1; shift; "$@" > "$f"; }
# ws_secs <value>: prints it when it is a whole number of seconds from 1 to 3600, else returns 1.
ws_secs() { [[ $1 =~ ^[1-9][0-9]{0,3}$ ]] && [ "$1" -le 3600 ] && printf '%s' "$1"; }

# ws_leak_timeout: seconds leak-check may run (LEAK_CHECK_TIMEOUT, 1-3600, default 600); prints nothing and returns 1
# on a malformed value (the caller FAILs).
ws_leak_timeout() { ws_secs "${LEAK_CHECK_TIMEOUT:-600}"; }

# ws_leak_check <secs> <out> <base>..<head> <branch> <deny file> [<pr-text file>]
ws_leak_check() {
  local secs=$1 out=$2 range=$3 branch=$4 deny=$5 text=${6-}
  if [ -n "$text" ]; then
    ws_timeout "$secs" "$out" node "$WS_FW/scripts/leak-check.mjs" "$WS_APP" "$range" --branch "$branch" \
      --workspace-deny "$deny" --pr-text "$text"
  else
    ws_timeout "$secs" "$out" node "$WS_FW/scripts/leak-check.mjs" "$WS_APP" "$range" --branch "$branch" --workspace-deny "$deny"
  fi
}

ws_missing_tools() {
  local t
  for t in node "$@"; do command -v "$t" >/dev/null 2>&1 || printf '%s\n' "$t"; done
}

# ws_pr_fields <json file> <text out>: prints OK, number, state, base repo, head repo ("-" when gone), head sha, base
# sha, head ref (one per line), and writes the title and body to <text out>; or prints "ERR <what>". The JSON is data:
# it is parsed, checked against fixed patterns and never evaluated.
ws_pr_fields() {
  node - "$1" "$2" <<'JS'
const fs = require("fs");
const [file, textOut] = process.argv.slice(2);
const no = (why) => { console.log(`ERR ${why}`); process.exit(0); };
let j;
try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch { no("the answer is not JSON"); }
const get = (path) => path.split(".").reduce((a, k) => (a !== null && typeof a === "object" ? a[k] : undefined), j);
const str = (path, re) => { const v = get(path); if (typeof v !== "string" || !re.test(v)) no(`${path} is missing or malformed`); return v; };
const plain = /^[^\x00-\x1f\x7f]{1,255}$/;
if (!Number.isSafeInteger(get("number"))) no("number is missing or malformed");
const state = str("state", /^[a-z]+$/);
const baseRepo = str("base.repo.full_name", /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/);
const headRepo = get("head.repo") === null ? "-" : str("head.repo.full_name", /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/);
const head = str("head.sha", /^[0-9a-fA-F]{40}$/).toLowerCase();
const base = str("base.sha", /^[0-9a-fA-F]{40}$/).toLowerCase();
const ref = str("head.ref", plain);
const title = get("title"), body = get("body");
if (typeof title !== "string") no("title is missing or malformed");
if (body !== null && typeof body !== "string") no("body is malformed");
fs.writeFileSync(textOut, `${title}\n\n${body ?? ""}\n`);
console.log(["OK", get("number"), state, baseRepo, headRepo, head, base, ref].join("\n"));
JS
}

# ---------- run as a command: bash scripts/lib/workspace.sh <command> ... ----------
# For callers that source nothing (verify.sh, board.sh, lessons.sh). Output is data for the caller, never code.
#   setup <workspace> <app>   ws_setup. Exit 0: prints WS_DIR, WS_APP, WS_FW and WS_MAIN (one per line), then one
#                             "unset <GIT_ name>" or "export <GIT_ name>=<value>" line per setting of ws_env, for the
#                             caller to apply. Otherwise prints WS_ERR and exits with ws_setup's code.
#   blob <ws dir> <main sha> <path> <out>   ws_blob; on failure prints WS_ERR, exit 1.
#   secs <value>              ws_secs.
#   leak-check <app dir> <secs> <out> <range> <branch> <deny file> [<pr-text file>]   ws_leak_check.
#   tasks <script name> <board|lessons> <dest> <args...>   board.sh/lessons.sh: ws_args, ws_setup and
#                             ws_extract_tasks, messages on stderr; exit 0, 10 (some entries refused, listed) or the
#                             error's exit code.
ws_main() {
  local cmd=${1-} rc name kind dest out v
  shift || true
  case "$cmd" in
    setup)
      ws_setup "${1-}" "${2-}"; rc=$?
      if [ $rc != 0 ]; then printf '%s\n' "$WS_ERR"; return $rc; fi
      printf '%s\n' "$WS_DIR" "$WS_APP" "$WS_FW" "$WS_MAIN"
      for v in "${WS_UNSET[@]}"; do printf 'unset %s\n' "$v"; done
      while IFS= read -r v; do printf 'export %s=%s\n' "$v" "${!v}"; done < <(compgen -e | grep -E '^GIT_(CONFIG_(NOSYSTEM|COUNT|KEY_[0-9]+|VALUE_[0-9]+)|NO_REPLACE_OBJECTS|OPTIONAL_LOCKS|TERMINAL_PROMPT)$')
      ;;
    blob)
      [ $# = 4 ] || return 2
      ws_env; WS_DIR=$1; WS_MAIN=$2
      ws_blob "$3" "$4" || { printf '%s\n' "$WS_ERR"; return 1; } ;;
    secs) ws_secs "${1-}" ;;
    leak-check)
      [ $# -ge 6 ] || return 2
      ws_env; WS_APP=$1; shift
      WS_FW=$(ws_real "$(dirname -- "${BASH_SOURCE[0]}")/../..") || return 3
      ws_leak_check "$@" ;;
    tasks)
      name=${1-}; kind=${2-}; dest=${3-}; shift 3 || return 2
      ws_args "$name" "$@" || return 2
      ws_setup "$WS_ARG" "$APP_ARG"; rc=$?
      [ $rc = 0 ] || { echo "$name: $WS_ERR" >&2; return $rc; }
      out=$(ws_extract_tasks "$dest" "$kind"); rc=$?
      [ $rc -le 1 ] || { echo "$name: can't copy the workspace's tasks/" >&2; return 2; }
      [ -n "$out" ] && printf '%s\n' "$out" | sed "s/^/$name: /" >&2
      [ $rc = 0 ] || return 10 ;;
    *) echo "workspace.sh: unknown command" >&2; return 2 ;;
  esac
}
if [ "${BASH_SOURCE[0]}" = "$0" ]; then ws_main "$@"; exit $?; fi
