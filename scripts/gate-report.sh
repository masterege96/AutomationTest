#!/usr/bin/env bash
# gate-report.sh: completes the GitHub App check run "merge-gate" on a PR head with the verdict of
# main's gate.yml (task 4ca). Runs only in gate.yml's report job (environment merge-gate, App token,
# a checkout of main; never the PR's code). Brief: tasks/4ca/TASK_BRIEF.md (Definitions, AC5-AC13).
#
# Inputs (environment; every value is validated, nothing is ever evaluated):
#   GH_TOKEN            App installation token (checks: write). Used only by gh; never printed or written.
#   GATE_APP_ID         the App's numeric id (public, not secret); only App checks with app.id == it count
#   PR_HEAD_SHA         the head the run judged (pull_request.head.sha), 40 hex
#   OPEN_CHECK_ID       check run id from the open job (may be empty)
#   JUDGE_RESULT        needs.merge-gate.result: success | failure | cancelled | skipped | ...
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
# GATE_APP_ID) has an equal or later read time, a "pending" key, or a malformed key.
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
#         --paginate --jq: "<id>\t<app.id>\t<external_id>" per check (@tsv)   (only for a success)
#   PATCH repos/<repo>/check-runs/<id>: conclusion, external_id, details_url, output[title],
#         output[summary], output[text]=@<file>
#
# Exit: 0 when the check was completed with a success, with a real "gate-check: FAIL" verdict, or as
# superseded / another run open / can't be ordered (AC12); 1 in every other case (AC8), including any
# input or API failure. stdout carries only fixed messages and validated values, never decoded PR text.

set -uo pipefail
export LC_ALL=C

CHECK_NAME="merge-gate"
TIME_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
MAX_TEXT=60000

die() { echo "::error::gate-report: $1"; exit 1; }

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

CONCLUSION=failure; RC=1
if [[ "$ATTEMPT" =~ ^[0-9]+$ ]] && [ "$ATTEMPT" != "$RUN_ATTEMPT" ]; then
  TITLE="stale attempt: re-run all jobs"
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
    d=$(printf '%s\n' "$hdr" | tr -d '\r' | sed '/^$/q' | sed -n 's/^[Dd][Aa][Tt][Ee]: *//p' | sed -n 1p)
    [ -n "$d" ] && KEY_TIME=$(date -u -d "$d" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || true)
  fi
  if ! [[ "$KEY_TIME" =~ $TIME_RE ]]; then
    echo "::warning::gate-report: no GitHub server time available; this failure gets the lowest order key"
    KEY_TIME="1970-01-01T00:00:00Z"
  fi
fi

# ---------- 4. Latest read wins (only a success can be overtaken) ----------
if [ "$CONCLUSION" = success ]; then
  if ! list=$(gh api --method GET --paginate \
        "repos/$REPO/commits/$HEAD_SHA/check-runs?check_name=$CHECK_NAME&filter=all&per_page=100" \
        --jq '.check_runs[] | [(.id | tostring), ((.app.id // "") | tostring), (.external_id // "")] | @tsv'); then
    CONCLUSION=failure; RC=1; TITLE="could not list the head's App checks"
  else
    NEWER=0; PENDING=0; MALFORMED=0
    while IFS=$'\t' read -r o_id o_app o_ext; do
      [ -n "$o_id" ] || continue
      [ "$o_app" = "$APP_ID" ] || continue
      [ "$o_id" = "$MY_ID" ] && continue
      if [[ "$o_ext" =~ ^[0-9]+\.[0-9]+\.pending$ ]]; then PENDING=1
      elif [[ "$o_ext" =~ ^[0-9]+\.[0-9]+\.([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z)$ ]]; then
        o_t="${BASH_REMATCH[1]}"
        # Equal read times can't be ordered (one-second resolution): fail closed.
        if [[ "$o_t" > "$KEY_TIME" ]] || [ "$o_t" = "$KEY_TIME" ]; then NEWER=1; fi
      else MALFORMED=1
      fi
    done <<< "$list"
    if [ $PENDING = 1 ]; then CONCLUSION=failure; RC=0; TITLE="another run is still open"
    elif [ $NEWER = 1 ]; then CONCLUSION=failure; RC=0; TITLE="superseded by a newer run"
    elif [ $MALFORMED = 1 ]; then CONCLUSION=failure; RC=0; TITLE="another App check can't be ordered"
    fi
  fi
fi

# ---------- 5. Summary text (data only: no control characters, unclosable fence, <= 60,000 chars) ----------
SUMMARY="Run: $RUN_URL
Read time: ${READ_TIME:-(none)}
Head: $HEAD_SHA
Verdict: $CONCLUSION ($TITLE)"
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
exit "$RC"
