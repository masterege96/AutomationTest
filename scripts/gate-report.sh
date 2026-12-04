#!/usr/bin/env bash
# gate-report.sh: completes the GitHub App check run "merge-gate" on a PR head with the verdict of
# main's gate.yml (task 4ca). Runs only in gate.yml's report job (environment merge-gate, App token,
# a checkout of main; never the PR's code). Briefs: tasks/4ca/TASK_BRIEF.md (Definitions, AC5-AC13),
# tasks/4cb/TASK_BRIEF.md (Definitions, AC8-AC13, AC17, AC18; R4 causes (b) and (c)).
#
# Inputs (environment; every value is validated, nothing is ever evaluated):
#   GH_TOKEN            App installation token (checks: write). Used only by gh; never printed or written.
#   RUNS_READ_TOKEN     the report job's GITHUB_TOKEN (contents: read, actions: read; task 4cb). A name gh
#                       never reads by itself; used only as a per-call GH_TOKEN for the runs lookup below,
#                       never exported, printed or written. Empty: no lookup (every candidate stays pending).
#   GATE_APP_ID         the App's numeric id (public, not secret); only App checks with app.id == it count
#   PR_HEAD_SHA         the head the run judged (pull_request.head.sha), 40 hex
#   OPEN_CHECK_ID       check run id from the open job (may be empty)
#   JUDGE_RESULT        needs.gate-run.result: success | failure | cancelled | skipped | ...
#   JUDGE_ATTEMPT       judge output result_attempt (run attempt that ran gate-check), ^[0-9]+$
#   JUDGE_READ_TIME     judge output read_time (GitHub server time), YYYY-MM-DDTHH:MM:SSZ
#   JUDGE_OUTPUT_B64    judge output gate_output_b64: gate-check's output, base64 (one line)
#   GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_SERVER_URL (set by the runner)
#   Anything malformed in the JUDGE_* values is "gate output missing" (failure).
#
# Verdict: success only when JUDGE_RESULT is success, JUDGE_ATTEMPT == GITHUB_RUN_ATTEMPT, the read time
# and the output are valid, and the decoded raw output's last line (a trailing CR removed) is exactly
# "gate-check: PASS". It is decided before the output is sanitized or cut for the check's text.
#
# Order key (external_id): <run_id>.<run_attempt>.<read time | pending>. The open job writes "pending";
# this script writes the judge's read time (or, when the judge gave none, the GitHub server time of this
# script's own API call: a failure then never ranks older than a read it may postdate). A success is
# written only if no OTHER App check on the head (check_name=merge-gate, filter=all, app.id ==
# GATE_APP_ID) has an equal or later read time, a "pending" key, or a malformed key. Task 4cb:
#   - a check whose external_id is exactly <this run>.<this attempt>.pending (own prefix) is this run
#     attempt's own leftover: skipped, and afterwards marked failure (AC8, AC9);
#   - a pending candidate (another prefix, ^([1-9][0-9]{0,19})\.([1-9][0-9]{0,8})\.pending$) is ignored
#     only if its run is finished: the same listing shows a Sibling (app.id == GATE_APP_ID, name
#     merge-gate, head_sha == the head, status completed, external_id <run_id>.<attempt>.<TIME_RE time>)
#     AND the runs lookup validates the run (same id, path .github/workflows/gate.yml, event
#     pull_request_target, a known status, run_attempt >= attempt, and completed or a later attempt).
#     Anything else keeps it pending. Any other key ending in .pending is malformed. The Sibling is
#     ordered by the normal rules. Ignored checks are never written.
#
# API calls (gh api, explicit --method; bodies only through -f / -F, which gh JSON-encodes):
#   GET   repos/<repo>/check-runs/<OPEN_CHECK_ID>      (only if OPEN_CHECK_ID is a number)
#         --jq: "<app.id>\t<name>\t<head_sha>\t<external_id>" (@tsv); used only if app id, name, head
#         and the external_id prefix "<run_id>.<run_attempt>." all match, else a new check is created
#   POST  repos/<repo>/check-runs                      (only if no usable id): name, head_sha,
#         status=in_progress, external_id <run>.<attempt>.pending, details_url, output[title|summary];
#         --jq '.id'
#   GET   rate_limit --include                         (only if the judge gave no valid read time):
#         the Date header is the order time of this failure
#   GET   repos/<repo>/commits/<head>/check-runs?check_name=merge-gate&filter=all&per_page=100
#         --paginate --jq: "<id>\t<app.id>\t<name>\t<head_sha>\t<status>\t<external_id>" per check
#         (@tsv; a line without exactly 6 fields is malformed)   (for every verdict, task 4cb AC9)
#   GET   repos/<repo>/actions/runs/<run id>   with GH_TOKEN=RUNS_READ_TOKEN (task 4cb AC10-AC13; only
#         for a success, only for a pending candidate with a Sibling, once per run id, at most 10 run
#         ids, no --paginate, no retry): --jq "<id>\t<path>\t<event>\t<status>\t<run_attempt>" (@tsv)
#   PATCH repos/<repo>/check-runs/<id>: conclusion, external_id, details_url, output[title],
#         output[summary], output[text]=@<file>
#   PATCH repos/<repo>/check-runs/<leftover id>   (task 4cb AC9, after the PATCH above, at most 5):
#         conclusion=failure, external_id=<own prefix><order key time>, output[title]=replaced by
#         check <id>, output[summary]; only for a listed check with app.id == GATE_APP_ID, name
#         merge-gate, the head, external_id exactly <own prefix>pending, a numeric id that is not this
#         run's check. Its errors are warnings and never change the exit code.
#
# Exit: 0 when the check was completed with a success, with a real "gate-check: FAIL" verdict, or as
# superseded / another run open / can't be ordered (AC12); 1 in every other case (AC8), including any
# input or API failure. stdout carries only fixed messages and validated values, never decoded PR text.

set -uo pipefail
export LC_ALL=C

CHECK_NAME="merge-gate"
TIME_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
MAX_TEXT=60000
GATE_WORKFLOW=".github/workflows/gate.yml"
MAX_LOOKUPS=10
MAX_LEFTOVERS=5

die() { echo "::error::gate-report: $1"; exit 1; }

# split_tsv <line> <n>: the line's tab-separated fields into F (empty fields kept); 1 unless exactly n.
split_tsv() {
  local s="$1" i
  F=()
  for (( i = 1; i < $2; i++ )); do
    [[ "$s" == *$'\t'* ]] || return 1
    F+=("${s%%$'\t'*}"); s="${s#*$'\t'}"
  done
  [[ "$s" == *$'\t'* ]] && return 1
  F+=("$s")
  return 0
}

# The workflow token stays a shell variable: never in the environment of gh or any other command.
RUNS_TOKEN="${RUNS_READ_TOKEN:-}"
unset RUNS_READ_TOKEN

REPO="${GITHUB_REPOSITORY:-}"; RUN_ID="${GITHUB_RUN_ID:-}"; RUN_ATTEMPT="${GITHUB_RUN_ATTEMPT:-}"
SERVER="${GITHUB_SERVER_URL:-https://github.com}"; HEAD_SHA="${PR_HEAD_SHA:-}"; APP_ID="${GATE_APP_ID:-}"
[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "GITHUB_REPOSITORY is not <owner>/<name>"
[[ "$RUN_ID" =~ ^[0-9]+$ ]] || die "GITHUB_RUN_ID is not a number"
[[ "$RUN_ATTEMPT" =~ ^[0-9]+$ ]] || die "GITHUB_RUN_ATTEMPT is not a number"
[[ "$SERVER" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "GITHUB_SERVER_URL is not an https origin"
[[ "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]] || die "PR_HEAD_SHA is not a 40-hex commit id"
[[ "$APP_ID" =~ ^[1-9][0-9]*$ ]] || die "could not get a GitHub App token for merge-gate (GATE_APP_ID is missing or not a number)"
command -v gh >/dev/null 2>&1 || die "gh CLI not found"
command -v base64 >/dev/null 2>&1 || die "base64 not found"
RUN_URL="$SERVER/$REPO/actions/runs/$RUN_ID"
PREFIX="$RUN_ID.$RUN_ATTEMPT."

WORK=$(mktemp -d "${TMPDIR:-/tmp}/gate-report.XXXXXX") || die "could not create a temp directory"
trap 'rm -rf "$WORK"' EXIT

# ---------- 1. Verdict (from the judge job only; decided on the raw decoded output) ----------
RESULT="${JUDGE_RESULT:-}"; ATTEMPT="${JUDGE_ATTEMPT:-}"; READ_TIME="${JUDGE_READ_TIME:-}"; B64="${JUDGE_OUTPUT_B64:-}"
[[ "$RESULT" =~ ^[a-z_]{1,20}$ ]] || RESULT="unknown"
HAVE_OUTPUT=0; LAST=""
if [[ "$ATTEMPT" =~ ^[0-9]+$ ]] && [[ "$READ_TIME" =~ $TIME_RE ]] && [ -n "$B64" ] &&
   [ $(( ${#B64} % 4 )) = 0 ] && [[ "$B64" =~ ^[A-Za-z0-9+/]+={0,2}$ ]] &&
   printf '%s' "$B64" | base64 -d > "$WORK/out" 2>/dev/null && [ -s "$WORK/out" ]; then
  HAVE_OUTPUT=1
  LAST=$(tail -n 1 "$WORK/out"); LAST="${LAST%$'\r'}"
  # Byte-exact: $(...) drops NUL bytes, so a last line with a NUL never equals a verdict line.
  if [ "$(tail -n 1 "$WORK/out" | tr -d '\000' | wc -c | tr -d ' ')" != "$(tail -n 1 "$WORK/out" | wc -c | tr -d ' ')" ]; then
    LAST="(last line has a NUL byte)"
  fi
fi
[[ "$READ_TIME" =~ $TIME_RE ]] || READ_TIME=""

CONCLUSION=failure; RC=1; JUDGE_LOG_HINT=0
if [[ "$ATTEMPT" =~ ^[0-9]+$ ]] && [ "$ATTEMPT" != "$RUN_ATTEMPT" ]; then
  TITLE="stale attempt: re-run all jobs"
elif [ "$RESULT" != success ] && [ $HAVE_OUTPUT = 0 ]; then
  # Task 4cb AC18: the judge stopped before its output (e.g. at "Only PRs into main can pass").
  TITLE="gate output missing (judge job: $RESULT, see the gate-run log)"; JUDGE_LOG_HINT=1
elif [ "$RESULT" != success ] && [ "$RESULT" != failure ]; then
  TITLE="gate did not run (judge job: $RESULT)"
elif [ $HAVE_OUTPUT = 0 ]; then
  TITLE="gate output missing"
elif [ "$RESULT" = success ] && [ "$LAST" = "gate-check: PASS" ]; then
  TITLE="gate-check: PASS"; CONCLUSION=success; RC=0
elif [ "$RESULT" = success ]; then
  TITLE="gate output does not end with gate-check: PASS"
elif [ "$LAST" = "gate-check: FAIL" ]; then
  TITLE="gate-check: FAIL"; RC=0  # a real verdict, not an error (the judge job is red anyway)
else
  TITLE="gate failed before its verdict"
fi
echo "gate-report: verdict $CONCLUSION ($TITLE)"

# ---------- 2. This run's own App check ----------
MY_ID=""
if [[ "${OPEN_CHECK_ID:-}" =~ ^[0-9]+$ ]]; then
  if info=$(gh api --method GET "repos/$REPO/check-runs/$OPEN_CHECK_ID" \
        --jq '[(.app.id | tostring), .name, .head_sha, (.external_id // "")] | @tsv'); then
    IFS=$'\t' read -r c_app c_name c_head c_ext <<< "$info"
    if [ "$c_app" = "$APP_ID" ] && [ "$c_name" = "$CHECK_NAME" ] && [ "$c_head" = "$HEAD_SHA" ] &&
       [ "${c_ext#"$PREFIX"}" != "$c_ext" ]; then
      MY_ID="$OPEN_CHECK_ID"
    else
      echo "::warning::gate-report: check $OPEN_CHECK_ID from the open job is not this run's App check on $HEAD_SHA; creating a new one"
    fi
  else
    echo "::warning::gate-report: could not read check $OPEN_CHECK_ID from the open job; creating a new one"
  fi
else
  echo "gate-report: no check id from the open job; creating a new App check"
fi
if [ -z "$MY_ID" ]; then
  if ! MY_ID=$(gh api --method POST "repos/$REPO/check-runs" -f name="$CHECK_NAME" -f head_sha="$HEAD_SHA" \
        -f status=in_progress -f external_id="${PREFIX}pending" -f details_url="$RUN_URL" \
        -f 'output[title]=gate report' -f "output[summary]=Run: $RUN_URL" --jq '.id') ||
     ! [[ "$MY_ID" =~ ^[0-9]+$ ]]; then
    die "could not create the merge-gate App check on $HEAD_SHA"
  fi
fi

# ---------- 3. Order key time ----------
KEY_TIME="$READ_TIME"
if [ -z "$KEY_TIME" ]; then
  # No read from the judge: rank this failure at the GitHub server time now (never the runner clock).
  if hdr=$(gh api --method GET --include rate_limit --jq '.rate.limit' 2>/dev/null); then
    # Task 4cb AC17: awk reads all of its input (no early quit, no SIGPIPE whatever the header size).
    d=$(printf '%s\n' "$hdr" | tr -d '\r' | awk 'h == 0 && /^$/ { h = 1 } h == 0 && d == "" && tolower($0) ~ /^date:/ { sub(/^[^:]*: */, ""); d = $0 } END { print d }') || d=""
    [ -n "$d" ] && KEY_TIME=$(date -u -d "$d" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || true)
  fi
  if ! [[ "$KEY_TIME" =~ $TIME_RE ]]; then
    echo "::warning::gate-report: no GitHub server time available; this failure gets the lowest order key"
    KEY_TIME="1970-01-01T00:00:00Z"
  fi
fi

# ---------- 4. The head's App checks (listed for every verdict, task 4cb AC9) ----------
LIST_OK=0; list=""
if list=$(gh api --method GET --paginate \
      "repos/$REPO/commits/$HEAD_SHA/check-runs?check_name=$CHECK_NAME&filter=all&per_page=100" \
      --jq '.check_runs[] | [(.id|tostring), ((.app.id // "")|tostring), (.name // ""), (.head_sha // ""), (.status // ""), (.external_id // "")] | @tsv'); then
  LIST_OK=1
elif [ "$CONCLUSION" = success ]; then
  CONCLUSION=failure; RC=1; TITLE="could not list the head's App checks"
else
  echo "::warning::gate-report: could not list the head's App checks; leftover checks of this run attempt are not marked"
fi

# Rows with exactly 6 fields (R_*); a non-empty line with another count is malformed (R_BAD).
R_ID=(); R_APP=(); R_NAME=(); R_HEAD=(); R_STATUS=(); R_EXT=(); R_BAD=0
if [ $LIST_OK = 1 ]; then
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    if split_tsv "$line" 6; then
      R_ID+=("${F[0]}"); R_APP+=("${F[1]}"); R_NAME+=("${F[2]}"); R_HEAD+=("${F[3]}"); R_STATUS+=("${F[4]}"); R_EXT+=("${F[5]}")
    else
      R_BAD=1
    fi
  done <<< "$list"
fi

# Leftover own checks (AC9): marked failure after this run's check is completed (section 7).
LEFTOVERS=()
for i in "${!R_ID[@]}"; do
  [ "${R_EXT[$i]}" = "${PREFIX}pending" ] || continue
  [[ "${R_ID[$i]}" =~ ^[0-9]+$ ]] && [ "${R_ID[$i]}" != "$MY_ID" ] || continue
  [ "${R_APP[$i]}" = "$APP_ID" ] && [ "${R_NAME[$i]}" = "$CHECK_NAME" ] && [ "${R_HEAD[$i]}" = "$HEAD_SHA" ] || continue
  [ ${#LEFTOVERS[@]} -lt $MAX_LEFTOVERS ] || break
  LEFTOVERS+=("${R_ID[$i]}")
done

# has_sibling <run id> <attempt>: a completed App check of the same run attempt with a time key.
has_sibling() {
  local j t
  for j in "${!R_ID[@]}"; do
    [ "${R_APP[$j]}" = "$APP_ID" ] && [ "${R_NAME[$j]}" = "$CHECK_NAME" ] && [ "${R_HEAD[$j]}" = "$HEAD_SHA" ] &&
      [ "${R_STATUS[$j]}" = completed ] || continue
    [ "${R_EXT[$j]#"$1.$2."}" != "${R_EXT[$j]}" ] || continue
    t="${R_EXT[$j]#"$1.$2."}"
    [[ "$t" =~ $TIME_RE ]] && return 0
  done
  return 1
}

# lookup_run <run id>: GET the run with the workflow token (once per run id). Sets LK_STATUS and
# LK_ATTEMPT (validated) and returns 0, or sets LK_WHY (a fixed reason) and returns 1.
declare -A LK_DONE=() LK_S=() LK_A=() LK_W=()
LOOKUPS=0
lookup_run() {
  local id="$1" out
  LK_STATUS=""; LK_ATTEMPT=""; LK_WHY=""
  if [ -z "${LK_DONE[$id]:-}" ]; then
    LK_DONE[$id]=1; LK_S[$id]=""; LK_A[$id]=""; LK_W[$id]=""
    if [ -z "$RUNS_TOKEN" ]; then LK_W[$id]="no workflow token"
    elif [ $LOOKUPS -ge $MAX_LOOKUPS ]; then LK_W[$id]="lookup limit reached"
    else
      LOOKUPS=$(( LOOKUPS + 1 ))
      if ! out=$(GH_TOKEN="$RUNS_TOKEN" gh api --method GET "repos/$REPO/actions/runs/$id" \
            --jq '[(.id|tostring), .path, .event, .status, (.run_attempt|tostring)] | @tsv' 2>/dev/null); then
        LK_W[$id]="lookup failed"
      elif [ -z "$out" ] || [[ "$out" == *$'\n'* ]] || ! split_tsv "$out" 5; then
        LK_W[$id]="answer malformed"
      elif [ "${F[0]}" != "$id" ]; then LK_W[$id]="answer is about another run"
      elif [ "${F[1]}" != "$GATE_WORKFLOW" ]; then LK_W[$id]="another workflow"
      elif [ "${F[2]}" != pull_request_target ]; then LK_W[$id]="another event"
      elif ! [[ "${F[3]}" =~ ^(requested|queued|in_progress|waiting|pending|completed)$ ]]; then LK_W[$id]="status unknown"
      elif ! [[ "${F[4]}" =~ ^[1-9][0-9]{0,8}$ ]]; then LK_W[$id]="run_attempt malformed"
      else LK_S[$id]="${F[3]}"; LK_A[$id]="${F[4]}"
      fi
    fi
  fi
  LK_STATUS="${LK_S[$id]}"; LK_ATTEMPT="${LK_A[$id]}"; LK_WHY="${LK_W[$id]}"
  [ -z "$LK_WHY" ]
}

# ---------- 4b. Latest read wins (only a success can be overtaken) ----------
if [ "$CONCLUSION" = success ]; then
  NEWER=0; PENDING=0; MALFORMED=$R_BAD
  for i in "${!R_ID[@]}"; do
    o_id="${R_ID[$i]}"; o_ext="${R_EXT[$i]}"
    [ "${R_APP[$i]}" = "$APP_ID" ] || continue
    [ "$o_id" = "$MY_ID" ] && continue
    # This run attempt's own leftover (full-string compare, AC8): not another read.
    [ "$o_ext" = "${PREFIX}pending" ] && continue
    if [[ "$o_ext" =~ ^([1-9][0-9]{0,19})\.([1-9][0-9]{0,8})\.pending$ ]]; then
      c_run="${BASH_REMATCH[1]}"; c_att="${BASH_REMATCH[2]}"
      if ! has_sibling "$c_run" "$c_att"; then
        echo "gate-report: pending App check of run $c_run attempt $c_att: not finished: no completed check of that run attempt on the head"
        PENDING=1
      elif ! lookup_run "$c_run"; then
        echo "gate-report: pending App check of run $c_run attempt $c_att: not finished: $LK_WHY"
        PENDING=1
      elif (( 10#$LK_ATTEMPT < 10#$c_att )); then
        echo "gate-report: pending App check of run $c_run attempt $c_att: not finished: run_attempt lower than the key's"
        PENDING=1
      elif [ "$LK_STATUS" = completed ] || (( 10#$LK_ATTEMPT > 10#$c_att )); then
        echo "gate-report: pending App check of run $c_run attempt $c_att: finished (ignored, never changed)"
      else
        echo "gate-report: pending App check of run $c_run attempt $c_att: not finished: run still open"
        PENDING=1
      fi
    elif [[ "$o_ext" == *.pending ]]; then MALFORMED=1
    elif [[ "$o_ext" =~ ^[0-9]+\.[0-9]+\.([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z)$ ]]; then
      o_t="${BASH_REMATCH[1]}"
      # Equal read times can't be ordered (one-second resolution): fail closed.
      if [[ "$o_t" > "$KEY_TIME" ]] || [ "$o_t" = "$KEY_TIME" ]; then NEWER=1; fi
    else MALFORMED=1
    fi
  done
  if [ $PENDING = 1 ]; then CONCLUSION=failure; RC=0; TITLE="another run is still open"
  elif [ $NEWER = 1 ]; then CONCLUSION=failure; RC=0; TITLE="superseded by a newer run"
  elif [ $MALFORMED = 1 ]; then CONCLUSION=failure; RC=0; TITLE="another App check can't be ordered"
  fi
fi

# ---------- 5. Summary text (data only: no control characters, unclosable fence, <= 60,000 chars) ----------
SUMMARY="Run: $RUN_URL
Read time: ${READ_TIME:-(none)}
Head: $HEAD_SHA
Verdict: $CONCLUSION ($TITLE)"
[ $JUDGE_LOG_HINT = 1 ] && SUMMARY="$SUMMARY
The judge job gave no valid output: the reason is in the gate-run job's log of the linked run."
: > "$WORK/clean"
if [ $HAVE_OUTPUT = 1 ]; then
  # Tabs -> spaces; drop C0 controls but LF, DEL, and UTF-8 C1 controls (ESC sequences lose their ESC).
  tr '\t' ' ' < "$WORK/out" | tr -d '\000-\011\013-\037\177' | sed 's/\xc2[\x80-\x9f]//g' > "$WORK/clean"
fi
# A fence longer than any backtick run in the content can't be closed by it.
run=$(grep -ao '`*' "$WORK/clean" | awk '{ if (length($0) > m) m = length($0) } END { print m + 0 }')
flen=$(( run >= 3 ? run + 1 : 3 )); FENCE=$(printf '%*s' "$flen" '' | tr ' ' '`')
HEAD_TEXT="$SUMMARY

gate-check output (data from the judge job, shown as text):
"
budget=$(( MAX_TEXT - ${#HEAD_TEXT} - 2 * flen - 16 ))
{
  printf '%s%s\n' "$HEAD_TEXT" "$FENCE"
  if [ $HAVE_OUTPUT = 0 ]; then
    printf '(no gate-check output from this run attempt)\n'
  elif [ "$(wc -c < "$WORK/clean" | tr -d ' ')" -gt "$budget" ]; then
    head -c "$budget" "$WORK/clean"; printf '\n(cut)\n'
  else
    cat "$WORK/clean"; [ -z "$(tail -c 1 "$WORK/clean")" ] || printf '\n'
  fi
  printf '%s\n' "$FENCE"
} > "$WORK/text"

# ---------- 6. Complete the check ----------
if ! gh api --method PATCH "repos/$REPO/check-runs/$MY_ID" --silent \
      -f conclusion="$CONCLUSION" -f external_id="$PREFIX$KEY_TIME" -f details_url="$RUN_URL" \
      -f "output[title]=$TITLE" -f "output[summary]=$SUMMARY" -F "output[text]=@$WORK/text"; then
  die "could not complete the merge-gate App check $MY_ID"
fi
echo "gate-report: App check $MY_ID on $HEAD_SHA completed: $CONCLUSION ($TITLE), order key $PREFIX$KEY_TIME"

# ---------- 7. This run attempt's own leftover checks (task 4cb AC9; never success, never another run's) ----------
for lid in "${LEFTOVERS[@]}"; do
  if gh api --method PATCH "repos/$REPO/check-runs/$lid" --silent \
        -f conclusion=failure -f external_id="$PREFIX$KEY_TIME" -f "output[title]=replaced by check $MY_ID" \
        -f "output[summary]=This run attempt's verdict is on App check $MY_ID. Run: $RUN_URL"; then
    echo "gate-report: leftover App check $lid of this run attempt marked failure (replaced by check $MY_ID)"
  else
    echo "::warning::gate-report: could not mark the leftover App check $lid of this run attempt as failure"
  fi
done
exit "$RC"
