#!/usr/bin/env bash
# setup-repo.sh: the whole Phase 0 setup of a repo made from the template, in one run, on your own computer with
# your own `gh` login (README, "Phase 0 checklist": steps 3, 4, 5, 7, 8 and 10; step 6 stays by hand).
#
#   cd <your repo>            # a fresh copy made with "Use this template", on main, nothing uncommitted
#   bash scripts/setup-repo.sh
#
# What it does, in order (every step first reads what is there and only changes what is missing, so a second run
# is safe and fixes only what is still wrong):
#   1. bootstrap-new-project.sh (asks its questions), then commits and pushes the result to main
#   2. labels framework-change-approved, destructive-approved, drift
#   3. environments merge-gate and production, each deploying only from main
#   4. Actions: workflow token read-only, Actions can't approve pull requests (private repo: forking off)
#   5. public repo: the Actions policy allow-gate (pull_request_target for .github/workflows/gate.yml only)
#   6. your merge-gate GitHub App, made from a manifest: you click "Create GitHub App" and then "Install" in the
#      browser. The App's private key goes from GitHub's answer straight into the merge-gate environment secret
#      GATE_APP_PRIVATE_KEY: it is never written to a file, printed, or shown to an agent.
#   7. branch protection on main (PR, checks verify/db-check/secrets from GitHub Actions and merge-gate from your App,
#      admins included, no force push, no deletion)
#   8. bootstrap-check.sh, which must end PASS
#
# Agents never run this: it needs the repository owner's login and makes the App key. It asks for no secret.
# Exit codes: 0 done (bootstrap-check PASS), 1 a step failed (the message says which and what to do), 2 usage.
set -uo pipefail

usage() { sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
DRY=0
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;; # reads and reports, changes nothing (no bootstrap, no App)
    -h|--help) usage ;;
    *) usage ;;
  esac
done

(( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 3) )) \
  || { echo "setup-repo: needs bash 4.3 or newer" >&2; exit 2; }

exec 3>&1 # step messages go to fd 3, so they show even when a command's own output is thrown away
say()  { printf '\n== %s\n' "$*"; }
done_() { echo "   ok: $*"; }
die()  { echo; echo "setup-repo: STOPPED: $1"; [ -n "${2:-}" ] && echo "  what to do: $2"; exit 1; }
change() { # change <description> <command...>: runs it, or only says so in --dry-run
  local what=$1; shift
  if [ "$DRY" = 1 ]; then echo "   would: $what" >&3; return 0; fi
  "$@" || return 1
  echo "   done: $what" >&3
}

# json <expression>: reads JSON on stdin, prints the JS expression's value (j is the parsed JSON). Empty on error.
json() {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);const v=('"$1"');
    if(v!==undefined&&v!==null)process.stdout.write(typeof v==="string"?v:JSON.stringify(v));}catch(e){}});'
}
# api <method> <path> [gh api args...]: gh api with the answer on stdout. On failure, $(api_err) prints gh's message.
# The message goes to a file, not a variable: api usually runs inside $(...), and a variable set there is lost.
API_ERR_FILE=$(mktemp "${TMPDIR:-/tmp}/setup-repo.XXXXXX")
trap 'rm -f "$API_ERR_FILE"' EXIT
api() {
  local m=$1 p=$2; shift 2
  gh api --method "$m" -H "X-GitHub-Api-Version: 2022-11-28" "$p" "$@" 2>"$API_ERR_FILE"
}
api_err() { tr '\n' ' ' <"$API_ERR_FILE"; }
api_code() { api_err | grep -oE 'HTTP [0-9]{3}' | tail -1 | cut -d' ' -f2; }

open_url() { # prints the URL and tries to open it in the default browser
  echo "   Opening in your browser: $1"
  echo "   (if nothing opens, copy that address into your browser)"
  case "${OSTYPE:-}" in
    msys*|cygwin*) rundll32 url.dll,FileProtocolHandler "$1" >/dev/null 2>&1 ;; # not cmd.exe: it splits a URL at &
    darwin*) open "$1" >/dev/null 2>&1 ;;
    *) xdg-open "$1" >/dev/null 2>&1 ;;
  esac
  return 0
}

# ---------------------------------------------------------------- 0. preflight
say "Checking your computer and the repo"
command -v git >/dev/null || die "git is not installed" "install Git for Windows (it includes Git Bash)"
command -v node >/dev/null || die "node is not installed" "install Node at the version in .nvmrc"
command -v gh >/dev/null || die "the GitHub CLI gh is not installed" "install it from https://cli.github.com, then run: gh auth login"
gh auth status >/dev/null 2>&1 || die "gh is not signed in" "run: gh auth login   (GitHub.com, HTTPS, log in with a web browser)"
ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || die "this folder is not a git repository" "cd into your repo folder first"
cd "$ROOT" || exit 1
for f in scripts/bootstrap-new-project.sh scripts/bootstrap-check.sh .github/workflows/gate.yml PROJECT_CONTEXT.md; do
  [ -f "$f" ] || die "$f is missing: this doesn't look like a repo made from the template" "cd into the repo you made with 'Use this template'"
done
REMOTE=$(git config --get remote.origin.url 2>/dev/null) || die "the repo has no remote named origin" "clone it from GitHub with: git clone https://github.com/<you>/<repo>.git"
if [[ $REMOTE =~ github\.com[:/]([^/]+)/([^/]+)$ ]]; then REPO="${BASH_REMATCH[1]}/${BASH_REMATCH[2]%.git}"
else die "origin is not a github.com repo (${REMOTE#*@})"; fi # never print what is before @: it may be a token
ME=$(api GET user | json 'j.login') || true
[ -n "$ME" ] || die "could not read your GitHub account through gh ($(api_err))" "run: gh auth login"
REPO_JSON=$(api GET "repos/$REPO") || die "could not read $REPO ($(api_err))" "check the repo name and that gh is signed in as its owner"
OWNER_TYPE=$(json 'j.owner&&j.owner.type' <<<"$REPO_JSON")
OWNER=$(json 'j.owner&&j.owner.login' <<<"$REPO_JSON")
PRIVATE=$(json 'String(j.private)' <<<"$REPO_JSON")
REPO_ID=$(json 'j.id' <<<"$REPO_JSON")
ADMIN=$(json 'String(!!(j.permissions&&j.permissions.admin))' <<<"$REPO_JSON")
# GitHub's own spelling of the name: the origin URL may differ in case, and later checks compare names exactly
FULL=$(json 'j.full_name' <<<"$REPO_JSON"); [ -n "$FULL" ] && REPO=$FULL
[ "$OWNER_TYPE" = User ] || die "$REPO is owned by an organization: merge-gate label approval needs a repo under your personal account" "make the repo again from the template under your own account (README step 1)"
[ "$OWNER" = "$ME" ] || die "gh is signed in as $ME, but the repo belongs to $OWNER" "run gh auth login as $OWNER"
[ "$ADMIN" = true ] || die "your gh login has no admin rights on $REPO"
if [ "$PRIVATE" = true ]; then
  PLAN=$(api GET user | json 'j.plan&&j.plan.name')
  [ "$PLAN" = free ] && die "$REPO is private and your GitHub plan is Free: branch protection and environments need GitHub Pro for private repos" \
    "make the repo public (Settings > General > Danger Zone > Change visibility), or upgrade to GitHub Pro, then run this again"
fi
done_ "$REPO, owned by you ($ME), $([ "$PRIVATE" = true ] && echo private || echo public)"

# ---------------------------------------------------------------- 1. bootstrap
say "1/8 Bootstrap (project name and details)"
if grep -q '{{' PROJECT_CONTEXT.md; then
  if [ "$DRY" = 1 ]; then echo "   would: run bootstrap-new-project.sh, commit, push main"
  else
    [ "$(git rev-parse --abbrev-ref HEAD)" = main ] || die "you are not on the main branch" "run: git switch main"
    [ -z "$(git status --porcelain)" ] || die "the repo has uncommitted changes" "commit or remove them first (git status shows them)"
    git fetch -q origin main || die "git fetch failed" "check your internet connection"
    [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || die "your main is not the same as GitHub's main" "run: git pull"
    bash scripts/bootstrap-new-project.sh --interactive --repo "$REPO" || die "bootstrap-new-project.sh did not finish" "read its message above, then run this script again"
    git add -A \
      && git commit -q -m "Bootstrap project (scripts/setup-repo.sh)" \
      || die "could not commit the bootstrap changes" "run git status to see why"
    git push -q origin main || die "git push to main failed" "if main is already protected, push the commit on a branch and open a PR"
    done_ "bootstrapped, committed and pushed to main"
  fi
else
  done_ "already bootstrapped (PROJECT_CONTEXT.md has no placeholder)"
fi

# ---------------------------------------------------------------- 2. labels
say "2/8 Labels"
declare -A LABEL_COLOR=([framework-change-approved]=b60205 [destructive-approved]=d93f0b [drift]=fbca04)
declare -A LABEL_DESC=(
  [framework-change-approved]="Only the repo owner adds this: approves a change to protected framework paths"
  [destructive-approved]="Only the repo owner adds this: approves a destructive migration"
  [drift]="Production schema differs from the migrations"
)
for l in framework-change-approved destructive-approved drift; do
  if api GET "repos/$REPO/labels/$l" >/dev/null; then done_ "label $l exists"
  else
    change "create label $l" api POST "repos/$REPO/labels" -f name="$l" -f color="${LABEL_COLOR[$l]}" -f description="${LABEL_DESC[$l]}" >/dev/null \
      || die "could not create label $l ($(api_err))"
  fi
done

# ---------------------------------------------------------------- 3. environments
say "3/8 Environments merge-gate and production (deploy only from main)"
main_only_env() { # main_only_env <name>
  local e=$1 body pols n id
  body='{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
  if api GET "repos/$REPO/environments/$e" | json 'j.deployment_branch_policy&&j.deployment_branch_policy.custom_branch_policies' | grep -qx true; then :
  else
    change "environment $e: selected branches only" api PUT "repos/$REPO/environments/$e" --input - <<<"$body" >/dev/null \
      || die "could not create or update environment $e ($(api_err))"
    [ "$DRY" = 1 ] && { echo "   would: environment $e: one branch rule, main"; return; }
  fi
  pols=$(api GET "repos/$REPO/environments/$e/deployment-branch-policies?per_page=100") || die "could not read environment $e's branch rules ($(api_err))"
  # remove every rule that isn't exactly the branch main
  for id in $(json 'j.branch_policies.filter(p=>!(p.name==="main"&&p.type==="branch")).map(p=>p.id).join(" ")' <<<"$pols"); do
    change "environment $e: remove branch rule $id" api DELETE "repos/$REPO/environments/$e/deployment-branch-policies/$id" >/dev/null \
      || die "could not remove a branch rule from $e ($(api_err))"
  done
  n=$(json 'j.branch_policies.filter(p=>p.name==="main"&&p.type==="branch").length' <<<"$pols")
  if [ "${n:-0}" = 0 ]; then
    change "environment $e: branch rule main" api POST "repos/$REPO/environments/$e/deployment-branch-policies" -f name=main -f type=branch >/dev/null \
      || die "could not add the main rule to $e ($(api_err))"
  fi
  done_ "environment $e deploys only from main"
}
main_only_env merge-gate
main_only_env production

# ---------------------------------------------------------------- 4. Actions settings
say "4/8 Actions settings"
WF=$(api GET "repos/$REPO/actions/permissions/workflow") || die "could not read the Actions settings ($(api_err))"
if [ "$(json 'j.default_workflow_permissions' <<<"$WF")" = read ] && [ "$(json 'String(j.can_approve_pull_request_reviews)' <<<"$WF")" = false ]; then
  done_ "workflow token read-only, Actions can't approve PRs"
else
  change "workflow token read-only, Actions can't approve PRs" \
    api PUT "repos/$REPO/actions/permissions/workflow" -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false >/dev/null \
    || die "could not change the Actions settings ($(api_err))"
fi
if [ "$PRIVATE" = true ] && [ "$(json 'String(j.allow_forking)' <<<"$REPO_JSON")" != false ]; then
  change "forking off (private repo)" api PATCH "repos/$REPO" -F allow_forking=false >/dev/null \
    || echo "   note: could not turn forking off ($(api_err)); for a private personal repo GitHub may not offer it, that's fine"
fi

# ---------------------------------------------------------------- 5. Actions policy for gate.yml (public repos)
say "5/8 Actions policy for the merge gate"
if [ "$PRIVATE" = true ]; then
  done_ "private repo: GitHub doesn't block pull_request_target here, no policy needed"
else
  POLS=$(api GET "repos/$REPO/actions/policies?per_page=100&has_parents=false") || POLS=""
  HAVE=$(json '(Array.isArray(j)?j:(j.policies||[])).filter(p=>p.name==="allow-gate").map(p=>p.id).join(" ")' <<<"${POLS:-null}")
  POLICY='{"name":"allow-gate","enforcement":"active","conditions":{"workflow_path":{"include":[".github/workflows/gate.yml"],"exclude":[]}},"rules":[{"type":"restrict_action_events","parameters":{"allowed_events":["pull_request_target"]}}]}'
  if [ -n "$HAVE" ]; then
    CUR=$(api GET "repos/$REPO/actions/policies/${HAVE%% *}") || CUR=""
    if [ "$(json 'JSON.stringify([j.enforcement,j.conditions&&j.conditions.workflow_path&&j.conditions.workflow_path.include,(j.rules||[]).map(r=>[r.type,r.parameters&&r.parameters.allowed_events])])' <<<"${CUR:-null}")" \
       = '["active",[".github/workflows/gate.yml"],[["restrict_action_events",["pull_request_target"]]]]' ]; then
      done_ "policy allow-gate: gate.yml may run on pull_request_target, nothing else"
    else
      change "policy allow-gate: reset to gate.yml + pull_request_target only" api PUT "repos/$REPO/actions/policies/${HAVE%% *}" --input - <<<"$POLICY" >/dev/null \
        || die "could not update the policy allow-gate ($(api_err))" "fix it by hand: README step 7"
    fi
  else
    change "policy allow-gate: gate.yml may run on pull_request_target" api POST "repos/$REPO/actions/policies" --input - <<<"$POLICY" >/dev/null \
      || die "could not create the Actions policy allow-gate ($(api_err))" \
         "create it by hand: Repo > Settings > Actions > Policies > New policy, name allow-gate, enforcement Active, target 'Include by pattern' .github/workflows/gate.yml, Restrict events: only pull_request_target. Then run this script again"
  fi
fi

# ---------------------------------------------------------------- 6. merge-gate GitHub App
say "6/8 Your merge-gate GitHub App"
APP_ID=$(api GET "repos/$REPO/environments/merge-gate/variables/GATE_APP_ID" | json 'j.value')
HAS_KEY=$(api GET "repos/$REPO/environments/merge-gate/secrets/GATE_APP_PRIVATE_KEY" | json 'j.name')
# the local page server: serves the manifest form, then waits for GitHub's redirect and prints what it carries
run_local_server() { # run_local_server <mode: manifest|install> <manifest json or ""> <state>
  node - "$@" <<'NODE'
const http = require("http");
const [mode, manifest, state] = process.argv.slice(2);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const page = (t) => `<!doctype html><meta charset="utf-8"><title>setup-repo</title><body style="font:16px sans-serif;margin:3em">${t}</body>`;
const srv = http.createServer((req, res) => {
  // only pages this script opened: a page from another site (DNS rebinding) carries a different Host
  if (req.headers.host !== `127.0.0.1:${process.env.SETUP_PORT}`) { res.writeHead(400); return res.end(); }
  const u = new URL(req.url, "http://127.0.0.1");
  if (mode === "manifest" && u.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(page(`<form id="f" method="post" action="https://github.com/settings/apps/new?state=${encodeURIComponent(state)}">
      <input type="hidden" name="manifest" value="${esc(manifest)}"><button>Continue to GitHub</button></form>
      <script>document.getElementById("f").submit()</script>`));
  }
  if (u.pathname === "/done") {
    const ok = mode === "manifest" ? u.searchParams.get("state") === state && /^[0-9a-f]{20,}$/i.test(u.searchParams.get("code") || "")
                                   : /^[0-9]+$/.test(u.searchParams.get("installation_id") || "");
    res.writeHead(ok ? 200 : 400, { "content-type": "text/html" });
    res.end(page(ok ? "Done. Go back to Git Bash." : "That answer didn't match. Go back to Git Bash."));
    if (!ok) return;
    process.stdout.write((mode === "manifest" ? u.searchParams.get("code") : u.searchParams.get("installation_id")) + "\n");
    srv.close(); setTimeout(() => process.exit(0), 200);
    return;
  }
  res.writeHead(404); res.end();
});
srv.listen(Number(process.env.SETUP_PORT), "127.0.0.1");
setTimeout(() => { process.stderr.write("timed out after 15 minutes\n"); process.exit(1); }, 15 * 60 * 1000);
NODE
}
SETUP_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
export SETUP_PORT
BASE="http://127.0.0.1:$SETUP_PORT"

if [[ $APP_ID =~ ^[0-9]+$ ]] && [ "$HAS_KEY" = GATE_APP_PRIVATE_KEY ]; then
  done_ "merge-gate already holds GATE_APP_ID ($APP_ID) and the GATE_APP_PRIVATE_KEY secret"
elif [ "$DRY" = 1 ]; then
  echo "   would: create the App from a manifest (you click Create, then Install), store GATE_APP_ID and GATE_APP_PRIVATE_KEY"
else
  [ -n "$APP_ID" ] && echo "   note: GATE_APP_ID is set but the key secret is missing: making a new App replaces both"
  NAME_SLUG=$(printf '%s' "${REPO#*/}" | tr 'A-Z' 'a-z' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//' | cut -c1-24)
  SUFFIX=$(node -e 'console.log(require("crypto").randomBytes(2).toString("hex"))')
  MANIFEST=$(node -e '
    const [name, url, base] = process.argv.slice(1);
    console.log(JSON.stringify({
      name, url, public: false,
      hook_attributes: { url, active: false },
      redirect_url: base + "/done",
      setup_url: base + "/done", setup_on_update: false,
      default_permissions: { checks: "write", metadata: "read" },
      default_events: [],
    }));' "$NAME_SLUG-merge-gate-$SUFFIX" "https://github.com/$REPO" "$BASE")
  STATE=$(node -e 'console.log(require("crypto").randomBytes(16).toString("hex"))')
  echo "   In the browser: check that the page says 'Create GitHub App for $ME', then click the green 'Create GitHub App' button."
  CODE_FILE=$(mktemp "${TMPDIR:-/tmp}/setup-repo.XXXXXX")
  run_local_server manifest "$MANIFEST" "$STATE" >"$CODE_FILE" &
  SRV=$!; sleep 1
  open_url "$BASE/"
  wait $SRV || { rm -f "$CODE_FILE"; die "no answer from GitHub (closed or timed out)" "run this script again"; }
  CODE=$(head -1 "$CODE_FILE"); rm -f "$CODE_FILE"
  # GitHub's answer holds the App's id, slug and private key. It stays in this shell's memory and goes to gh only.
  CONV=$(api POST "app-manifests/$CODE/conversions") || die "GitHub didn't hand over the new App ($(api_err))" "run this script again within an hour; delete the half-made App in Settings > Developer settings > GitHub Apps"
  # piped, never a here-string: bash may write a here-string to a temp file, and this text holds the key
  APP_ID=$(printf '%s' "$CONV" | json 'j.id'); APP_SLUG=$(printf '%s' "$CONV" | json 'j.slug')
  APP_OWNER=$(printf '%s' "$CONV" | json 'j.owner&&j.owner.login')
  [[ $APP_ID =~ ^[0-9]+$ ]] && [ -n "$APP_SLUG" ] || { CONV=""; die "GitHub's answer had no App id"; }
  # the App belongs to whoever the browser was signed in as; only an App you own may hold the gate key
  [ "$APP_OWNER" = "$ME" ] || { CONV=""; die "the new App $APP_SLUG belongs to '$APP_OWNER', not to you ($ME): the browser was signed in to another account" "delete that App (its Settings > Developer settings > GitHub Apps), sign the browser in as $ME, then run this script again"; }
  printf '%s' "$CONV" | json 'j.pem' | gh secret set GATE_APP_PRIVATE_KEY --env merge-gate --repo "$REPO" >/dev/null \
    || { CONV=""; die "could not store the App key as the merge-gate secret" "on the App's page (Settings > Developer settings > GitHub Apps > $APP_SLUG) delete the App, then run this script again"; }
  # kept in memory (never on disk) only until the installation is checked below, then dropped
  APP_PEM=$(printf '%s' "$CONV" | json 'j.pem'); CONV=""
  api PATCH "repos/$REPO/environments/merge-gate/variables/GATE_APP_ID" -f name=GATE_APP_ID -f value="$APP_ID" >/dev/null \
    || api POST "repos/$REPO/environments/merge-gate/variables" -f name=GATE_APP_ID -f value="$APP_ID" >/dev/null \
    || die "could not store GATE_APP_ID ($(api_err))" "Repo > Settings > Environments > merge-gate > Add variable GATE_APP_ID = $APP_ID, then run this script again"
  done_ "App $APP_SLUG (id $APP_ID) made; its key is stored only as the merge-gate secret GATE_APP_PRIVATE_KEY"
fi

# installed on this repo only? GitHub shows an App's installations only to the App itself, so this signs a short-lived
# App token (JWT) with the key while it is still in memory, right after the App was made. On a later run the key is
# only in the merge-gate secret, so you check the App's settings page and answer.
APP_PEM=${APP_PEM:-}
inst_check() { # sets INST: "ok", "none" (no installation on your account), "other: <repos>", or "unknown"
  INST=unknown
  [ -n "$APP_PEM" ] || return 0
  local r
  r=$(printf '%s' "$APP_PEM" | node -e '
    const crypto = require("crypto");
    const [appId, owner, base] = process.argv.slice(1);
    let pem = ""; process.stdin.on("data", (d) => (pem += d)).on("end", async () => {
      try {
        const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
        const now = Math.floor(Date.now() / 1000);
        const data = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iat: now - 60, exp: now + 540, iss: appId });
        const jwt = data + "." + crypto.sign("RSA-SHA256", Buffer.from(data), pem).toString("base64url");
        const h = (t, kind) => ({ authorization: kind + " " + t, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "setup-repo" });
        const get = async (path, t, kind, method = "GET") => {
          const res = await fetch(base + path, { method, headers: h(t, kind) });
          if (!res.ok) throw new Error(path + " " + res.status);
          return res.status === 204 ? null : res.json();
        };
        const inst = (await get("/app/installations?per_page=100", jwt, "Bearer")).filter((i) => i.account && i.account.login.toLowerCase() === owner.toLowerCase());
        if (inst.length === 0) return console.log("none");
        const tok = await get("/app/installations/" + inst[0].id + "/access_tokens", jwt, "Bearer", "POST");
        let names = "ALL repositories";
        if (tok.repository_selection !== "all") names = (await get("/installation/repositories?per_page=100", tok.token, "token")).repositories.map((r) => r.full_name).join(" ");
        await get("/installation/token", tok.token, "token", "DELETE").catch(() => {});
        console.log(names);
      } catch (e) { console.log("unknown"); }
    });' "$APP_ID" "$OWNER" "${SETUP_GITHUB_API:-https://api.github.com}")
  case "$r" in
    unknown|"") INST=unknown ;;
    none) INST=none ;;
    "$REPO") INST=ok ;;
    *) INST="other: $r" ;;
  esac
}
ask_yes() { # ask_yes <question>: true on y/yes; stops when there's no terminal to ask in
  local a
  if [ -n "${SETUP_ANSWER:-}" ]; then a=$SETUP_ANSWER; echo "   $1 [y/n] $a (SETUP_ANSWER)"; [[ ${a,,} =~ ^y(es)?$ ]]; return; fi # tests
  [ -t 0 ] || die "can't check the App's installation without asking you, and there's no terminal to ask in" "run this script in Git Bash"
  printf '   %s [y/n] ' "$1"; IFS= read -r a || a=""
  [[ ${a,,} =~ ^y(es)?$ ]]
}
INSTALL_FIX="Settings > Applications > Installed GitHub Apps > Configure next to the merge-gate App: Repository access 'Only select repositories', ${REPO#*/} only. Then run this script again"
open_install() {
  [ -z "${APP_SLUG:-}" ] && APP_SLUG=$(api GET "apps/$APP_ID" | json 'j.slug')
  [ -n "$APP_SLUG" ] || die "can't find the App with id $APP_ID" "check GATE_APP_ID in Settings > Environments > merge-gate"
  echo "   In the browser: pick 'Only select repositories', choose ${REPO#*/} (only that one), click Install."
  local idf; idf=$(mktemp "${TMPDIR:-/tmp}/setup-repo.XXXXXX")
  run_local_server install "" "" >"$idf" &
  SRV=$!; sleep 1
  open_url "https://github.com/apps/$APP_SLUG/installations/new/permissions?suggested_target_id=$(api GET user | json 'j.id')&repository_ids[]=$REPO_ID"
  wait $SRV || { rm -f "$idf"; die "the install didn't come back (closed or timed out)" "run this script again"; }
  rm -f "$idf"
}
if [ "$DRY" = 1 ]; then echo "   would: check the App is installed on $REPO only (install it if not)"
else
  inst_check
  if [ "$INST" = none ]; then open_install; inst_check; fi
  case "$INST" in
    ok) done_ "App installed on $REPO only (checked with the App's own token)" ;;
    none) die "the App is not installed on your account" "$INSTALL_FIX" ;;
    other:*) die "the App's installation reaches ${INST#other: }, not only $REPO" "$INSTALL_FIX" ;;
    unknown)
      echo "   Check by hand: open https://github.com/settings/installations and click Configure next to ${APP_SLUG:-your merge-gate App (id $APP_ID)}."
      if ask_yes "Is it installed, with 'Only select repositories' and only ${REPO#*/} listed? (n = open the install page)"; then
        done_ "App installed on $REPO only (you checked)"
      else
        open_install
        ask_yes "Done? Does that page now show 'Only select repositories' with only ${REPO#*/}?" || die "the App's installation isn't limited to $REPO" "$INSTALL_FIX"
        done_ "App installed on $REPO only (you checked)"
      fi ;;
  esac
fi
APP_PEM=""

# ---------------------------------------------------------------- 7. branch protection
say "7/8 Branch protection on main"
if ! [[ $APP_ID =~ ^[0-9]+$ ]]; then
  [ "$DRY" = 1 ] && echo "   would: protect main (needs the App id from step 6)" || die "no App id for the merge-gate check"
else
  PROT=$(node -e '
    const app = Number(process.argv[1]);
    console.log(JSON.stringify({
      required_status_checks: { strict: false, checks: [
        { context: "verify", app_id: 15368 }, { context: "db-check", app_id: 15368 },
        { context: "secrets", app_id: 15368 }, { context: "merge-gate", app_id: app } ] },
      enforce_admins: true,
      required_pull_request_reviews: { required_approving_review_count: 0, dismiss_stale_reviews: false, require_code_owner_reviews: false },
      restrictions: null,
      allow_force_pushes: false, allow_deletions: false,
    }));' "$APP_ID")
  change "main: PR required, checks verify/db-check/secrets (GitHub Actions) + merge-gate (App $APP_ID), admins included, no force push or deletion" \
    api PUT "repos/$REPO/branches/main/protection" --input - <<<"$PROT" >/dev/null \
    || { [ "$(api_code)" = 403 ] && die "GitHub refused branch protection ($(api_err))" "a private repo needs GitHub Pro: make it public or upgrade, then run this script again"
         die "could not set branch protection ($(api_err))" "set it by hand (README step 7), then run this script again"; }
fi

# ---------------------------------------------------------------- 8. bootstrap-check
say "8/8 bootstrap-check"
if [ "$DRY" = 1 ]; then echo "   would: run bash scripts/bootstrap-check.sh"; exit 0; fi
bash scripts/bootstrap-check.sh; RC=$?
echo
if [ "$RC" = 0 ]; then
  echo "setup-repo: DONE. Phase 0 is complete apart from Supabase (README step 6), which you do when the project needs a production database."
else
  echo "setup-repo: bootstrap-check did not pass. Each FAIL line above says what to fix; then run this script again."
fi
exit $RC
