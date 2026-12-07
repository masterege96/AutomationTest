#!/usr/bin/env bash
# bootstrap-new-project.sh: first step in a repo made from the template (README, Phase 0 checklist step 3).
# Asks a few questions (never a secret), then fills PROJECT_CONTEXT.md and writes the project's slug into
# package.json, package-lock.json and supabase/config.toml. Works in place only: no --target, nothing outside this
# repo, no network, no commit or push (threat model F10). Answers are written as literal text: nothing is evaluated.
# Contract (flags, env vars, messages): the framework's task 4i, slice 4ib-2.
# Exit codes: 0 done, 1 refused / already bootstrapped / unsafe target / write failed, 2 usage.
set -uo pipefail
shopt -u patsub_replacement 2>/dev/null || true

usage() {
  cat >&2 <<'EOF'
usage: bash scripts/bootstrap-new-project.sh [--interactive | --non-interactive] [answers]
answers (flag or env var):
  --name NAME                  BOOTSTRAP_NAME             project name
  --description TEXT           BOOTSTRAP_DESCRIPTION      what it does, 2 sentences (max 200 characters)
  --repo OWNER/NAME            BOOTSTRAP_REPO             default: from `git remote get-url origin`
  --hosting KIND               BOOTSTRAP_HOSTING          supabase-hosted | self-hosted | postgres
  --production-url URL         BOOTSTRAP_PRODUCTION_URL   https://<host>[/<path>] or not-decided
  --deploy-path KIND           BOOTSTRAP_DEPLOY_PATH      github-integration | ci-job
  --supabase-name NAME         BOOTSTRAP_SUPABASE_NAME    optional: Supabase project display name
  --supabase-region REGION     BOOTSTRAP_SUPABASE_REGION  optional: e.g. eu-central-1
Never pass a key, token, password, connection string, project ref, App id or private key.
EOF
  exit 2
}
# bash 4.3 or newer: associative arrays (4.0) and namerefs, `local -n` (4.3)
(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 3) )) \
  || { echo "bootstrap-new-project: needs bash 4.3 or newer" >&2; exit 2; }

declare -A A=(
  [name]="${BOOTSTRAP_NAME-}" [description]="${BOOTSTRAP_DESCRIPTION-}" [repo]="${BOOTSTRAP_REPO-}"
  [hosting]="${BOOTSTRAP_HOSTING-}" [production-url]="${BOOTSTRAP_PRODUCTION_URL-}"
  [deploy-path]="${BOOTSTRAP_DEPLOY_PATH-}" [supabase-name]="${BOOTSTRAP_SUPABASE_NAME-}"
  [supabase-region]="${BOOTSTRAP_SUPABASE_REGION-}"
)
declare -A GIVEN=() # answers given as a flag or a set env var (an empty one is refused, not asked)
for k in "${!A[@]}"; do e=BOOTSTRAP_${k^^}; e=${e//-/_}; [ -n "${!e+x}" ] && GIVEN[$k]=1; done
MODE=""; [ -t 0 ] && MODE=interactive
while [ $# -gt 0 ]; do
  case "$1" in
    --interactive) MODE=interactive ;;
    --non-interactive) MODE=non-interactive ;;
    --help|-h) usage ;;
    --*=*) k=${1%%=*}; k=${k#--}; [[ $k =~ ^[a-z-]+$ ]] && [ -n "${A[$k]+x}" ] || usage; A[$k]=${1#*=}; GIVEN[$k]=1 ;;
    --*) k=${1#--}; [[ $k =~ ^[a-z-]+$ ]] && [ -n "${A[$k]+x}" ] && [ $# -ge 2 ] || usage; A[$k]=$2; GIVEN[$k]=1; shift ;;
    *) usage ;;
  esac
  shift
done
[ "$MODE" = interactive ] || MODE=non-interactive

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "bootstrap-new-project: not inside a git repository" >&2; exit 1; }
cd "$ROOT" || exit 1
ROOT_REAL=$(pwd -P)

# --- targets: regular files inside this repo, no symlink anywhere on the path ---
# in_repo <relative path>: true when every part of the path exists, no part is a symlink, the file is a regular file
# and its real path is inside this repo.
in_repo() {
  local p=$1 part="" seg real
  local IFS=/
  for seg in $p; do
    part=${part:+$part/}$seg
    [ -L "$part" ] && return 1
  done
  [ -f "$p" ] || return 1
  real=$(cd "$(dirname "$p")" 2>/dev/null && pwd -P) || return 1
  [ "$real" = "$ROOT_REAL" ] || [ "${real#"$ROOT_REAL"/}" != "$real" ]
}
TARGETS=(PROJECT_CONTEXT.md package.json package-lock.json supabase/config.toml)
for f in "${TARGETS[@]}"; do
  if ! in_repo "$f"; then # a missing target too (PROJECT_CONTEXT.md included)
    echo "refused: $f is not a regular file inside this repo. Nothing was written."; exit 1
  fi
done
readfile() { local -n _into=$2; _into=$(cat -- "$1" && printf x) || return 1; _into=${_into%x}; } # keeps trailing newlines
readfile PROJECT_CONTEXT.md CONTEXT || exit 1
if [[ "$CONTEXT" != *"{{"* ]]; then
  echo "bootstrap-new-project: already bootstrapped (PROJECT_CONTEXT.md has no placeholder left). Nothing changed."; exit 1
fi

# --- checks on one answer: prints the refusal kind, or nothing when the answer is fine ---
secret_kind() {
  local v=$1 b='(^|[^A-Za-z0-9])'
  if [[ $v == *-----BEGIN* ]]; then echo "a private key"
  elif [[ $v =~ ${b}(ghp_|gho_|ghs_|ghu_|ghr_|github_pat_) ]]; then echo "a GitHub token"
  elif [[ $v =~ ${b}(sb_secret_|sb_publishable_|sbp_) ]]; then echo "a Supabase key or token"
  elif [[ $v =~ ${b}(sk-ant-|sk_live_|sk_test_|sk-|AKIA|AIza|xox[abpr]-) ]]; then echo "an API key"
  elif [[ $v =~ ${b}eyJ[A-Za-z0-9_-]+ ]]; then echo "a JWT"
  elif [[ $v =~ ://[^/[:space:]]*@ ]]; then echo "a URL with a user name or password"
  elif [[ ${v,,} =~ (postgres|postgresql):// ]]; then echo "a database connection string"
  elif [[ $v =~ ${b}[a-z]{20}([^A-Za-z0-9]|$) ]]; then echo "a word of 20 lowercase letters, the shape of a Supabase project ref (reword it)"
  elif [[ $v =~ [A-Za-z0-9+/=_-]{32,} ]]; then echo "a long key-shaped string"
  fi
}
input_kind() {
  local v=$1
  if [ -n "$(secret_kind "$v")" ]; then secret_kind "$v"; return; fi
  [ -z "$v" ] && { echo "empty"; return; }
  # [[:cntrl:]] misses C1 controls (U+0080-U+009F, UTF-8 bytes c2 80-9f) in the C locale: checked as bytes too.
  if [[ $v =~ [[:cntrl:]] ]] || ( LC_ALL=C; [[ $v == *$'\xc2'[$'\x80'-$'\x9f']* ]] ); then
    echo "a control character (newline, CR, tab, NUL ...)"; return
  fi
  case "$v" in
    *$'\xe2\x80\xa8'*|*$'\xe2\x80\xa9'*|*$'\xe2\x80\x8e'*|*$'\xe2\x80\x8f'*|*$'\xe2\x80\xaa'*|*$'\xe2\x80\xab'*|\
    *$'\xe2\x80\xac'*|*$'\xe2\x80\xad'*|*$'\xe2\x80\xae'*|*$'\xe2\x81\xa6'*|*$'\xe2\x81\xa7'*|*$'\xe2\x81\xa8'*|\
    *$'\xe2\x81\xa9'*|*$'\xd8\x9c'*) echo "a line or paragraph separator or a bidi control character"; return ;;
  esac
  [ "${#v}" -gt 200 ] && { echo "over 200 characters"; return; }
  [[ $v == *"{{"* || $v == *"}}"* ]] && echo "placeholder syntax ({{ or }})"
}
slug_of() {
  local s=${1,,}
  s=$(printf '%s' "$s" | LC_ALL=C sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//')
  s=${s:0:40}; s=${s%-}; s=${s%-}
  printf '%s' "$s"
}
# check <key> <value>: prints the refusal kind for this answer, or nothing.
check() {
  local k=$1 v=$2 kind
  kind=$(input_kind "$v"); [ -n "$kind" ] && { echo "$kind"; return; }
  case "$k" in
    name) [[ $(slug_of "$v") =~ ^[a-z][a-z0-9-]{0,38}[a-z0-9]$ ]] || echo "gives no usable slug (must start with a letter)" ;;
    repo) [[ $v =~ ^[A-Za-z0-9]([A-Za-z0-9]|-[A-Za-z0-9]){0,38}/[A-Za-z0-9._-]{1,100}$ ]] && [[ ${v#*/} != . && ${v#*/} != .. ]] \
            || echo "not GitHub's owner/name format" ;;
    hosting) [[ $v =~ ^(1|2|3|supabase-hosted|self-hosted|postgres)$ ]] || echo "not one of the choices" ;;
    deploy-path) [[ $v =~ ^(1|2|github-integration|ci-job)$ ]] || echo "not one of the choices" ;;
    production-url) [[ ${v,,} =~ ^not[\ -]decided$ ]] || [[ $v =~ ^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?(/[A-Za-z0-9._~/%-]*)?$ ]] \
            || echo "not https://<host>[/<path>] without user name, query or fragment" ;;
    supabase-region) [[ $v =~ ^[a-z]{2}-[a-z]+-[0-9]$ ]] || echo "not a region like eu-central-1" ;;
  esac
}
declare -A WHAT=([name]="project name" [description]="description" [repo]="repo" [hosting]="hosting"
  [production-url]="production URL" [deploy-path]="deploy path" [supabase-name]="Supabase project name"
  [supabase-region]="Supabase region")

# --- default repo from the git remote (local only; userinfo stripped, never printed) ---
DEFAULT_REPO=""
if remote=$(git remote get-url origin 2>/dev/null); then
  # any userinfo counts as a credential, except the plain user name `git` of GitHub's ssh forms (ssh://git@, git@)
  ui=""
  if [[ $remote =~ ^[A-Za-z][A-Za-z0-9+.-]*://([^/@]*)@ ]]; then ui=${BASH_REMATCH[1]}
  elif [[ $remote =~ ^([^/@:]+)@[^/]*: ]]; then ui=${BASH_REMATCH[1]}
  fi
  if [ -n "$ui" ] && { [[ $remote =~ ^https?:// ]] || [ "$ui" != git ]; }; then
    echo "warning: your git remote URL holds a credential: remove it"
  fi
  unset ui
  if [[ $remote =~ ^(https?://([^/@]*@)?|ssh://([^/@]*@)?|[^/@:]+@)github\.com[:/]([^/]+)/([^/]+)$ ]]; then
    DEFAULT_REPO="${BASH_REMATCH[4]}/${BASH_REMATCH[5]%.git}"
    [ -n "$(check repo "$DEFAULT_REPO")" ] && DEFAULT_REPO=""
  fi
fi
[ "$MODE" = non-interactive ] && [ -z "${A[repo]}" ] && [ -z "${GIVEN[repo]-}" ] && A[repo]=$DEFAULT_REPO

# --- ask (interactive) or take the given answers ---
read_answer() { # one line from stdin; a NUL byte in it makes the answer refused
  local line="" c nul=0
  if [ -t 0 ]; then # a terminal: whole lines, so the terminal's line editing (Backspace, Ctrl-U) works
    IFS= read -r line || true
    printf '%s' "$line"; return
  fi
  # piped input: byte by byte, so a NUL byte (which a terminal can't send) is seen
  while IFS= read -r -n 1 -d '' c; do # NUL is the delimiter here, so a NUL byte reads as an empty character
    [ -z "$c" ] && { nul=1; continue; }
    [ "$c" = $'\n' ] && break
    line+=$c
  done
  [ "$nul" = 1 ] && line+=$'\x01'
  printf '%s' "$line"
}
ask() { # ask <key> <prompt> <optional 0|1>
  local k=$1 prompt=$2 optional=$3 v kind
  if [ -n "${A[$k]}" ] || { [ -n "${GIVEN[$k]-}" ] && [ "$optional" = 0 ]; }; then
    kind=$(check "$k" "${A[$k]}")
    [ -z "$kind" ] && return 0
    echo "refused: ${WHAT[$k]}: $kind. Nothing was written."
    [ "$MODE" = interactive ] || exit 1
    [ "$k" = repo ] && [ "${A[$k]}" = "$DEFAULT_REPO" ] && DEFAULT_REPO=""
    A[$k]=""
  fi
  if [ "$MODE" != interactive ]; then [ "$optional" = 1 ] && return 0; echo "missing: ${WHAT[$k]}" >&2; usage; fi
  while :; do
    printf '%s' "$prompt"
    v=$(read_answer) || true
    [ -z "$v" ] && [ "$k" = repo ] && v=$DEFAULT_REPO
    [ -z "$v" ] && [ "$k" = production-url ] && v="not decided" # most new projects have none yet
    [ -z "$v" ] && [ "$optional" = 1 ] && return 0
    kind=$(check "$k" "$v")
    [ -z "$kind" ] && { A[$k]=$v; return 0; }
    echo "refused: ${WHAT[$k]}: $kind. Nothing was written."
    [ -t 0 ] || [ -n "$v" ] || exit 1 # end of piped input
  done
}
[ "$MODE" = interactive ] && echo "This script never asks for a key, token, password, connection string, project ref, App id or private key. Don't type one."
ask name "Project name: " 0
ask description "What it does (2 sentences): " 0
ask repo "GitHub repo owner/name${DEFAULT_REPO:+ [$DEFAULT_REPO]}: " 0
ask hosting "Hosting (1 Supabase-hosted, 2 self-hosted Supabase, 3 plain Postgres): " 0
ask production-url "Production URL (https://...), or Enter if not decided yet: " 0
ask deploy-path "Deploy path (1 Supabase GitHub integration, 2 CI job): " 0
ask supabase-name "Supabase project display name (optional, Enter to skip): " 1
ask supabase-region "Supabase region, e.g. eu-central-1 (optional, Enter to skip): " 1

# --- values for every placeholder ---
SLUG=$(slug_of "${A[name]}")
version_in() { # version_in <file> <regex with one group>: the first match, or "see <file>"
  local t=""; readfile "$1" t 2>/dev/null || t=""
  if [[ $t =~ $2 ]]; then printf '%s' "${BASH_REMATCH[1]}"; else printf 'see `%s`' "$1"; fi
}
pkgv() { version_in package.json "\"$1\": \"([0-9][0-9A-Za-z.+-]*)\""; }
case "${A[hosting]}" in 1|supabase-hosted) HOST="Supabase-hosted" ;; 2|self-hosted) HOST="self-hosted Supabase" ;; *) HOST="plain Postgres" ;; esac
case "${A[deploy-path]}" in 1|github-integration) DEPLOY="Supabase GitHub integration" ;; *) DEPLOY="CI job (supabase db push)" ;; esac
URL=${A[production-url]}; [[ ${URL,,} =~ ^not[\ -]decided$ ]] && URL="not decided yet"
SB="not created yet"
[ -n "${A[supabase-name]}" ] && SB=${A[supabase-name]}
[ -n "${A[supabase-region]}" ] && SB="$SB, region ${A[supabase-region]}"
TODO="not decided yet (fill in by hand before the first task)"
declare -A V=(
  [PROJECT_NAME]="${A[name]}" [PROJECT_DESCRIPTION]="${A[description]}" [HOSTING_TYPE]="$HOST"
  [REPO_URL]="https://github.com/${A[repo]}" [SUPABASE_PROJECT]="$SB" [PRODUCTION_URL]="$URL" [DEPLOY_PATH]="$DEPLOY"
  [NODE_VERSION]="$(version_in .nvmrc '([0-9]+[0-9.]*)')"
  [NPM_VERSION]="$(version_in package.json '"packageManager": "npm@([0-9][0-9A-Za-z.+-]*)"')"
  [SUPABASE_CLI_VERSION]="$(pkgv supabase)"
  [POSTGRES_MAJOR]="$(version_in supabase/config.toml 'major_version = ([0-9]+)')"
  [FRAMEWORK_VERSIONS]="Next.js $(pkgv next), React $(pkgv react), TypeScript $(pkgv typescript)"
  [TEST_RUNNER_VERSION]="$(pkgv vitest)" [LINT_VERSION]="ESLint $(pkgv eslint), eslint-config-next $(pkgv eslint-config-next)"
  [CSP_E2E_TESTS]="none yet (list them once they exist)" [PROXY_BYPASS_E2E_TESTS]="none yet (list them once they exist)"
  [FOLDER_LAYOUT]="$TODO" [NAMING]="$TODO" [API_STYLE]="$TODO" [VALIDATION_LIBRARY]="$TODO" [ERROR_FORMAT]="$TODO"
  [EXAMPLE_FILES]="$TODO" [BASELINE_NA_ROWS]="| - | not decided yet: security lists the rows in the first threat model |"
)

# fill <text> <allowed names...>: one left-to-right pass; replaced text is never scanned again. Fails on any other {{.
fill() {
  local rest=$1 out="" name; shift
  local allowed=" $* "
  while [[ $rest == *"{{"* ]]; do
    out+=${rest%%"{{"*}; rest=${rest#*"{{"}
    [[ $rest == *"}}"* ]] || return 1
    name=${rest%%"}}"*}; rest=${rest#*"}}"}
    [[ $allowed == *" $name "* ]] || return 1
    if [ "$name" = PROJECT_SLUG ]; then out+=$SLUG; else out+=${V[$name]}; fi
  done
  [[ $rest == *"}}"* ]] && return 1
  printf '%s' "$out$rest"
}

# --- write all-or-nothing: temp files next to each target, a backup link of each original, then renames ---
TMPS=() BAKS=() RENAMED=0
cleanup() { [ ${#TMPS[@]} -gt 0 ] && rm -f -- "${TMPS[@]}"; [ ${#BAKS[@]} -gt 0 ] && rm -f -- "${BAKS[@]}"; }
# die <why>: puts back the first $RENAMED targets (ln -f, not mv: the original inode, mode and content come back),
# removes temps and backups. If a put-back fails, that backup is kept and named, and the message says so.
die() {
  trap '' INT TERM HUP
  local j bad=""
  for ((j = 0; j < RENAMED; j++)); do ln -f -- "${BAKS[$j]}" "${TARGETS[$j]}" 2>/dev/null || bad+=" ${TARGETS[$j]} (original kept as ${BAKS[$j]})"; done
  if [ -n "$bad" ]; then
    rm -f -- "${TMPS[@]}"
    echo "bootstrap-new-project: $1, and could not put back:$bad. Restore them by hand (git checkout -- <file>)."
    exit 1
  fi
  cleanup; echo "bootstrap-new-project: $1. Nothing was written."; exit 1
}
trap 'die "interrupted"' INT TERM HUP
for f in "${TARGETS[@]}"; do
  if [ "$f" = PROJECT_CONTEXT.md ]; then text=$(fill "$CONTEXT" "${!V[@]}" && printf x) || die "$f holds an unknown placeholder"
  else # only the exact {{PROJECT_SLUG}} marker; other {{ }} (e.g. config.toml's SMS template) stay as they are
    readfile "$f" src || die "can't read $f"
    [[ $src == *"{{PROJECT_SLUG}}"* ]] || die "$f holds no {{PROJECT_SLUG}}"
    text="${src//"{{PROJECT_SLUG}}"/"$SLUG"}x"
  fi
  text=${text%x}
  tmp=$(mktemp "$(dirname "$f")/.bootstrap.XXXXXX") || die "can't write next to $f"
  TMPS+=("$tmp")
  printf '%s' "$text" >"$tmp" && chmod 644 "$tmp" || die "can't write next to $f"
done
for i in "${!TARGETS[@]}"; do # the originals stay reachable until every rename is done
  f=${TARGETS[$i]} bak="$(dirname "${TARGETS[$i]}")/.bootstrap-orig.$$.$i"
  [ -e "$bak" ] || [ -L "$bak" ] && die "can't back up $f"
  BAKS+=("$bak")
  ln -- "$f" "$bak" 2>/dev/null || cp -p -- "$f" "$bak" 2>/dev/null || die "can't back up $f"
done
for i in "${!TARGETS[@]}"; do
  RENAMED=$((i + 1)) # counted first: putting back a target that wasn't replaced yet is harmless
  mv -f -- "${TMPS[$i]}" "${TARGETS[$i]}" || { RENAMED=$i; die "can't replace ${TARGETS[$i]}"; }
done
trap '' INT TERM HUP
rm -f -- "${BAKS[@]}"
TMPS=() BAKS=() RENAMED=0
trap - INT TERM HUP
WROTE="${TARGETS[*]}"
# Q5: the template repo's own maintenance brief, which every template copy ships; it belongs to the template repo
# only, so a new project never keeps it.
if in_repo tasks/template/TASK_BRIEF.md; then # never through a symlinked tasks/ or tasks/template/ (F10)
  if rm -f -- tasks/template/TASK_BRIEF.md && [ ! -e tasks/template/TASK_BRIEF.md ]; then
    rmdir tasks/template 2>/dev/null
    WROTE="$WROTE; removed tasks/template/TASK_BRIEF.md (the template's own maintenance brief)"
  else
    WROTE="$WROTE; could not remove tasks/template/TASK_BRIEF.md: remove it by hand"
  fi
fi

echo "wrote: $WROTE (slug: $SLUG)"
git status --short 2>/dev/null
echo "Review the changes, then commit and push them to main."
echo 'Next: README.md, "Phase 0 checklist" (from step 3: review, commit, push main)'
echo "Then run: bash scripts/bootstrap-check.sh"
