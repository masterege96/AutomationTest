#!/usr/bin/env bash
# new-workspace.sh: makes a local workspace repo for one customer (task 6a, AC2; threat model W1.8).
#   bash scripts/new-workspace.sh <customer> <owner>/<repo> [<target-dir>]
# The skeleton is copied from this framework repo's committed templates/workspace (git objects of HEAD, never the
# working tree), {{CUSTOMER}} and {{APP_REPO}} are filled in, and the result is a new git repo with one commit on
# main. Default target: ./ws-<customer>. No network: nothing is created on GitHub (the person makes the private repo).
# Exit codes: 0 done, 1 failed (nothing left behind), 2 usage or refused input.
set -uo pipefail

die() { echo "new-workspace: $1" >&2; exit "${2:-1}"; }
usage() { echo "usage: bash scripts/new-workspace.sh <customer> <owner>/<repo> [<target-dir>]" >&2; [ -n "${1-}" ] && echo "new-workspace: $1" >&2; exit 2; }

[ $# -ge 2 ] && [ $# -le 3 ] || usage "two or three arguments needed"
CUSTOMER=$1 APP=$2 TARGET=${3-}
# Checked before any use. The patterns hold no character that is special to sed's s#...#...# below or to a shell.
[[ $CUSTOMER =~ ^[a-z0-9][a-z0-9-]{0,38}$ ]] || usage "customer must be 1-39 of a-z, 0-9 and '-', starting with a letter or digit"
# GitHub's own rules: an owner is 1-39 letters, digits and single hyphens, not at either end; a repo name is
# letters, digits, '.', '_' and '-', not only dots and not ending in '.' or .git.
[[ $APP =~ ^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$ ]] || usage "app repo must be <owner>/<repo> as on GitHub"
[[ ${APP%%/*} != *--* ]] || usage "app repo owner can't hold '--'"
case "${APP#*/}" in *.|*.git) usage "app repo name can't end in '.' or .git" ;; esac
[ -n "$TARGET" ] || TARGET="ws-$CUSTOMER"
case "$TARGET" in -*) usage "target dir can't start with '-'" ;; esac
[[ $TARGET != *$'\n'* ]] || usage "target dir can't hold a newline"

FW=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P) || die "can't find the framework repo"
PARENT=$(dirname -- "$TARGET")
[ -e "$TARGET" ] || [ -L "$TARGET" ] && usage "target already exists: $TARGET"
[ -d "$PARENT" ] || usage "parent folder doesn't exist: $PARENT"
# No symlink on the way from here to the target (link/sub/ws would write through link). Folders above the current
# one (macOS /tmp, a symlinked projects folder) are the person's own setup and are not checked for a relative target.
p=""; IFS=/ read -ra parts <<<"$PARENT"
for c in "${parts[@]}"; do
  [ -z "$c" ] && { p=/; continue; }
  p=${p:+${p%/}/}$c
  [ "$c" = . ] && continue
  [ -L "$p" ] && usage "a folder on the way to the target is a symlink: $p"
done

# Git never runs customer or user config hooks here (W1.9), and no inherited GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE
# or the like can point a command at another repo (run from a hook, `git rebase -x` or an alias, they are set).
# Kept: the commit identity (GIT_AUTHOR_*, GIT_COMMITTER_*) and which global config file to read.
while IFS= read -r v; do unset "$v"; done < <(compgen -e | grep '^GIT_' | grep -Ev '^GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)$|^GIT_CONFIG_GLOBAL$' || true)
G=(git -c core.fsmonitor= -c core.hooksPath=/dev/null -c core.excludesFile=/dev/null --no-replace-objects)
export GIT_CONFIG_NOSYSTEM=1

"${G[@]}" -C "$FW" cat-file -e HEAD:templates/workspace/WORKSPACE 2>/dev/null \
  || die "the framework's HEAD has no templates/workspace (commit it first)"
# The skeleton may hold regular files only: no symlink, submodule or executable surprise.
while IFS= read -r -d '' rec; do
  mode=${rec%% *}
  [ "$mode" = 100644 ] || die "skeleton holds a non-regular file (mode $mode); refusing"
done < <("${G[@]}" -C "$FW" ls-tree -r -z HEAD -- templates/workspace)

# The identity the new repo's commit will use (global config, or GIT_AUTHOR_*/GIT_COMMITTER_* set by the caller).
(cd / && "${G[@]}" var GIT_COMMITTER_IDENT >/dev/null 2>&1 && "${G[@]}" var GIT_AUTHOR_IDENT >/dev/null 2>&1) \
  || die "git has no user.name / user.email: run git config --global user.name and user.email first"
mkdir -- "$TARGET" || die "can't create $TARGET"
cleanup() { rm -rf -- "$TARGET"; }
trap 'cleanup; die "failed at line $LINENO; nothing left behind"' ERR
set -E
"${G[@]}" -C "$FW" archive --format=tar HEAD:templates/workspace | tar -x -C "$TARGET" --no-same-owner --no-same-permissions
while IFS= read -r -d '' f; do
  sed "s#{{CUSTOMER}}#$CUSTOMER#g; s#{{APP_REPO}}#$APP#g" -- "$f" >"$f.new" && mv -- "$f.new" "$f" # no GNU-only sed -i
done < <(find "$TARGET" -type f -print0)
if grep -rq '{{' -- "$TARGET"; then false; fi

"${G[@]}" -C "$TARGET" init -q -b main
# The repo must be the new folder itself, never one around it or elsewhere. Asked as "no way up to the top and the git
# dir is ./.git", not by comparing paths: Git for Windows prints C:/... where Git Bash's pwd prints /c/...
[ -z "$("${G[@]}" -C "$TARGET" rev-parse --show-cdup)" ] && [ "$("${G[@]}" -C "$TARGET" rev-parse --git-dir)" = .git ] || false
"${G[@]}" -C "$TARGET" add -A -- .
"${G[@]}" -C "$TARGET" commit -q --no-verify -m "Workspace for $CUSTOMER ($APP)"
trap - ERR
echo "new-workspace: made $TARGET for $CUSTOMER, app repo $APP (one commit on main)"
echo "new-workspace: next: create the private repo ws-$CUSTOMER on GitHub and push main to it"
