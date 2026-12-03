#!/usr/bin/env bash
# db-lock.sh: one local test job at a time (task 4g).
#
# Every worktree of this repository shares one local Supabase stack. A test job that can touch it runs only while it
# holds the local test lock; a second job waits, then stops with "database busy" and the holder's details.
#
# Usage:
#   bash scripts/db-lock.sh run -- <command...>   take the lock, run <command> with DB_LOCK_TOKEN set, release it
#   bash scripts/db-lock.sh status                 who holds the lock (PID, host, worktree, command, age), lock path
#   bash scripts/db-lock.sh restart-stack          under the lock: stop the local stack and start it from this
#                                                  worktree (keeps the data), record that, release the lock
#   Used by scripts/verify.sh only:
#     run --verify --log-dir <dir> -- <command...>  as run; a busy or unusable lock ends with a verify.sh FAIL line
#     held           exit 0 when DB_LOCK_TOKEN holds the lock, 1 when not (prints nothing)
#     stack-origin   print "ok <path>", "bad <path>", "unknown" or "none" (where the running stack was started from)
#     record-origin  (holder only) record this worktree as the place the stack was started from
#     origin-warn    print one WARN line when the stack runs and was started from an unacceptable place
#
# Env:
#   DB_LOCK_WAIT_SECONDS  how long a second job waits for the lock: whole seconds 0-3600, default 600 (0 = no wait).
#                         The only setting; nothing switches the lock off.
#   DB_LOCK_TOKEN         set by run for <command>. A nested run, verify.sh, vitest.config.ts and playwright.config.ts
#                         count as the holder only when its SHA-256 equals the holder record's token_sha256.
#                         Never print or copy it.
#
# Exit codes: run = <command>'s own code (130 after SIGINT, 143 after SIGTERM, 129 after SIGHUP); 2 = usage error;
#   75 = database busy (waited DB_LOCK_WAIT_SECONDS); 1 = the lock can't be used (a symlink at its path, the holder
#   record could not be written, not inside a git repository) or restart-stack's start failed.
#
# Where: <git common dir>/local-test-lock (a directory, mode 0700; holder record: its file "holder"), the breaker
#   <git common dir>/local-test-lock.breaker, the stack origin record <git common dir>/local-stack-origin. The git
#   common dir is the same for every worktree of one repository (GIT_DIR, GIT_COMMON_DIR, GIT_WORK_TREE and
#   GIT_INDEX_FILE are ignored). `status` prints the absolute lock path.
#
# Stale lock (removed automatically, only while holding the breaker): the holder record names this host (same host
#   name, `uname -s` and `uname -r`) and its PID is not running; or the lock has no holder record and is older than
#   60 seconds. A lock from another host (WSL and Git Bash count as different hosts) or with a malformed holder record
#   is never removed automatically: `status` names it; remove it by hand when no job runs.
#
# What this can't catch:
#   - a raw supabase CLI call typed outside this script (`npx supabase` with start, stop or a database reset);
#   - a second clone of the repository (its own git dir) sharing the same stack;
#   - a test runner started with another config file (`--config` / `-c`);
#   - PID reuse (more likely on Windows) making a dead holder look alive: `status` names the lock path; the person
#     removes it by hand.

set -uo pipefail
unset CDPATH

SELF="${BASH_SOURCE[0]}"
MODE=""          # run | verify | restart | status
OUT_FD=2         # where this script's own messages go (stdout for verify mode, status and restart-stack)
OWN=0            # 1 while this process holds the lock it took
BREAKER_OWN=0
RECORD_WRITTEN=0  # 1 once this job's holder record is in place
MY_HASH=""
TOKEN_RE='^[0-9a-f]{32,128}$'
HASH_RE='^[0-9a-f]{64}$'
PID_RE='^[1-9][0-9]{0,9}$'
TIME_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'

usage() {
  awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$SELF" >&2
  exit 2
}
usage_error() { printf 'usage error: %s\n' "$1" >&2; drop_unused_log_dir; exit 2; }
# verify mode: the log dir verify.sh made for this run is removed again (rmdir: only while still empty) when the
# run stops before verify.sh's checks start (busy, unusable lock, usage error).
VERIFY_LOG_DIR=""
drop_unused_log_dir() { [ -n "$VERIFY_LOG_DIR" ] && rmdir -- "${VERIFY_LOG_DIR:?}" 2>/dev/null; return 0; }
say() { printf '%s\n' "$*" >&"$OUT_FD"; }

# A FAIL that stops the script: in verify mode it ends with verify.sh's summary line and exit 1.
fatal() {
  say "$1"
  if [ "$MODE" = verify ]; then say ""; say "verify.sh: FAIL ${2:-could not take the local test lock}"; fi
  drop_unused_log_dir
  exit 1
}

# ---------- small helpers (no value is ever run as code) ----------
# Control characters (bytes < 0x20 and 0x7F) become "?".
sanitize() { local LC_ALL=C; local s=$1; printf '%s' "${s//[[:cntrl:]]/?}"; }
now_epoch() { date +%s; }
now_iso() { date -u +%Y-%m-%dT%H:%M:%SZ; }
is_windows() { case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }

sha256_hex() {   # the value goes to the hash tool on stdin, never on a command line
  local out
  if command -v sha256sum >/dev/null 2>&1; then out=$(printf '%s' "$1" | sha256sum)
  elif command -v shasum >/dev/null 2>&1; then out=$(printf '%s' "$1" | shasum -a 256)
  elif command -v openssl >/dev/null 2>&1; then out=$(printf '%s' "$1" | openssl dgst -sha256 -r)
  else return 1; fi
  out=${out%% *}
  local LC_ALL=C
  [[ $out =~ $HASH_RE ]] || return 1
  printf '%s' "$out"
}

new_token() {    # 256 bits from /dev/urandom as lowercase hex
  local t
  t=$(od -An -N32 -tx1 /dev/urandom 2>/dev/null | tr -d ' \n\r\t')
  local LC_ALL=C
  [[ $t =~ $TOKEN_RE ]] || return 1
  printf '%s' "$t"
}

mtime_of() {     # GNU stat (Linux, Git Bash), then BSD stat
  local m
  m=$(stat -c %Y -- "$1" 2>/dev/null) || m=$(stat -f %m -- "$1" 2>/dev/null) || return 1
  [[ $m =~ ^[0-9]{1,12}$ ]] || return 1
  printf '%s' "$m"
}
age_of() {       # seconds since the path's mtime (negative when the mtime is in the future)
  local m
  m=$(mtime_of "$1") || return 1
  printf '%s' "$(( $(now_epoch) - 10#$m ))"
}
epoch_of_iso() { # input already matched TIME_RE
  date -u -d "$1" +%s 2>/dev/null || date -u -j -f '%Y-%m-%dT%H:%M:%SZ' "$1" +%s 2>/dev/null
}
age_text() {     # holder age from its ISO start time
  local e a
  e=$(epoch_of_iso "$1") && [[ $e =~ ^[0-9]{1,12}$ ]] || { printf 'unknown'; return; }
  a=$(( $(now_epoch) - 10#$e ))
  if [ "$a" -lt 0 ]; then printf '0 s'
  elif [ "$a" -lt 120 ]; then printf '%s s' "$a"
  else printf '%s min' "$(( a / 60 ))"; fi
}

# Physical path of an existing directory (symlinks resolved); on Windows also lower case, so /c/x = C:/x = C:\x.
canon_dir() {
  local p=$1 out
  if is_windows && command -v cygpath >/dev/null 2>&1; then p=$(cygpath -u -- "$p" 2>/dev/null) || return 1; fi
  out=$(cd -P -- "$p" 2>/dev/null && pwd -P) || return 1
  if is_windows; then out=$(printf '%s' "$out" | tr '[:upper:]' '[:lower:]'); fi
  printf '%s' "$out"
}

# git without the variables that could move the lock to another repository (AC31)
git_clean() { ( unset GIT_DIR GIT_COMMON_DIR GIT_WORK_TREE GIT_INDEX_FILE; git "$@" ); }

resolve_paths() {
  local common top
  common=$(git_clean rev-parse --git-common-dir 2>/dev/null) && [ -n "$common" ] \
    || fatal "db-lock.sh: not inside a git repository (the local test lock lives in the git common dir)"
  common=$(cd -P -- "$common" 2>/dev/null && pwd -P) || fatal "db-lock.sh: cannot resolve the git common dir"
  LOCK="$common/local-test-lock"
  BREAKER="$common/local-test-lock.breaker"
  ORIGIN="$common/local-stack-origin"
  HOLDER="$LOCK/holder"
  top=$(git_clean rev-parse --show-toplevel 2>/dev/null) && top=$(cd -P -- "$top" 2>/dev/null && pwd -P) || top=$(pwd -P)
  WORKTREE=$(sanitize "$top")
  HOST_NAME=$(sanitize "$(uname -n)")
  OS_NAME=$(sanitize "$(uname -s)")
  KERNEL=$(sanitize "$(uname -r)")
}

# A symlink (or anything but a directory) at the lock or breaker path is never followed, read or deleted.
check_lock_paths() {
  local p
  for p in "$LOCK" "$BREAKER"; do
    if [ -L "$p" ]; then fatal "the local test lock path is a symlink: $p; remove it by hand" "the local test lock path is a symlink"; fi
    if [ -e "$p" ] && [ ! -d "$p" ]; then fatal "the local test lock path is not a directory: $p; remove it by hand" "the local test lock path is not a directory"; fi
  done
}

validate_wait() {
  local v=${DB_LOCK_WAIT_SECONDS:-600}
  local LC_ALL=C
  if ! [[ $v =~ ^[0-9]{1,4}$ ]] || [ "$((10#$v))" -gt 3600 ]; then
    usage_error "DB_LOCK_WAIT_SECONDS must be a whole number of seconds from 0 to 3600"
  fi
  WAIT=$((10#$v))
}

# ---------- holder record ----------
# One "key=value" line per field. Read with exact keys; a missing, duplicate or unknown key, a bad PID, hash or time
# makes it malformed (held, never removed). Sets R_STATE (none | ok | malformed), R_RAW and R_<field>.
RECORD_KEYS="token_sha256 pid host os kernel worktree started command log_dir"
read_record() {
  R_STATE=none; R_RAW=""; R_HASH=""; R_PID=""; R_HOST=""; R_OS=""; R_KERNEL=""; R_WORKTREE=""; R_STARTED=""
  R_COMMAND=""; R_LOGDIR=""
  if [ -L "$HOLDER" ]; then R_STATE=malformed; return; fi
  [ -e "$HOLDER" ] || return 0
  if [ ! -f "$HOLDER" ]; then R_STATE=malformed; return; fi
  R_RAW=$(cat -- "$HOLDER" 2>/dev/null) || { R_STATE=malformed; return; }
  R_STATE=malformed
  local line key val seen=" " k rest="$R_RAW"$'\n'
  while [ -n "$rest" ]; do     # line by line without a here-string (no temp file, works with any TMPDIR)
    line=${rest%%$'\n'*}; rest=${rest#*$'\n'}
    case $line in *=*) ;; *) return ;; esac
    key=${line%%=*}; val=$(sanitize "${line#*=}")
    case $seen in *" $key "*) return ;; esac
    seen="$seen$key "
    case $key in
      token_sha256) R_HASH=$val ;; pid) R_PID=$val ;; host) R_HOST=$val ;; os) R_OS=$val ;; kernel) R_KERNEL=$val ;;
      worktree) R_WORKTREE=$val ;; started) R_STARTED=$val ;; command) R_COMMAND=$val ;; log_dir) R_LOGDIR=$val ;;
      *) return ;;
    esac
  done
  for k in $RECORD_KEYS; do case $seen in *" $k "*) ;; *) return ;; esac; done
  local LC_ALL=C
  [[ $R_HASH =~ $HASH_RE ]] && [[ $R_PID =~ $PID_RE ]] && [[ $R_STARTED =~ $TIME_RE ]] || return 0
  R_STATE=ok
}

write_record() {   # $1 = masked command, $2 = log dir; temp file in the lock dir, then renamed into place
  local tmp
  tmp=$(umask 077; mktemp "$LOCK/holder.tmp.XXXXXXXXXX" 2>/dev/null) || return 1
  printf 'token_sha256=%s\npid=%s\nhost=%s\nos=%s\nkernel=%s\nworktree=%s\nstarted=%s\ncommand=%s\nlog_dir=%s\n' \
    "$MY_HASH" "$$" "$HOST_NAME" "$OS_NAME" "$KERNEL" "$WORKTREE" "$(now_iso)" "$1" "$(sanitize "$2")" >"$tmp" \
    || return 1
  chmod 600 "$tmp" 2>/dev/null
  mv -f -- "$tmp" "$HOLDER" || return 1
  RECORD_WRITTEN=1
}

# Masked copy of a command for the record (AC35): NAME=value -> NAME=***, URL userinfo -> ***, words with "bearer" or
# "authorization" -> ***, the word after a flag naming pass/token/secret/key/auth/credential -> ***; cut at 300 chars.
mask_command() {
  local out="" w m lw name pre post auth hide_next=0
  for w in "$@"; do
    w=$(sanitize "$w"); lw=${w,,}
    if [ "$hide_next" = 1 ]; then
      m='***'; hide_next=0
    else
      case $lw in
        *bearer*|*authorization*) m='***' ;;
        *=*) m="${w%%=*}=***" ;;
        *) m=$w ;;
      esac
      case $m in
        *://*@*)
          pre=${m%%://*}; post=${m#*://}; auth=${post%%[/?#]*}
          case $auth in *@*) m="$pre://***@${auth##*@}${post#"$auth"}" ;; esac ;;
      esac
      case $lw in
        -*=*) ;;
        -*) name=${lw#-}; name=${name#-}
            case $name in *pass*|*token*|*secret*|*key*|*auth*|*credential*) hide_next=1 ;; esac ;;
      esac
    fi
    out="$out${out:+ }$m"
  done
  printf '%s' "${out:0:300}"
}

# ---------- holding, taking, releasing ----------
holding() {
  local t=${DB_LOCK_TOKEN:-} h
  local LC_ALL=C
  [[ $t =~ $TOKEN_RE ]] || return 1
  [ -L "$LOCK" ] && return 1
  [ -d "$LOCK" ] || return 1
  read_record
  [ "$R_STATE" = ok ] || return 1
  h=$(sha256_hex "$t") || return 1
  [ "$h" = "$R_HASH" ]
}

pid_alive() {   # $1 matched PID_RE
  kill -0 "$1" 2>/dev/null && return 0
  ps -p "$1" >/dev/null 2>&1 && return 0
  return 1
}

is_stale() {    # uses the R_* fields of the last read_record
  local a
  case $R_STATE in
    ok) [ "$R_HOST" = "$HOST_NAME" ] && [ "$R_OS" = "$OS_NAME" ] && [ "$R_KERNEL" = "$KERNEL" ] && ! pid_alive "$R_PID" ;;
    none) a=$(age_of "$LOCK") && [ "$a" -gt 60 ] ;;
    *) return 1 ;;
  esac
}

take_breaker() {
  local a
  check_lock_paths
  if mkdir -- "$BREAKER" 2>/dev/null; then BREAKER_OWN=1; return 0; fi
  if a=$(age_of "$BREAKER") && [ "$a" -gt 60 ]; then      # a breaker left by a crashed job
    rm -rf -- "${BREAKER:?}"
    if mkdir -- "$BREAKER" 2>/dev/null; then BREAKER_OWN=1; return 0; fi
  fi
  return 1
}
release_breaker() {
  [ "$BREAKER_OWN" = 1 ] || return 0
  BREAKER_OWN=0
  [ -L "$BREAKER" ] || rm -rf -- "${BREAKER:?}"
}

# Remove a lock judged stale, only under the breaker and only if the record re-read there is byte-identical (AC33).
break_stale() {
  local judged_state=$R_STATE judged_raw=$R_RAW removed=1
  take_breaker || return 1
  read_record
  if [ "$R_STATE" = "$judged_state" ] && [ "$R_RAW" = "$judged_raw" ] && is_stale; then
    if [ "$R_STATE" = ok ]; then
      say "removed a stale local test lock (pid $R_PID on $R_HOST, $R_WORKTREE, since $R_STARTED)"
    else
      say "removed a stale local test lock (no holder record, older than 60 seconds)"
    fi
    rm -rf -- "${LOCK:?}"
    removed=0
  fi
  release_breaker
  return "$removed"
}

try_take() {    # $1 = masked command, $2 = log dir
  local attempt vanished=0
  for attempt in 1 2 3; do
    check_lock_paths
    if (umask 077; mkdir -- "$LOCK") 2>/dev/null; then
      OWN=1
      if ! write_record "$1" "$2"; then
        OWN=0
        rm -rf -- "${LOCK:?}"
        fatal "could not write the local test lock record in $LOCK; nothing was run" "could not write the local test lock record"
      fi
      return 0
    fi
    if [ ! -d "$LOCK" ]; then
      # The holder released between our mkdir and this check: try again. Nothing at the path twice in a row
      # means mkdir itself fails (permissions).
      [ "$vanished" = 0 ] || fatal "could not create the local test lock at $LOCK"
      vanished=1
      continue
    fi
    vanished=0
    read_record
    is_stale || return 1
    break_stale || return 1
  done
  return 1
}

busy() {
  read_record
  case $R_STATE in
    ok)
      say "database busy: the local test lock is held by pid $R_PID on $R_HOST since $R_STARTED ($R_WORKTREE: $R_COMMAND); held for $(age_text "$R_STARTED")"
      local base=${R_WORKTREE%/}; base=${base##*/}
      SUMMARY="database busy (held by pid $R_PID since $R_STARTED, worktree $base)" ;;
    malformed)
      say "database busy: the local test lock is held (malformed holder record; remove $LOCK by hand if no job is running)"
      SUMMARY="database busy (held by an unknown job: malformed holder record)" ;;
    *)
      say "database busy: the local test lock is held (no holder record yet)"
      SUMMARY="database busy (held by an unknown job)" ;;
  esac
  if [ "$MODE" = verify ]; then say ""; say "verify.sh: FAIL $SUMMARY"; drop_unused_log_dir; exit 1; fi
  exit 75
}

acquire() {     # $1 = masked command, $2 = log dir. Waits up to WAIT seconds, sleeping 1 s between attempts.
  local slept=0 start
  start=$(now_epoch)
  while :; do
    try_take "$1" "$2" && return 0
    if [ "$slept" -ge "$WAIT" ] || [ $(( $(now_epoch) - start )) -gt "$WAIT" ]; then busy; fi
    sleep 1
    slept=$((slept + 1))
  done
}

release() {     # only a lock whose record still carries this job's token hash (AC7)
  [ "$OWN" = 1 ] || return 0
  OWN=0
  [ -L "$LOCK" ] && return 0
  read_record
  if [ "$R_STATE" = ok ] && [ "$R_HASH" = "$MY_HASH" ]; then
    rm -rf -- "${LOCK:?}"
  elif [ "$R_STATE" = none ] && [ "$RECORD_WRITTEN" = 0 ]; then
    # Stopped (a signal) between this job's mkdir and its record: the dir is still ours and has no record. Remove
    # only our own temp record files (plain files), then the dir with rmdir, which never removes a non-empty dir.
    rm -f -- "$LOCK"/holder.tmp.* 2>/dev/null
    rmdir -- "${LOCK:?}" 2>/dev/null
  else
    say "the local test lock was replaced by another job while this one ran; left it in place: $LOCK"
  fi
}

on_exit() { release_breaker; release; }

start_holding() {   # $1 = masked command, $2 = log dir; exports this job's own token for its children (AC30)
  local token
  token=$(new_token) || fatal "db-lock.sh: could not read random bytes from /dev/urandom"
  MY_HASH=$(sha256_hex "$token") || fatal "db-lock.sh: no sha256sum, shasum or openssl found"
  trap on_exit EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP
  acquire "$1" "$2"
  export DB_LOCK_TOKEN="$token"
}

# ---------- stack origin ----------
resolve_sb() { if command -v supabase >/dev/null 2>&1; then SB=(supabase); else SB=(npx --no-install supabase); fi; }
stack_running() { resolve_sb; ( cd -- "$WORKTREE" 2>/dev/null; "${SB[@]}" status >/dev/null 2>&1 ); }

templates_ok() {   # every content_path in <dir>/supabase/config.toml exists under <dir>
  local dir=$1 cfg="$1/supabase/config.toml" line p f re='^[[:space:]]*content_path[[:space:]]*=[[:space:]]*"([^"]*)"'
  [ -f "$cfg" ] || return 1
  while IFS= read -r line || [ -n "$line" ]; do
    [[ $line =~ $re ]] || continue
    p=${BASH_REMATCH[1]}
    case $p in /*|[A-Za-z]:*) f=$p ;; *) f="$dir/${p#./}" ;; esac
    [ -f "$f" ] || return 1
  done <"$cfg"
  return 0
}

# Sets O_STATE (ok | bad | unknown | none) and O_PATH. The recorded path is only tested and compared, never run.
stack_origin_state() {
  O_STATE=none; O_PATH=""
  if [ -L "$ORIGIN" ]; then O_STATE=unknown; return; fi
  [ -e "$ORIGIN" ] || return 0
  O_STATE=unknown
  [ -f "$ORIGIN" ] || return 0
  local raw line key seen=" " path="" cp cur main rest
  raw=$(cat -- "$ORIGIN" 2>/dev/null) || return 0
  rest="$raw"$'\n'
  while [ -n "$rest" ]; do
    line=${rest%%$'\n'*}; rest=${rest#*$'\n'}
    case $line in *=*) ;; *) return ;; esac
    key=${line%%=*}
    case $seen in *" $key "*) return ;; esac
    seen="$seen$key "
    case $key in worktree) path=$(sanitize "${line#*=}") ;; recorded) ;; *) return ;; esac
  done
  [ -n "$path" ] || return 0
  O_PATH=$path; O_STATE=bad
  case $path in /*|[A-Za-z]:*) ;; *) return 0 ;; esac
  [ -d "$path" ] || return 0
  cp=$(canon_dir "$path") || return 0
  cur=$(canon_dir "$WORKTREE") || cur=""
  main=$(git_clean worktree list --porcelain 2>/dev/null | sed -n '1s/^worktree //p')
  main=$(canon_dir "$main" 2>/dev/null) || main=""
  if [ "$cp" != "$cur" ] && { [ -z "$main" ] || [ "$cp" != "$main" ]; }; then return 0; fi
  templates_ok "$path" || return 0
  O_STATE=ok
}

write_origin() {   # temp file + mv: a symlink at the record path is replaced, never followed (AC38)
  local tmp
  tmp=$(umask 077; mktemp "$ORIGIN.tmp.XXXXXXXXXX" 2>/dev/null) || return 1
  if ! printf 'worktree=%s\nrecorded=%s\n' "$WORKTREE" "$(now_iso)" >"$tmp"; then rm -f -- "$tmp"; return 1; fi
  [ -L "$ORIGIN" ] && rm -f -- "$ORIGIN"
  if [ -d "$ORIGIN" ]; then rm -f -- "$tmp"; return 1; fi
  mv -f -- "$tmp" "$ORIGIN" || { rm -f -- "$tmp"; return 1; }
}

origin_warn() {
  stack_origin_state
  [ "$O_STATE" = ok ] && return 0
  [ "$O_STATE" = none ] && [ "${CI:-}" = true ] && return 0   # CI starts the stack itself (AC21)
  stack_running || return 0
  local place="an unknown place"
  [ "$O_STATE" = bad ] && place=$O_PATH
  say "WARN local stack was started from $place; restart it with: bash scripts/db-lock.sh restart-stack"
}

# ---------- subcommands ----------
cmd_run() {
  local log_dir=""
  MODE=run
  while [ $# -gt 0 ]; do
    case $1 in
      --) shift; break ;;
      --verify) MODE=verify; OUT_FD=1; shift ;;
      --log-dir) [ $# -ge 2 ] || usage; log_dir=$2; shift 2 ;;
      *) usage ;;
    esac
  done
  [ $# -ge 1 ] || usage
  [ "$MODE" = verify ] && VERIFY_LOG_DIR=$log_dir
  validate_wait
  resolve_paths
  check_lock_paths
  if holding; then exec "$@"; fi    # nested: the calling job already holds the lock (AC11)
  start_holding "$(mask_command "$@")" "$log_dir"
  [ "$MODE" = verify ] || origin_warn

  local child rc sig="" n=0
  trap 'sig=INT' INT
  trap 'sig=TERM' TERM
  trap 'sig=HUP' HUP
  case $sig in INT) exit 130 ;; TERM) exit 143 ;; HUP) exit 129 ;; esac
  "$@" 0<&0 &
  child=$!
  wait "$child"; rc=$?
  if [ -n "$sig" ]; then
    # Forward the signal to <command> and the processes it started (a background child ignores SIGINT, so INT
    # also sends SIGTERM), wait up to 10 s, then SIGKILL what is left; the lock is released only after they are
    # gone (AC41). Processes that detached from the tree are not found (residual R4).
    local pids p
    pids="$child $(descendants "$child")"
    for p in $pids; do
      case $sig in
        INT) kill -INT "$p" 2>/dev/null; kill -TERM "$p" 2>/dev/null ;;
        *) kill -"$sig" "$p" 2>/dev/null ;;
      esac
    done
    while any_alive $pids && [ "$n" -lt 50 ]; do sleep 0.2 2>/dev/null || sleep 1; n=$((n + 1)); done
    for p in $pids; do kill -0 "$p" 2>/dev/null && kill -KILL "$p" 2>/dev/null; done
    wait "$child" 2>/dev/null
    case $sig in INT) rc=130 ;; TERM) rc=143 ;; *) rc=129 ;; esac
  fi
  exit "$rc"
}

# PIDs of every process below $1 (best effort): `ps -e -o pid= -o ppid=` (Linux, macOS), else the PID and PPID
# columns of MSYS `ps` (Git Bash; a leading status letter is skipped). Only whole numbers are printed.
descendants() {
  local table
  table=$(ps -e -o pid= -o ppid= 2>/dev/null) && [ -n "$table" ] \
    || table=$(ps 2>/dev/null | awk 'NR > 1 { if ($1 !~ /^[0-9]+$/) { $1 = ""; $0 = $0 } print $1, $2 }') \
    || return 0
  printf '%s\n' "$table" | awk -v root="$1" '
    $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { kids[$2] = kids[$2] " " $1 }
    END {
      n = 1; q[1] = root
      for (i = 1; i <= n; i++) {
        m = split(kids[q[i]], k, " ")
        for (j = 1; j <= m; j++) if (!(k[j] in seen)) { seen[k[j]] = 1; q[++n] = k[j]; print k[j] }
      }
    }'
}
any_alive() { local p; for p in "$@"; do kill -0 "$p" 2>/dev/null && return 0; done; return 1; }

cmd_status() {
  [ $# -eq 0 ] || usage
  MODE=status; OUT_FD=1
  resolve_paths
  check_lock_paths
  if [ ! -e "$LOCK" ]; then
    say "local test lock: free"
  else
    read_record
    case $R_STATE in
      ok)
        say "local test lock: held by pid $R_PID on $R_HOST since $R_STARTED (held for $(age_text "$R_STARTED"))"
        say "  host:      $R_HOST ($R_OS $R_KERNEL)"
        say "  worktree:  $R_WORKTREE"
        say "  command:   $R_COMMAND"
        say "  log dir:   ${R_LOGDIR:-none}"
        if [ "$R_HOST" != "$HOST_NAME" ] || [ "$R_OS" != "$OS_NAME" ] || [ "$R_KERNEL" != "$KERNEL" ]; then
          say "  the holder is on another host (or WSL / another MSYS): never removed automatically; remove the lock path by hand if no job runs there"
        elif ! pid_alive "$R_PID"; then
          say "  stale: the holder is not running; the next run removes it"
        fi ;;
      malformed)
        say "local test lock: held"
        say "  malformed holder record; remove $LOCK by hand if no job is running" ;;
      *)
        local a
        a=$(age_of "$LOCK") || a="?"
        say "local test lock: held (no holder record yet; taken $a s ago)" ;;
    esac
  fi
  say "  lock path: $LOCK"
  stack_origin_state
  case $O_STATE in
    none) say "local stack origin: unknown (no record)" ;;
    unknown) say "local stack origin: unknown (unreadable record: $ORIGIN)" ;;
    ok) say "local stack origin: $O_PATH" ;;
    *) say "local stack origin: $O_PATH (not acceptable: restart it with: bash scripts/db-lock.sh restart-stack)" ;;
  esac
  exit 0
}

cmd_restart() {
  [ $# -eq 0 ] || usage
  MODE=restart; OUT_FD=1
  validate_wait
  resolve_paths
  check_lock_paths
  holding || start_holding "restart-stack" ""
  resolve_sb
  local dir log
  dir=$(umask 077; mktemp -d "${TMPDIR:-/tmp}/db-lock-restart.XXXXXXXXXX" 2>/dev/null) \
    || fatal "restart-stack: could not create a temp dir under ${TMPDIR:-/tmp}"
  log="$dir/supabase.log"
  (umask 077; : >"$log")
  cd -- "$WORKTREE" || fatal "restart-stack: cannot enter $WORKTREE"
  # CLI output (it lists local stack keys) goes only to the private log; on success nothing of it is printed.
  "${SB[@]}" stop >>"$log" 2>&1
  if ! "${SB[@]}" start >>"$log" 2>&1; then
    say "restart-stack: the local stack could not start; last 20 lines of the CLI output ($log):"
    tail -20 "$log" >&"$OUT_FD"
    exit 1
  fi
  write_origin || say "restart-stack: could not write the stack origin record $ORIGIN"
  rm -rf -- "${dir:?}"
  say "restarted the local stack from $WORKTREE"
  exit 0
}

cmd_held() { [ $# -eq 0 ] || usage; MODE=status; resolve_paths; holding; exit $?; }
cmd_stack_origin() {
  [ $# -eq 0 ] || usage
  MODE=status; OUT_FD=1
  resolve_paths
  stack_origin_state
  case $O_STATE in ok|bad) say "$O_STATE $O_PATH" ;; *) say "$O_STATE" ;; esac
  exit 0
}
cmd_record_origin() {
  [ $# -eq 0 ] || usage
  MODE=status
  resolve_paths
  holding || { say "record-origin: the local test lock is not held by this job"; exit 1; }
  write_origin || { say "record-origin: could not write $ORIGIN"; exit 1; }
  exit 0
}
cmd_origin_warn() { [ $# -eq 0 ] || usage; MODE=status; OUT_FD=1; resolve_paths; origin_warn; exit 0; }

[ $# -ge 1 ] || usage
sub=$1; shift
case $sub in
  run) cmd_run "$@" ;;
  status) cmd_status "$@" ;;
  restart-stack) cmd_restart "$@" ;;
  held) cmd_held "$@" ;;
  stack-origin) cmd_stack_origin "$@" ;;
  record-origin) cmd_record_origin "$@" ;;
  origin-warn) cmd_origin_warn "$@" ;;
  *) usage ;;
esac
