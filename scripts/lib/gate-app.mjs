// gate-app.mjs: the person's side of the one GitHub App (task 6b; threat model specs/6b). Run only through
// scripts/gate-app.sh (create, token push, report) and scripts/onboard-customer.sh (onboard); those wrappers refuse
// xtrace and a terminal stdout for tokens, drop NODE_OPTIONS/NODE_DEBUG and GATE_APP_KEY_FILE, and pass:
//   node gate-app.mjs <command> --os <windows|posix> --key-set <0|1> --key <path> --bash <path> -- <args...>
//
// Everything that touches the App key, the App token (JWT) or an installation token happens in this one process: the
// key is read from its file here and never passes through bash, argv, the environment or a temp file; the JWT and
// tokens live only in memory and go out only in an HTTP header (fetch), except `token push`, whose one stdout line is
// the push token (K4, K5). Every GitHub answer is untrusted input: parsed with JSON.parse, every field checked against
// a fixed pattern before use, printed only through esc() (U1, U3).
//
// Files on the person's side, all in the key's folder (dirname of GATE_APP_KEY_FILE, default ~/.gate-app/):
//   key.pem (or the file named)  the App private key, written once by `create` (mode 600 / owner-only ACL)
//   app.json                     the App record (B5): {"id", "slug", "owner"}, written once by `create`
//   repos.json                   onboarded repos (U2): {"repos": {"<owner>/<repo>": {"id": <repo id>, "merge": "manual"|"auto"}}}
//                                ("merge" is the customer's choice, task 6fix; a missing value means manual)
//
// Who is in charge (task 6fix, tasks/decisions/2026-12-10-6fix-customer-in-charge.md): the CUSTOMER owns their app
// repo (their own account or their company's organization), installs this App on the repos they choose, sets up the
// repo's safety rules themselves from a guided checklist, approves risky changes with their own label and merges their
// own PRs (or lets them merge automatically). The operator (the App's owner) never owns, approves or merges customer
// work: onboarding only READS the customer's repo through the App and records it.
//   locks/                       one lock file per repo and PR while `report` runs (R4)
//
// Environment read: GATE_GITHUB_API (test override, only http://127.0.0.1:<port>, U4), GATE_API_TIMEOUT (seconds per
// call, 1-3600, default 60), GATE_CHECK_TIMEOUT (gate-check, 1-7200, default 1800), GATE_CREATE_WAIT (the browser
// step, 1-900, default 900), USERNAME (Windows ACL check). Never reads GH_TOKEN or GITHUB_TOKEN (T8); gate-check, its
// child, gets a short-lived App read token of the one customer repo as GH_TOKEN (task 6fix).
// Exit codes: 0 done, 1 a check or call failed, 2 usage or unsafe environment.
import { spawn, spawnSync } from "node:child_process";
import { createPrivateKey, randomBytes, sign } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir as os_tmp } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esc } from "./scan.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FW = path.resolve(HERE, "..", "..");

// ---------------------------------------------------------------- fixed patterns (U1)
export const REPO_RE = /^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/; // = WS_APP_RE (6a)
const LOGIN_RE = /^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const SLUG_RE = /^[a-z0-9-]{1,34}$/;
const SHA_RE = /^[0-9a-f]{40}$/;
// An installation token: GitHub's ghs_ prefix, then URL-safe characters only (letters, digits, '_', '-', '.'), so it
// can't carry a space, newline or quote into a header or git's credential helper. GitHub has made these longer and
// may use '_' or '-' in them; the length cap is only a sanity bound (the 6b live check met a token the old
// /^ghs_[A-Za-z0-9]{20,255}$/ refused).
const TOKEN_RE = /^ghs_[A-Za-z0-9_.-]{20,4092}$/; // at most 4096 characters in all, the revoke limit below
// tokenShape: what a refused token looks like, without any of its secret part (its prefix, length, character kinds)
export function tokenShape(t) {
  if (typeof t !== "string") return `not a string but ${t === null ? "null" : typeof t}`;
  const m = t.match(/^([A-Za-z]{2,4}_)/);
  const kinds = [[/[A-Za-z]/, "letters"], [/[0-9]/, "digits"], [/_/, "'_'"], [/-/, "'-'"], [/\./, "'.'"], [/[^A-Za-z0-9_.-]/, "other characters"]]
    .filter(([re]) => re.test(t.slice(m ? m[1].length : 0))).map(([, n]) => n);
  return `prefix ${m ? m[1].slice(0, -1) : "none"}, ${t.length} characters, uses ${kinds.join(", ") || "nothing"}`;
}
const PR_RE = /^[1-9][0-9]{0,9}$/;
const CUSTOMER_RE = /^[a-z0-9][a-z0-9-]{0,38}$/; // = WS_CUSTOMER_RE (6a)
const isId = (v) => Number.isSafeInteger(v) && v > 0 && /^[1-9][0-9]{0,15}$/.test(String(v));
const isRef = (v) => typeof v === "string" && /^[A-Za-z0-9._/-]{1,255}$/.test(v) && !v.includes("..") && !v.startsWith("-");
const repoOk = (v) => typeof v === "string" && REPO_RE.test(v) && !v.split("/")[1].startsWith(".");

// The App's permissions (brief "Decisions"; M4) and the token kinds (T1). metadata: read is added by GitHub.
export const APP_PERMISSIONS = { checks: "write", contents: "write", metadata: "read", pull_requests: "write" };
export const TOKEN_KINDS = {
  push: { contents: "write", pull_requests: "write" }, // handed to the agents of one customer (B4)
  gate: { checks: "write" }, // only inside `report`, never printed (B3, T5)
  read: { contents: "read", pull_requests: "read" }, // `report`'s and onboarding's reads of the repo, PR and rules
  merge: { contents: "write", pull_requests: "write" }, // `report` only, when the customer chose automatic merging
  list: { metadata: "read" }, // onboarding's look at the installation's repo list (P2)
  scan: { contents: "read" }, // onboarding's look at the root of the installation's OTHER repos (no workspace or framework)
};

// ---------------------------------------------------------------- output and errors
class Stop extends Error {
  constructor(msg, code = 1, hint = "") { super(msg); this.code = code; this.hint = hint; }
}
const stop = (msg, code = 1, hint = "") => { throw new Stop(msg, code, hint); };
let PREFIX = "gate-app";
const say = (s) => process.stderr.write(`${esc(s)}\n`);
const ok = (s) => say(`   ok: ${s}`);
const warn = (s) => say(`   WARN: ${s}`);

function secs(name, def, max) {
  const v = process.env[name];
  if (v === undefined) return def;
  if (!/^[1-9][0-9]{0,4}$/.test(v) || Number(v) > max) stop(`${name} must be a whole number of seconds from 1 to ${max}`, 2);
  return Number(v);
}

// ---------------------------------------------------------------- the GitHub API (U3, U4)
let API = "https://api.github.com";
let TIMEOUT = 60;
function apiBase() {
  const o = process.env.GATE_GITHUB_API;
  if (o !== undefined) {
    if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(o)) stop("GATE_GITHUB_API may only be http://127.0.0.1:<port> (a test override)", 2);
    API = o;
  }
  TIMEOUT = secs("GATE_API_TIMEOUT", 60, 3600);
}
const shownPath = (p) => esc(p.split("?")[0]);

// send: one request on a new connection (agent: false). A kept-alive socket that the server closed while idle (a long
// gate-check, many gh calls) would otherwise fail the next call (UND_ERR_SOCKET), a revoke included. Redirects are
// never followed (a 3xx is just a status not in ok). The whole exchange has the TIMEOUT limit.
function send(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, { method, headers: body === undefined ? headers : { ...headers, "content-length": Buffer.byteLength(body) }, agent: false }, (res) => {
      let text = "";
      res.setEncoding("utf8").on("data", (d) => { text += d; }).on("end", () => { clearTimeout(t); resolve({ res: { status: res.statusCode, headers: res.headers }, text }); })
        .on("error", (e) => { clearTimeout(t); reject(e); });
    });
    const t = setTimeout(() => { req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })); }, TIMEOUT * 1000);
    req.on("error", (e) => { clearTimeout(t); reject(e); });
    if (body !== undefined) req.write(body);
    req.end();
  });
}
// api(method, path, {auth, body, ok, allow404, codes, soft}): one HTTPS call, the answer parsed and checked. auth is the
// whole Authorization value (in memory only). Any status not in ok (or an allowed 404), a timeout, a redirect,
// non-JSON or X-RateLimit-Remaining: 0 stops the run; the message never holds the answer's body.
async function api(method, p, { auth, body, ok: okCodes = [200], allow404 = false, codes = {}, soft = false } = {}) {
  const headers = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "gate-app" };
  if (auth) headers.authorization = auth;
  if (body !== undefined) headers["content-type"] = "application/json";
  let res, text;
  try {
    ({ res, text } = await send(method, API + p, headers, body === undefined ? undefined : JSON.stringify(body)));
  } catch (e) {
    stop(`${method} ${shownPath(p)}: ${e && e.code === "TIMEOUT" ? `no answer within ${TIMEOUT} s` : `no answer from GitHub (${esc((e && e.code) || "network error")})`}`);
  }
  if (res.headers["x-ratelimit-remaining"] === "0") stop(`${method} ${shownPath(p)}: GitHub's rate limit is used up; try again later`);
  if (codes[res.status]) stop(codes[res.status]);
  if (allow404 && res.status === 404) return { status: 404, json: null, headers: res.headers };
  if (!okCodes.includes(res.status)) {
    // soft (task 6fix, the automatic merge): any answer comes back for the caller to judge; the body is parsed, never printed
    if (soft) { let j = null; try { j = JSON.parse(text); } catch { j = null; } return { status: res.status, json: j, headers: res.headers }; }
    stop(`${method} ${shownPath(p)}: GitHub answered HTTP ${res.status}`);
  }
  if (res.status === 204) return { status: 204, json: null, headers: res.headers };
  let json;
  try { json = JSON.parse(text); } catch { stop(`${method} ${shownPath(p)}: the answer is not JSON`); }
  if (json === null || typeof json !== "object") stop(`${method} ${shownPath(p)}: the answer is not a JSON object`);
  return { status: res.status, json, headers: res.headers };
}
const nextLink = (link) => typeof link === "string" && /<[^>]+>;\s*rel="next"/.test(link);

// gh(method, path, {input, allow404, soft}): the person's own `gh` login (onboarding and `create` only, never `token`
// or `report`: T8). `gh api -i` prints the status line and headers, then the body.
function ghEnv() {
  const env = { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" };
  for (const k of ["GH_HOST", "GH_REPO", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]) delete env[k];
  return env;
}
function gh(method, p, { input, allow404 = false, soft = false } = {}) {
  const args = ["api", "-i", "--method", method, "-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28", p.replace(/^\//, "")];
  if (input !== undefined) args.push("--input", "-");
  const r = spawnSync("gh", args, {
    input: input === undefined ? "" : JSON.stringify(input), encoding: "utf8", env: ghEnv(),
    timeout: TIMEOUT * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  if (r.error) stop(r.error.code === "ETIMEDOUT" ? `gh api ${method} ${shownPath(p)}: no answer within ${TIMEOUT} s` : (r.error.code === "ENOENT" ? "the GitHub CLI gh is not installed" : `gh could not run (${esc(r.error.code)})`));
  const out = r.stdout || "";
  const cut = out.search(/\r?\n\r?\n/);
  const head = cut < 0 ? out : out.slice(0, cut);
  const bodyText = cut < 0 ? "" : out.slice(cut).replace(/^\r?\n\r?\n/, "");
  const lines = head.split(/\r?\n/);
  const m = /^HTTP\/[0-9.]+ ([0-9]{3})\b/.exec(lines[0] || "");
  if (!m) stop(`gh api ${method} ${shownPath(p)}: gh's answer can't be read (is gh signed in? run: gh auth login)`);
  const status = Number(m[1]);
  const headers = {};
  for (const l of lines.slice(1)) { const i = l.indexOf(":"); if (i > 0) headers[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }
  if (headers["x-ratelimit-remaining"] === "0") stop(`gh api ${method} ${shownPath(p)}: GitHub's rate limit is used up; try again later`);
  if (allow404 && status === 404) return { status, json: null, headers };
  if (status < 200 || status > 299 || r.status !== 0) {
    if (soft) return { status, json: null, headers };
    stop(`gh api ${method} ${shownPath(p)}: GitHub answered HTTP ${status}`);
  }
  if (status === 204 || bodyText.trim() === "") return { status, json: null, headers };
  let json;
  try { json = JSON.parse(bodyText); } catch { stop(`gh api ${method} ${shownPath(p)}: the answer is not JSON`); }
  if (json === null || typeof json !== "object") stop(`gh api ${method} ${shownPath(p)}: the answer is not a JSON object`);
  return { status, json, headers };
}
// every page of a list answer (per_page=100, Link: next), capped at 10 pages (U3)
async function allPages(get, p, pick) {
  const out = [];
  for (let page = 1; ; page++) {
    if (page > 10) stop(`${shownPath(p)}: more than 10 pages; not read`);
    const r = await get(`${p}${p.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const items = pick(r.json);
    if (!Array.isArray(items)) stop(`${shownPath(p)}: the answer has no list`);
    out.push(...items);
    if (!nextLink(r.headers.get ? r.headers.get("link") : r.headers.link)) return out;
  }
}

// ---------------------------------------------------------------- the key's place and file (K1-K3)
const CLOUD = /^(onedrive.*|dropbox.*|google ?drive.*|icloud ?drive.*|icloud)$/i;
function gitEnv() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
  for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|NAMESPACE)$/.test(k)) delete env[k];
  return env;
}
const SAFE_GIT = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=" + (process.platform === "win32" ? "NUL" : "/dev/null"), "--no-replace-objects"];
function git(dir, args) {
  const r = spawnSync("git", ["-C", dir, ...SAFE_GIT, ...args], { encoding: "utf8", env: gitEnv(), windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) stop("git is not installed (needed to check the key's folder)");
  return r;
}
const segs = (p) => p.split(/[\\/]+/).filter(Boolean);

// keyPlace(key, keySet, create): the key path and its folder are safe (K1, K2). Returns {key, dir}.
function keyPlace(key, keySet, create) {
  const fix = "set GATE_APP_KEY_FILE to an absolute path in a folder of your own, outside every git repo and cloud-synced folder (default ~/.gate-app/key.pem)";
  if (keySet === "1" && key === "") stop("GATE_APP_KEY_FILE is empty", 1, fix);
  if (!path.isAbsolute(key) || /[\n\r]/.test(key)) stop("GATE_APP_KEY_FILE is not an absolute path", 1, fix);
  if (segs(key).some((s) => s === "." || s === "..")) stop("GATE_APP_KEY_FILE holds '.' or '..'", 1, fix);
  key = path.resolve(key);
  let dir = path.dirname(key);
  if (segs(key).some((s) => CLOUD.test(s))) stop("the key's folder is in a cloud-synced folder (OneDrive, Dropbox, Google Drive, iCloud)", 1, fix);
  // the nearest folder that exists (create makes the rest, owner-only)
  let have = dir;
  while (!fs.existsSync(have)) { const up = path.dirname(have); if (up === have) break; have = up; }
  if (have === dir && fs.lstatSync(dir).isSymbolicLink()) stop("the key's folder is a symlink", 1, fix);
  let real;
  try { real = fs.realpathSync(have); } catch { stop("the key's folder can't be resolved", 1, fix); }
  if (segs(real).some((s) => CLOUD.test(s))) stop("the key's folder is in a cloud-synced folder (OneDrive, Dropbox, Google Drive, iCloud)", 1, fix);
  for (const start of [real, have]) {
    for (let a = start; ; a = path.dirname(a)) {
      if (fs.existsSync(path.join(a, ".git"))) stop("the key's folder is inside a git repository", 1, fix);
      if (path.dirname(a) === a) break;
    }
  }
  const r = git(have, ["rev-parse", "--is-inside-work-tree"]);
  if (r.status === 0 && r.stdout.trim() === "true") stop("the key's folder is inside a git work tree", 1, fix);
  if (create && have !== dir) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  if (have === dir || create) {
    if (!fs.lstatSync(dir).isDirectory()) stop("the key's folder is not a folder", 1, fix);
  }
  return { key, dir };
}

// Windows (K3, threat model 13): language-independent. The person's SID comes from `whoami /user /fo csv /nh`; the key
// is limited with `icacls <file> /inheritance:r /grant:r *<SID>:F`; the check reads the DACL as SDDL (`icacls <file>
// /save <tmp>`): protected, and every allow ACE is that SID, SYSTEM (SY) or Administrators (BA). Only exit codes and the
// SDDL are read, never localized text or a user name (the same name can exist in another domain). whoami and icacls
// are run from %SystemRoot%\System32 by full path: Git Bash's own whoami would shadow Windows' on PATH.
const sys32 = (exe) => {
  const root = process.env.SYSTEMROOT || process.env.SystemRoot || "";
  if (!root) stop("SYSTEMROOT is not set: can't find whoami and icacls");
  return path.join(root, "System32", exe);
};
const SID_RE = /^S-1-[0-9]+(-[0-9]+){1,14}$/;
function winRun(exe, args) {
  const r = spawnSync(sys32(exe), args, { encoding: "utf8", windowsHide: true, timeout: 60_000 });
  if (r.error) stop(`${exe} could not run: can't check who may read the key file`);
  return r;
}
export function sidFromWhoami(out) { // "<domain>\<user>","<SID>"
  const m = /,"?(S-1-[0-9-]+)"?\s*$/.exec(String(out).trim());
  return m && SID_RE.test(m[1]) ? m[1] : "";
}
function mySid() {
  const r = winRun("whoami.exe", ["/user", "/fo", "csv", "/nh"]);
  const sid = r.status === 0 ? sidFromWhoami(r.stdout) : "";
  if (!sid) stop("can't read your Windows account's SID (whoami /user)", 1, "in Git Bash run: MSYS_NO_PATHCONV=1 /c/Windows/System32/whoami.exe /user /fo csv /nh");
  return sid;
}
// sddlProblem(sddl, sid): "" when the DACL is protected and allows only <sid>, SY and BA
export function sddlProblem(sddl, sid) {
  const m = /(?:^|[^A-Z])D:([A-Z]*)((?:\([^()]*\))+)/.exec(String(sddl));
  if (!m) return "the key file's access list can't be read";
  if (!m[1].includes("P")) return "the key file inherits access from its folder";
  const ok = new Set([sid, "SY", "BA", "S-1-5-18", "S-1-5-32-544"]);
  for (const ace of m[2].slice(1, -1).split(")(")) {
    const f = ace.split(";");
    if (f.length !== 6) return "the key file's access list can't be read";
    if (f[0] === "D" || f[0] === "OD") continue; // a deny entry only narrows access
    if (f[0] !== "A" && f[0] !== "OA") return "the key file's access list has an entry it can't judge";
    if (!ok.has(f[5])) return `the key file can be read by ${f[5]}`;
  }
  return "";
}
const aclHint = (key, sid) => `in Git Bash run: MSYS_NO_PATHCONV=1 icacls "$(cygpath -w '${key}')" /inheritance:r /grant:r "*${sid || "<your SID from: MSYS_NO_PATHCONV=1 /c/Windows/System32/whoami.exe /user>"}:F"   then try again`;
function limitKey({ key }, os) { // owner-only: icacls on Windows, chmod 600 elsewhere
  if (os !== "windows") { fs.chmodSync(key, 0o600); return; }
  const sid = mySid();
  const r = winRun("icacls.exe", [key, "/inheritance:r", "/grant:r", `*${sid}:F`]);
  if (r.status !== 0) stop("could not limit the key file to you (icacls exited " + r.status + ")", 1, aclHint(key, sid));
}
// keyFile(place, os): the key file exists, is a regular file and only the person can read it (K3)
function keyFile({ key }, os) {
  let st;
  try { st = fs.lstatSync(key); } catch { stop(`no key file at ${key}`, 1, "run: bash scripts/gate-app.sh create   (or set GATE_APP_KEY_FILE to where your key is)"); }
  if (!st.isFile()) stop("the key file is not a regular file (a symlink, folder or device is refused)");
  if (os === "windows") {
    const sid = mySid();
    const tmp = fs.mkdtempSync(path.join(os_tmp(), "gate-app-acl-"));
    try {
      const out = path.join(tmp, "acl.txt");
      const r = winRun("icacls.exe", [key, "/save", out]);
      let sddl = "";
      if (r.status === 0) { try { sddl = fs.readFileSync(out).toString("utf16le").replace(/^﻿/, ""); } catch { sddl = ""; } }
      const bad = r.status !== 0 ? `icacls /save exited ${r.status}` : sddlProblem(sddl, sid);
      if (bad) stop(`${bad}: the key must be readable by you only`, 1, aclHint(key, sid));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    say("   key file: only you can read it (icacls, by SID)");
  } else {
    if ((st.mode & 0o777) !== 0o600) stop(`the key file's mode is ${(st.mode & 0o777).toString(8)}, not 600`, 1, `run: chmod 600 '${key}'`);
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) stop("the key file belongs to another user");
    say("   key file: mode 600, yours (POSIX check; icacls is used on Windows only)");
  }
}

// ---------------------------------------------------------------- records (B5, U2)
function readJsonFile(file, what) {
  let st;
  try { st = fs.lstatSync(file); } catch { return null; }
  if (!st.isFile()) stop(`${what} (${file}) is not a regular file`);
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { stop(`${what} (${file}) can't be read`); }
}
function appRecord(dir, required) {
  const j = readJsonFile(path.join(dir, "app.json"), "the App record");
  if (j === null) { if (required) stop("no App record (app.json) next to the key", 1, "run: bash scripts/gate-app.sh create"); return null; }
  if (!j || !isId(j.id) || typeof j.slug !== "string" || !SLUG_RE.test(j.slug) || typeof j.owner !== "string" || !LOGIN_RE.test(j.owner)) stop("the App record (app.json) is malformed");
  return { id: j.id, slug: j.slug, owner: j.owner };
}
function reposRecord(dir) {
  const j = readJsonFile(path.join(dir, "repos.json"), "the onboarded-repos record");
  if (j === null) return {};
  if (!j || typeof j.repos !== "object" || j.repos === null || Array.isArray(j.repos)) stop("repos.json is malformed");
  for (const [k, v] of Object.entries(j.repos)) if (!repoOk(k) || !v || !isId(v.id) || (v.merge !== undefined && !MERGE_MODES.includes(v.merge))) stop("repos.json is malformed");
  return j.repos;
}
function onboarded(dir, repo) {
  const r = reposRecord(dir)[repo];
  if (!r) stop(`${repo} is not onboarded (no entry in repos.json)`, 1, `run: bash scripts/onboard-customer.sh ${repo}`);
  return r.id;
}
const MERGE_MODES = ["manual", "auto"];
const mergeMode = (dir, repo) => (reposRecord(dir)[repo] || {}).merge || "manual";
function writeFileOnce(file, text) { // exclusive create, owner-only (K2: refuses an existing file or symlink)
  const fd = fs.openSync(file, "wx", 0o600);
  try { fs.writeFileSync(fd, text); } finally { fs.closeSync(fd); }
}
function replaceFile(file, text) {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileOnce(tmp, text);
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------- the App token (JWT) and installation tokens
function makeJwt(appId, key) {
  let pem;
  try { pem = createPrivateKey(fs.readFileSync(key)); } catch { stop("the key file can't be read as a private key"); }
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iat: now - 60, exp: now + 540, iss: String(appId) })}`;
  return `${data}.${sign("RSA-SHA256", Buffer.from(data), pem).toString("base64url")}`;
}
// K6, V1: the key belongs to the recorded App, owned by the recorded person (a User)
async function checkApp(jwt, rec) {
  const { json: j } = await api("GET", "/app", {
    auth: `Bearer ${jwt}`,
    codes: { 401: "GitHub rejected the App key (HTTP 401): key rejected: rotate it (templates/workspace/README.md, 'If the App key is exposed')" },
  });
  if (!isId(j.id) || j.id !== rec.id) stop("the key belongs to another App than the one recorded in app.json");
  if (!j.owner || j.owner.login !== rec.owner || j.owner.type !== "User") stop(`the App is not owned by the user ${rec.owner}`);
}
// P2: the installation on <repo> is this App's, on the account that owns <repo> (the customer's user or organization;
// task 6fix), selected repos only
async function installationOf(jwt, rec, repo) {
  const r = await api("GET", `/repos/${repo}/installation`, { auth: `Bearer ${jwt}`, allow404: true });
  if (r.status === 404) stop(`the App is not installed on ${repo}`, 1, `install it: https://github.com/apps/${rec.slug}/installations/new  ('Only select repositories')`);
  const j = r.json;
  if (!isId(j.id)) stop("the installation answer has no valid id");
  if (j.app_id !== rec.id) stop(`${repo} has an installation of another App`);
  if (!j.account || typeof j.account.login !== "string" || j.account.login.toLowerCase() !== repo.split("/")[0].toLowerCase()) stop(`the installation on ${repo} is not on the account that owns it`);
  if (j.repository_selection !== "selected") stop(`the App is installed on ALL repositories of ${repo.split("/")[0]}: the customer picks 'Only select repositories'`, 1,
    `the customer: Settings > Applications (or the organization's Settings > GitHub Apps) > ${rec.slug} > Configure: Repository access 'Only select repositories', the app repos for this service only`);
  return j.id;
}
// tokenProblem: GitHub's answer to an access_tokens request is exactly what was asked (T2, T3)
export function tokenProblem(j, kind, repoId, repoName, now = Date.now()) {
  const want = TOKEN_KINDS[kind];
  if (typeof j.token !== "string" || !TOKEN_RE.test(j.token)) return `the token has an unexpected shape: ${tokenShape(j.token)}`;
  const exp = typeof j.expires_at === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$/.test(j.expires_at) ? Date.parse(j.expires_at) : NaN;
  if (!Number.isFinite(exp)) return "expires_at is missing or malformed";
  if (exp <= now || exp > now + 3660_000) return "expires_at is not within the next hour";
  const perms = j.permissions;
  if (!perms || typeof perms !== "object" || Array.isArray(perms)) return "permissions are missing";
  const keys = Object.keys(perms).filter((k) => !(k === "metadata" && perms[k] === "read" && !want.metadata));
  if (keys.length !== Object.keys(want).length || keys.some((k) => want[k] !== perms[k])) return "the permissions differ from the ones asked for";
  if (j.repository_selection !== "selected") return "the token is not limited to selected repositories";
  if (kind === "list" || kind === "scan") return "";
  if (!Array.isArray(j.repositories) || j.repositories.length !== 1) return "the token reaches more or fewer repos than the one asked for";
  const r = j.repositories[0];
  if (!r || r.id !== repoId || r.full_name !== repoName) return "the token's repo is not the one asked for";
  return "";
}
async function revoke(tok) {
  try { await api("DELETE", "/installation/token", { auth: `token ${tok}`, ok: [204] }); }
  catch (e) { say(`   note: a token could not be revoked (${e.message}); it expires within an hour`); }
}
// mint(jwt, installation id, kind, repo id, repo name): explicit repository_ids and permissions (T1), the answer
// checked and the token revoked on any mismatch (T2, T3).
async function mint(jwt, inst, kind, repoId, repoName) {
  const body = kind === "list" || kind === "scan" ? { permissions: TOKEN_KINDS[kind] } : { repository_ids: [repoId], permissions: TOKEN_KINDS[kind] };
  const { json: j } = await api("POST", `/app/installations/${inst}/access_tokens`, { auth: `Bearer ${jwt}`, body, ok: [201] });
  const bad = tokenProblem(j, kind, repoId, repoName);
  if (bad) {
    // only a token that fits in a header (printable, no space) is sent back; any other is named as not revoked
    const sendable = typeof j.token === "string" && /^[\x21-\x7e]{1,4096}$/.test(j.token);
    if (sendable) await revoke(j.token);
    else say("   note: a token could not be revoked (it has a space, newline or other character a header can't carry); it expires within an hour");
    stop(`the ${kind} token GitHub made is not what was asked (${bad}): ${sendable ? "revoked" : "thrown away"}, not used`);
  }
  return j.token;
}

// ---------------------------------------------------------------- create (AC1; K1-K4, M1-M6)
const PEM_RE = /^-----BEGIN (RSA )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END (RSA )?PRIVATE KEY-----\s*$/;
function ghLogin() {
  const { json } = gh("GET", "/user");
  if (!json || typeof json.login !== "string" || !LOGIN_RE.test(json.login)) stop("could not read your GitHub login through gh", 1, "run: gh auth login");
  return json;
}
function openBrowser(url, os) {
  say(`   Opening in your browser: ${url}`);
  say("   (if nothing opens, copy that address into your browser)");
  const [cmd, args] = os === "windows" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { const c = spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }); c.on("error", () => {}); c.unref(); } catch { /* the URL is printed */ }
}
// the local page: serves the manifest form once, then takes exactly one answer with the right state and a hex code
function browserStep(manifest, os) {
  const wait = secs("GATE_CREATE_WAIT", 900, 900);
  return new Promise((resolve, reject) => {
    const state = randomBytes(16).toString("hex");
    const srv = http.createServer();
    let done = false;
    const esch = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const page = (t) => `<!doctype html><meta charset="utf-8"><title>gate-app</title><body style="font:16px sans-serif;margin:3em">${t}</body>`;
    srv.on("request", (req, res) => {
      const port = srv.address().port;
      const no = () => { res.writeHead(400, { "content-type": "text/plain" }); res.end("refused\n"); };
      if (done || req.method !== "GET" || req.headers.host !== `127.0.0.1:${port}`) return no(); // DNS rebinding: Host must be exact
      const u = new URL(req.url, `http://127.0.0.1:${port}`);
      if (u.pathname === "/") {
        const m = JSON.stringify({ ...manifest, redirect_url: `http://127.0.0.1:${port}/done` });
        res.writeHead(200, { "content-type": "text/html" });
        return res.end(page(`<form id="f" method="post" action="https://github.com/settings/apps/new?state=${state}">
          <input type="hidden" name="manifest" value="${esch(m)}"><button>Continue to GitHub</button></form>
          <script>document.getElementById("f").submit()</script>`));
      }
      if (u.pathname === "/done") {
        const code = u.searchParams.get("code") || "";
        if (u.searchParams.get("state") !== state || !/^[0-9a-f]{20,}$/.test(code)) return no();
        done = true;
        res.writeHead(200, { "content-type": "text/html" });
        res.end(page("Done. Go back to Git Bash."), () => { srv.close(); srv.closeAllConnections(); });
        clearTimeout(timer);
        return resolve(code);
      }
      res.writeHead(404); res.end();
    });
    const timer = setTimeout(() => { done = true; srv.close(); srv.closeAllConnections(); reject(new Stop(`no answer from GitHub within ${wait} s (closed or timed out)`, 1, "run this again")); }, wait * 1000);
    srv.listen(0, "127.0.0.1", () => {
      say("   In the browser: check that the page says 'Create GitHub App for <your login>', then click 'Create GitHub App'.");
      openBrowser(`http://127.0.0.1:${srv.address().port}/`, os);
    });
  });
}
export function manifestFor(login, suffix) {
  const url = `https://github.com/${login}`;
  return {
    name: `merge-gate-${login.toLowerCase().slice(0, 18)}-${suffix}`.slice(0, 34),
    url, public: false,
    hook_attributes: { url, active: false },
    default_permissions: { contents: "write", pull_requests: "write", checks: "write", metadata: "read" },
    default_events: [],
    request_oauth_on_install: false,
    setup_on_update: false,
  };
}
async function create(o) {
  apiBase();
  const place = keyPlace(o.key, o.keySet, true);
  const recFile = path.join(place.dir, "app.json");
  let keySt = null;
  try { keySt = fs.lstatSync(place.key); } catch { /* none */ }
  const recThere = fs.existsSync(recFile) || (() => { try { fs.lstatSync(recFile); return true; } catch { return false; } })();
  // M6: a second run verifies and changes nothing; half a setup is never "make a new one"
  if (keySt && recThere) {
    if (keySt.isFile()) limitKey(place, o.os); // a rerun after a failed check (K3) tightens the key again, then checks
    keyFile(place, o.os);
    const rec = appRecord(place.dir, true);
    await checkApp(makeJwt(rec.id, place.key), rec);
    say(`gate-app: the App ${rec.slug} (id ${rec.id}) already exists and its key works; nothing changed`);
    return 0;
  }
  if (keySt && !keySt.isFile()) stop(`something that is not a key file is at ${place.key} (a symlink or folder)`, 1, "remove it, or set GATE_APP_KEY_FILE to another path");
  if (keySt) stop(`a key file exists at ${place.key} but no App record (app.json) next to it`, 1, "nothing was changed; put the matching app.json back, or move the key away if that App is gone");
  if (recThere) stop(`an App record (app.json) exists in ${place.dir} but no key file at ${place.key}`, 1, "nothing was changed; point GATE_APP_KEY_FILE at that App's key (or generate a new key on the App's settings page and save it there)");
  const me = ghLogin();
  const manifest = manifestFor(me.login, randomBytes(2).toString("hex"));
  const code = await browserStep(manifest, o.os);
  // M2: exchanged once; any error stops (the code is single-use)
  const halfMade = "delete the half-made App (github.com > Settings > Developer settings > GitHub Apps), then run this again";
  const { json: c } = await api("POST", `/app-manifests/${code}/conversions`, { ok: [201], codes: {} }).catch((e) => { throw new Stop(`GitHub didn't hand over the new App (${e.message})`, 1, halfMade); });
  // only these fields are taken (M5): client_secret and webhook_secret are never read
  const id = c.id, slug = c.slug, owner = c.owner, perms = c.permissions, events = c.events;
  let pem = c.pem;
  const drop = (msg) => { pem = ""; stop(msg, 1, halfMade); };
  if (!isId(id) || typeof slug !== "string" || !SLUG_RE.test(slug)) drop("GitHub's answer has no valid App id or slug");
  if (!owner || typeof owner.login !== "string" || owner.login !== me.login) drop(`the new App belongs to '${esc(owner && owner.login)}', not to you (${me.login}): the browser was signed in to another account`);
  if (owner.type !== "User") drop("the new App is owned by an organization, not by your user account");
  const pk = perms && typeof perms === "object" ? Object.keys(perms).sort() : [];
  if (pk.join(",") !== Object.keys(APP_PERMISSIONS).sort().join(",") || pk.some((k) => perms[k] !== APP_PERMISSIONS[k]))
    drop("the new App's permissions are not exactly contents/pull_requests/checks write and metadata read (was the form changed?)");
  if (!Array.isArray(events) || events.length !== 0) drop("the new App subscribes to webhook events; it must have none");
  if (typeof pem !== "string" || !PEM_RE.test(pem)) drop("GitHub's answer has no private key");
  try { createPrivateKey(pem); } catch { drop("GitHub's private key can't be read"); }
  // K2: written once, owner-only; the key goes from the answer straight into the file
  process.umask(0o077);
  try { writeFileOnce(place.key, pem); } catch (e) { drop(`could not write the key file (${esc(e.code)})`); }
  pem = "";
  // the record right after the key, before the access check: if the check fails, a rerun finds both and recovers (M6)
  writeFileOnce(recFile, `${JSON.stringify({ id, slug, owner: owner.login }, null, 2)}\n`);
  limitKey(place, o.os);
  keyFile(place, o.os);
  say(`gate-app: App ${slug} (id ${id}) made; its key is in ${place.key} (never printed)`);
  say(`   Next: install it on your customer app repos only: https://github.com/apps/${slug}/installations/new  ('Only select repositories')`);
  return 0;
}

// ---------------------------------------------------------------- token push (AC3; T1-T8, V1, V2)
async function tokenPush(o, repo, kind = "push") {
  apiBase();
  if (process.stdout.isTTY) stop("stdout is a terminal: capture the token (TOKEN=$(...)); it is never shown on screen", 2);
  if (!repoOk(repo) || !["push", "read"].includes(kind)) stop("usage: gate-app.sh token push|read <owner>/<repo>", 2);
  const place = keyPlace(o.key, o.keySet, false);
  keyFile(place, o.os);
  const rec = appRecord(place.dir, true);
  const repoId = onboarded(place.dir, repo);
  const jwt = makeJwt(rec.id, place.key);
  await checkApp(jwt, rec);
  const inst = await installationOf(jwt, rec, repo);
  const tok = await mint(jwt, inst, kind, repoId, repo);
  process.stdout.write(`${tok}\n`);
  say(`gate-app: ${kind} token for ${repo} (contents and pull requests ${kind === "push" ? "write" : "read"}, 1 hour) written to stdout`);
  return 0;
}

// ---------------------------------------------------------------- report (AC4; R1-R6, T5)
function frameworkClean() { // R6 (= 6a W2.6): HEAD is origin/main, nothing changed or untracked under scripts/
  const h = git(FW, ["rev-parse", "--verify", "-q", "HEAD^{commit}"]).stdout.trim();
  const m = git(FW, ["rev-parse", "--verify", "-q", "refs/remotes/origin/main^{commit}"]).stdout.trim();
  if (!h || h !== m) return "the framework checkout is not at origin/main";
  if (git(FW, ["diff", "--quiet", "HEAD", "--", "scripts/"]).status !== 0) return "the framework checkout has changes under scripts/";
  const u = git(FW, ["ls-files", "--others", "-z", "--", "scripts/"]).stdout.split("\0").filter((f) => f && f !== "scripts/template/checks.local.txt");
  if (u.length) return "the framework checkout has untracked files under scripts/";
  return "";
}
function workspaceLines(ws) { // the WORKSPACE file of the workspace's main, a regular file (as 6a ws_blob)
  const t = git(ws, ["ls-tree", "-z", "--full-tree", "refs/heads/main", "--", "WORKSPACE"]);
  const m = /^(100644|100755) blob ([0-9a-f]{40,64})\tWORKSPACE\0?$/.exec(t.status === 0 ? t.stdout : "");
  if (!m) stop("--workspace: no WORKSPACE file on its main", 2);
  const b = git(ws, ["cat-file", "blob", m[2]]);
  if (b.status !== 0) stop("--workspace: WORKSPACE can't be read", 2);
  let customer = "", app = "", n = 0;
  for (const l of b.stdout.split(/\r?\n/)) {
    if (l.startsWith("customer: ")) { customer = l.slice(10); n++; } else if (l.startsWith("app: ")) { app = l.slice(5); n++; } else if (l !== "") n += 9;
  }
  if (n !== 2 || !CUSTOMER_RE.test(customer) || !repoOk(app)) stop("--workspace: WORKSPACE must hold one 'customer:' and one 'app:' line", 2);
  return { customer, app };
}
// runGate: the 6a gate-check in workspace mode, as a child of this process, in time. PASS only when it exits 0, its
// last line is exactly "gate-check: PASS" and the head it read is <head>, all 40 characters (R1, R2, threat model 13).
// runGate: gate-check in workspace mode. It reads the customer's PR through the App (GH_TOKEN = a short-lived read
// token of this one repo, so a private customer repo works without the operator's own access to it), and learns the
// operator's login (GATE_OPERATOR) so an approval label by the operator never counts (task 6fix).
function runGate(o, ws, app, pr, head, readTok, operator) {
  const limit = secs("GATE_CHECK_TIMEOUT", 1800, 7200);
  const script = path.join(FW, "scripts", "gate-check.sh").split(path.sep).join("/");
  return new Promise((resolve) => {
    let out = "", timedOut = false;
    const env = { ...process.env, GH_TOKEN: readTok, GATE_OPERATOR: operator };
    delete env.GATE_APP_KEY_FILE;
    delete env.GITHUB_TOKEN; delete env.GH_ENTERPRISE_TOKEN; delete env.GITHUB_ENTERPRISE_TOKEN;
    const c = spawn(o.bash, [script, "--workspace", ws, "--app", app, "--pr", pr], { cwd: FW, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true });
    const add = (d) => { if (out.length < 1_000_000) out += d; };
    c.stdout.setEncoding("utf8").on("data", add);
    c.stderr.setEncoding("utf8").on("data", add);
    const t = setTimeout(() => {
      timedOut = true;
      // the whole tree: gate-check's own children (git, gh, leak-check) too
      if (process.platform === "win32") spawnSync(sys32("taskkill.exe"), ["/pid", String(c.pid), "/T", "/F"], { windowsHide: true });
      else { try { process.kill(-c.pid, "SIGKILL"); } catch { c.kill("SIGKILL"); } }
    }, limit * 1000);
    c.on("error", () => { clearTimeout(t); resolve({ pass: false, why: "gate-check could not run", out }); });
    c.on("close", (code) => {
      clearTimeout(t);
      const lines = out.split(/\r?\n/).filter((l) => l.trim() !== "");
      const last = lines[lines.length - 1] || "";
      const read = lines.map((l) => /^ {2}PASS {2}PR read from GitHub: .* head ([0-9a-f]{40})$/.exec(l)).filter(Boolean);
      let why = "";
      if (timedOut) why = `gate-check gave no result within ${limit} s`;
      else if (code !== 0) why = `gate-check exited ${code}`;
      else if (last !== "gate-check: PASS") why = "gate-check's last line is not 'gate-check: PASS'";
      else if (read.length !== 1 || read[0][1] !== head) why = "gate-check did not check this head";
      resolve({ pass: !why, why, out });
    });
  });
}
function protectionPins(prot, appId) { // the default branch requires merge-gate from this App only (P4)
  const rsc = prot && prot.required_status_checks;
  const checks = rsc && Array.isArray(rsc.checks) ? rsc.checks : null;
  if (!checks) return false;
  const mg = checks.filter((c) => c && c.context === "merge-gate");
  return mg.length === 1 && mg[0].app_id === appId;
}
// rulesPin (task 6fix): the same pin set by a ruleset instead (GET repos/<r>/rules/branches/<b>, readable with the
// App's read token; companies often use rulesets): an active required_status_checks rule naming merge-gate from this
// App only, and no rule naming merge-gate from anyone else
export function rulesPin(rules, appId) {
  if (!Array.isArray(rules)) return false;
  const mg = [];
  for (const r of rules) {
    const list = r && r.type === "required_status_checks" && r.parameters && Array.isArray(r.parameters.required_status_checks) ? r.parameters.required_status_checks : [];
    for (const c of list) if (c && c.context === "merge-gate") mg.push(c);
  }
  return mg.length > 0 && mg.every((c) => c.integration_id === appId);
}
// pinProblem: "" when the default branch requires merge-gate from this App (branch protection or a ruleset)
async function pinProblem(auth, repo, branch, appId) {
  const { json: b } = await api("GET", `/repos/${repo}/branches/${encodeURIComponent(branch)}`, { auth });
  if (b && b.protected === true && protectionPins(b.protection, appId)) return "";
  const r = await api("GET", `/repos/${repo}/rules/branches/${encodeURIComponent(branch)}`, { auth, allow404: true });
  if (r.status !== 404 && rulesPin(r.json, appId)) return "";
  return `the default branch '${branch}' doesn't require the merge-gate check from this App (branch protection or a ruleset)`;
}
// rulesetDetails: every ruleset that applies to the repo (its own and the organization's), each read in full
async function rulesetDetails(auth, repo) {
  const sets = await allPages((q) => api("GET", q, { auth }), `/repos/${repo}/rulesets?includes_parents=true`, (j) => j);
  const out = [];
  for (const s of sets) {
    if (!s || !isId(s.id)) stop("a ruleset entry is malformed");
    const { json: d } = await api("GET", `/repos/${repo}/rulesets/${s.id}`, { auth });
    if (!d || typeof d !== "object" || Array.isArray(d)) stop("a ruleset can't be read");
    out.push(d);
  }
  return out;
}
// bypassProblems (task 6fix): an active branch ruleset that THIS App may bypass would let the agents' push token, or
// an automatic merge, skip merge-gate and the customer's other rules. GitHub tells any reader whether the caller (here
// the App's token) can bypass a ruleset (current_user_can_bypass); anything but "never", a missing answer included, is
// a problem (fail closed). Every active branch ruleset counts, whatever its include and exclude lists say: a pattern
// such as refs/heads/* can cover the default branch (gate round 2, M2), so the lists are not read at all.
async function bypassProblems(auth, repo, branch, details) {
  const out = [];
  for (const d of details || await rulesetDetails(auth, repo)) {
    if (d.target !== "branch" || d.enforcement !== "active") continue;
    const can = d.current_user_can_bypass;
    if (can !== "never") out.push(`Take this App off the bypass list of the branch ruleset '${esc(d.name)}' (GitHub says the App ${typeof can === "string" ? `can bypass it: ${esc(can)}` : "may bypass it: the answer can't be read"}), so nothing skips merge-gate on '${branch}' (Settings > Rules > Rulesets)`);
  }
  return out;
}
async function report(o, a) {
  apiBase();
  // arguments: <owner>/<repo> <head-sha> pass|fail <summary-file> --workspace <dir> --app <dir> --pr <n>
  const usage = "usage: gate-app.sh report <owner>/<repo> <head-sha> pass|fail <summary-file> --workspace <dir> --app <dir> --pr <number>";
  if (a.length !== 10) stop(usage, 2);
  const [repo, head, verdict, summaryFile] = a;
  const fl = {};
  for (let i = 4; i < 10; i += 2) {
    if (!["--workspace", "--app", "--pr"].includes(a[i]) || fl[a[i]] !== undefined || !a[i + 1] || a[i + 1].startsWith("-")) stop(usage, 2);
    fl[a[i]] = a[i + 1];
  }
  if (!repoOk(repo)) stop("report: <owner>/<repo> is malformed", 2);
  if (!SHA_RE.test(head)) stop("report: <head-sha> must be the full 40-character lowercase commit id", 2);
  if (verdict !== "pass" && verdict !== "fail") stop("report: the verdict must be pass or fail", 2);
  if (!PR_RE.test(fl["--pr"])) stop("report: --pr must be a PR number", 2);
  // R5: the summary is a regular file of at most 60 000 bytes, sent as JSON data
  let st;
  try { st = fs.lstatSync(summaryFile); } catch { stop("report: the summary file doesn't exist", 2); }
  if (!st.isFile()) stop("report: the summary file is not a regular file (a symlink, FIFO or device is refused)", 2);
  if (st.size > 60000) stop("report: the summary file is larger than 60000 bytes", 2);
  if (st.size === 0) stop("report: the summary file is empty", 2);
  const summary = fs.readFileSync(summaryFile, "utf8");
  for (const d of [fl["--workspace"], fl["--app"]]) if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) stop("report: --workspace and --app must be folders", 2);
  const wsInfo = workspaceLines(fl["--workspace"]);
  if (wsInfo.app.toLowerCase() !== repo.toLowerCase()) stop("report: the workspace names another app repo", 2);
  const place = keyPlace(o.key, o.keySet, false);
  keyFile(place, o.os);
  const rec = appRecord(place.dir, true);
  const repoId = onboarded(place.dir, repo);
  const fwBad = frameworkClean();
  // R4: one report at a time per repo and PR
  const locks = path.join(place.dir, "locks");
  fs.mkdirSync(locks, { recursive: true, mode: 0o700 });
  const lock = path.join(locks, `${repo.replace("/", "__")}__${fl["--pr"]}.lock`);
  try { writeFileOnce(lock, `${process.pid}\n`); } catch {
    stop(`another report is running for ${repo} PR ${fl["--pr"]}`, 1, `wait for it; if none is running, remove ${lock}`);
  }
  const tokens = [];
  try {
    const jwt = makeJwt(rec.id, place.key);
    await checkApp(jwt, rec);
    const inst = await installationOf(jwt, rec, repo);
    const readTok = await mint(jwt, inst, "read", repoId, repo);
    tokens.push(readTok);
    say(`gate-app: running gate-check for ${repo} PR ${fl["--pr"]} (head ${head.slice(0, 12)})`);
    const g = await runGate(o, fl["--workspace"], fl["--app"], fl["--pr"], head, readTok, rec.owner);
    process.stderr.write(g.out.split(/\r?\n/).map((l) => `   | ${esc(l)}`).join("\n") + "\n");
    // gate-check may run longer than a token lives (GATE_CHECK_TIMEOUT up to 2 hours): a fresh read token for the rest
    await revoke(tokens.pop());
    const readTok2 = await mint(jwt, inst, "read", repoId, repo);
    tokens.push(readTok2);
    const auth = `token ${readTok2}`;
    // R2, R3: right before posting, the PR still has this head, is open, not from a fork, aimed at the default branch
    const { json: r } = await api("GET", `/repos/${repo}`, { auth });
    if (r.id !== repoId || r.full_name !== repo) stop(`${repo} is not the repo that was onboarded (its id or name changed): not reported`);
    if (!isRef(r.default_branch)) stop("the repo's default branch can't be read");
    const { json: p } = await api("GET", `/repos/${repo}/pulls/${fl["--pr"]}`, { auth });
    const pHead = p.head && p.head.sha, pBase = p.base && p.base.repo && p.base.repo.full_name, pFrom = p.head && p.head.repo && p.head.repo.full_name;
    if (p.number !== Number(fl["--pr"]) || p.state !== "open" || pHead !== head || pBase !== repo || pFrom !== repo)
      stop("the PR is not open with this head in this repo any more (a new push, closed, or from a fork): nothing posted; run the gate again");
    let r3 = "";
    if (!p.base || p.base.ref !== r.default_branch) r3 = `the PR is aimed at '${esc(p.base && p.base.ref)}', not the default branch`;
    else r3 = await pinProblem(auth, repo, r.default_branch, rec.id);
    await revoke(tokens.pop());
    const why = verdict !== "pass" ? "the caller reported fail" : (g.why || fwBad || r3);
    const conclusion = why ? "failure" : "success";
    const gateTok = await mint(jwt, inst, "gate", repoId, repo);
    tokens.push(gateTok);
    const { json: posted } = await api("POST", `/repos/${repo}/check-runs`, {
      auth: `token ${gateTok}`, ok: [201],
      body: {
        name: "merge-gate", head_sha: head, status: "completed", conclusion, completed_at: new Date().toISOString(),
        external_id: `${wsInfo.customer}/${fl["--pr"]}/${head}`,
        output: { title: why ? `merge-gate: failure (${why})`.slice(0, 250) : "merge-gate: gate-check PASS", summary, text: g.out.slice(-60000) },
      },
    });
    if (!isId(posted.id)) stop("GitHub's answer to the check run has no id");
    // R4: the newest merge-gate check run of this App on the head is the one just posted. GitHub's list can lag a
    // just-posted run by a few seconds (seen live: an empty list), so a list without it is asked again; only a
    // newer run, or one still missing after the waits, stops the report.
    let newest = 0;
    for (const wait of [0, 0.5, 1, 2, 3]) {
      if (wait) await new Promise((res) => setTimeout(res, wait * 1000));
      const runs = await allPages((q) => api("GET", q, { auth: `token ${gateTok}` }), `/repos/${repo}/commits/${head}/check-runs?check_name=merge-gate&app_id=${rec.id}&filter=all`, (j) => j.check_runs);
      newest = runs.filter((x) => x && isId(x.id) && x.name === "merge-gate" && (!x.app || x.app.id === rec.id)).reduce((m, x) => (x.id > m ? x.id : m), 0);
      if (newest >= posted.id) break;
    }
    if (newest > posted.id) stop(`a newer merge-gate check run (id ${newest}) is on this head: run the gate again`);
    if (newest !== posted.id) stop(`GitHub doesn't list the merge-gate check run it accepted (id ${posted.id}) after 6.5 s: look at the PR's checks, and run the gate again if it isn't there`);
    say(`gate-app: merge-gate ${conclusion} posted on ${head.slice(0, 12)}${why ? ` (${why})` : ""}`);
    if (conclusion !== "success") return 1;
    // task 6fix: the customer chose automatic merging for this repo. GitHub still enforces the customer's own rules
    // (their required checks and reviews); a refusal leaves the PR open for the customer, it is not a failure.
    if (mergeMode(place.dir, repo) === "auto") {
      await revoke(tokens.pop());
      // the App merges only where no ruleset lets it skip the customer's rules (read again now, not at onboarding)
      const rt = await mint(jwt, inst, "read", repoId, repo);
      tokens.push(rt);
      const bp = await bypassProblems(`token ${rt}`, repo, r.default_branch);
      await revoke(tokens.pop());
      if (bp.length) { say(`gate-app: automatic merge not done (${bp[0]}); the PR stays open for the customer`); return 0; }
      const mergeTok = await mint(jwt, inst, "merge", repoId, repo);
      tokens.push(mergeTok);
      let merged = "";
      for (const method of ["merge", "squash", "rebase"]) {
        const m = await api("PUT", `/repos/${repo}/pulls/${fl["--pr"]}/merge`, { auth: `token ${mergeTok}`, body: { sha: head, merge_method: method }, ok: [200], codes: {}, allow404: true, soft: true });
        if (m.status === 200 && m.json && m.json.merged === true) { merged = method; break; }
        if (m.status !== 405 || !/merge method|not allowed/i.test(String(m.json && m.json.message))) { say(`gate-app: automatic merge not done (GitHub answered HTTP ${m.status}); the PR stays open for the customer`); break; }
      }
      if (merged) say(`gate-app: PR ${fl["--pr"]} merged automatically (${merged}), as the customer chose for ${repo}`);
    }
    return 0;
  } finally {
    for (const t of tokens) await revoke(t); // T5: the gate token never outlives report
    try { fs.unlinkSync(lock); } catch { /* gone */ }
  }
}

// ---------------------------------------------------------------- onboard (AC2; P1-P7, T7, U2)
function frameworkRepo() {
  const r = git(FW, ["config", "--get", "remote.origin.url"]);
  const m = /github\.com[:/]([^/]+\/[^/]+?)(\.git)?\/?$/.exec(r.status === 0 ? r.stdout.trim() : "");
  return m ? m[1].toLowerCase() : "";
}
// rootProblem: a workspace or the framework, judged from the default branch's root listing (P1), read with an App
// token that can read the repo's contents
async function rootProblem(auth, name, fwName) {
  if (name.toLowerCase() === fwName) return `${name} is the framework repo`;
  const r = await api("GET", `/repos/${name}/contents/`, { auth, allow404: true });
  if (r.status === 404) return "";
  if (!Array.isArray(r.json)) return `${name}: the contents answer can't be read`;
  const has = (n, t) => r.json.some((e) => e && e.name === n && e.type === t);
  if (has("WORKSPACE", "file")) return `${name} is a workspace repo (WORKSPACE at its root)`;
  if (has("ORCHESTRATOR.md", "file") && has("roles", "dir")) return `${name} looks like the framework (ORCHESTRATOR.md and roles/)`;
  return "";
}
// the two approval labels the CUSTOMER adds on their own PRs (scripts/lib/approval.mjs); never added by the operator
const LABELS = ["destructive-approved", "risky-approved"];
// rulesOn: the active rule types GitHub applies to the branch (rulesets; classic protection is not in this list)
function rulesOn(rules) {
  return new Set((Array.isArray(rules) ? rules : []).filter((x) => x && typeof x.type === "string").map((x) => x.type));
}
const TRIGGER_RE = /(^|[\s[{,'"-])(repository_dispatch|release|create)(?=$|[\s\]},:'"])|^\s*tags(-ignore)?\s*:/m;
// onboard (task 6fix): checks a CUSTOMER's app repo and records it. The customer owns the repo (their own account or
// their organization), installed the App on it and set up its safety rules themselves; this only READS, through
// short-lived App tokens (no operator login, no admin rights, no change to the customer's repo). What is missing is
// printed as the customer's checklist, and the repo is not recorded until every required item is there.
async function onboard(o, a) {
  PREFIX = "onboard-customer";
  apiBase();
  const usage = "usage: onboard-customer.sh <owner>/<repo> [--merge manual|auto] [--dry-run]";
  const repo = a[0];
  let merge = "", dry = false;
  for (let i = 1; i < a.length; i++) {
    if (a[i] === "--dry-run" && !dry) dry = true;
    else if (a[i] === "--merge" && !merge && MERGE_MODES.includes(a[i + 1])) merge = a[++i];
    else stop(usage, 2);
  }
  if (!repoOk(repo)) stop(usage, 2);
  // onboarding never writes to GitHub: --dry-run only leaves repos.json alone (the read tokens are still minted and
  // revoked)
  const place = keyPlace(o.key, o.keySet, false);
  keyFile(place, o.os);
  const rec = appRecord(place.dir, true);
  const jwt = makeJwt(rec.id, place.key);
  await checkApp(jwt, rec);
  say(`== ${dry ? "Checking (dry run, nothing recorded)" : "Onboarding"} ${repo} (read only: nothing in the customer's repo changes)`);
  const fwName = frameworkRepo();
  if (repo.toLowerCase() === fwName) stop(`${repo} is the framework repo: never onboarded (the App must never reach it)`);
  // P2: this App, on the account that owns the repo (the customer's user or organization), selected repos only
  const inst = await installationOf(jwt, rec, repo);
  const tokens = [];
  try {
    const listTok = await mint(jwt, inst, "list", 0, "");
    tokens.push(listTok);
    const list = await allPages((q) => api("GET", q, { auth: `token ${listTok}` }), "/installation/repositories", (j) => j.repositories);
    let mine = null;
    for (const x of list) {
      if (!x || !isId(x.id) || !repoOk(x.full_name)) stop("the installation's repo list holds a malformed entry");
      if (x.full_name === repo) mine = x;
    }
    if (!mine) {
      const near = list.find((x) => x.full_name.toLowerCase() === repo.toLowerCase());
      if (near) stop(`GitHub names this repo '${esc(near.full_name)}': use its exact current name`, 1, "use the repo's current name");
      stop(`the App's installation doesn't include ${repo}`, 1, `the customer adds it: the account's Settings > Applications (or the organization's Settings > GitHub Apps) > ${rec.slug} > Configure > Only select repositories`);
    }
    // P1: the right repo, read through a token for this one repo
    const readTok = await mint(jwt, inst, "read", mine.id, repo);
    tokens.push(readTok);
    const auth = `token ${readTok}`;
    const got = await api("GET", `/repos/${repo}`, { auth, soft: true });
    if (got.status === 301 || got.status === 302 || got.status === 307) stop(`${repo} was renamed or moved (GitHub answers with a redirect)`, 1, "use the repo's current name");
    if (got.status !== 200 || !got.json) stop(`GET /repos/${repo}: GitHub answered HTTP ${got.status}`);
    const r = got.json;
    if (typeof r.full_name !== "string" || r.full_name !== repo) stop(`GitHub answers for ${repo} with another name ('${esc(r.full_name)}'): renamed or moved`, 1, "use the repo's current name");
    if (!isId(r.id) || r.id !== mine.id) stop("the repo answer has no valid id, or not the one the installation lists");
    if (!r.owner || !["User", "Organization"].includes(r.owner.type) || typeof r.owner.login !== "string" || r.owner.login.toLowerCase() !== repo.split("/")[0].toLowerCase())
      stop(`${repo}: its owner can't be read as the customer's own account or organization`);
    if (r.fork !== false) stop(`${repo} is a fork`);
    if (r.archived !== false) stop(`${repo} is archived`);
    if (!isRef(r.default_branch)) stop("the repo's default branch can't be read");
    const rp = await rootProblem(auth, repo, fwName);
    if (rp) stop(`${rp}: never onboarded (the App must never reach it)`);
    const recorded = reposRecord(place.dir)[repo];
    if (recorded && recorded.id !== r.id) stop(`${repo} has id ${r.id} now, but id ${recorded.id} was recorded when it was onboarded: renamed or re-created`, 1, "check the repo; if it is right, remove its line from repos.json and run this again");
    ok(`${repo}: owned by the customer's ${r.owner.type === "User" ? "own account" : "organization"} ${r.owner.login}, not a fork or archived, not a workspace or the framework (default branch ${r.default_branch})`);
    // P2: no workspace or the framework among the other repos the installation reaches (one read-only token for them)
    const others = list.filter((x) => x.id !== r.id);
    if (others.some((x) => x.full_name.toLowerCase() === fwName)) stop("the App's installation also reaches the framework repo", 1, `the customer removes it: Configure > Only select repositories`);
    if (others.length) {
      const scanTok = await mint(jwt, inst, "scan", 0, "");
      tokens.push(scanTok);
      for (const x of others) {
        const bad = await rootProblem(`token ${scanTok}`, x.full_name, fwName);
        if (bad) stop(`the App's installation also reaches ${bad}`, 1, `the customer removes it: Configure > Only select repositories`);
      }
      await revoke(tokens.pop());
    }
    ok(`the App (id ${rec.id}) is installed on selected repos only, ${repo} among them, no workspace or framework`);
    // the customer's safety rules (P4-P6, T7): each one read where the App can read it; what is missing becomes the
    // customer's checklist. "need" items stop the onboarding, "advice" items are printed and don't.
    const need = [], advice = [];
    const branch = r.default_branch;
    const pin = await pinProblem(auth, repo, branch, rec.id);
    if (pin) need.push(`Require the status check 'merge-gate' from the App ${rec.slug} on '${branch}' (Settings > Rules > Rulesets > New branch ruleset, or Settings > Branches > Add rule): ${pin}`);
    else ok(`${branch}: merge-gate required from App ${rec.id} only`);
    const rr = await api("GET", `/repos/${repo}/rules/branches/${encodeURIComponent(branch)}`, { auth, allow404: true });
    const on = rulesOn(rr.status === 404 ? [] : rr.json);
    const { json: bj } = await api("GET", `/repos/${repo}/branches/${encodeURIComponent(branch)}`, { auth });
    const classic = !!(bj && bj.protected === true);
    if (on.has("pull_request")) ok(`${branch}: changes only through a pull request (ruleset)`);
    else advice.push(`Require a pull request before merging into '${branch}' (in the same ruleset or branch rule)${classic ? "; if your branch protection rule already does, ignore this" : ""}`);
    // a force push could put back an older commit that already had merge-gate success: required where no branch
    // protection rule is there (a classic rule blocks it unless the customer allowed it, which the App can't read)
    if (on.has("non_fast_forward")) ok(`${branch}: no force push (ruleset)`);
    else if (classic) advice.push(`Block force pushes to '${branch}' (a branch protection rule blocks them unless you allowed them; check it)`);
    else need.push(`Block force pushes to '${branch}' (in the ruleset: 'Block force pushes')`);
    if (on.has("deletion")) ok(`${branch}: no deletion (ruleset)`);
    else advice.push(`Restrict deletion of '${branch}'${classic ? " (a branch protection rule blocks it unless you allowed it)" : ""}`);
    advice.push(`Require branches to be up to date before merging into '${branch}' (most important with automatic merging)`);
    // a ruleset whose bypass list lets an app or a role skip the pull request rule on the default branch
    const details = await rulesetDetails(auth, repo);
    for (const b of await bypassProblems(auth, repo, branch, details)) need.push(b);
    let tagRule = false;
    for (const d of details) {
      // bypass_actors is shown only to a caller who may edit the ruleset (never this App): a list read here is a
      // bonus check; current_user_can_bypass (bypassProblems) is the one that always applies
      const by = (Array.isArray(d.bypass_actors) ? d.bypass_actors : []).filter((b) => b && (b.actor_type === "Integration" || b.actor_type === "RepositoryRole"));
      const inc = (d.conditions && d.conditions.ref_name && Array.isArray(d.conditions.ref_name.include)) ? d.conditions.ref_name.include : [];
      const onDefault = d.target === "branch" && inc.some((x) => x === "~DEFAULT_BRANCH" || x === "~ALL" || x === `refs/heads/${branch}`);
      const prRule = Array.isArray(d.rules) && d.rules.some((x) => x && x.type === "pull_request");
      if (by.length && onDefault && prRule && d.enforcement === "active") need.push(`Remove the bypass list of the ruleset '${esc(d.name)}': it lets an app or a role skip the pull request rule on '${branch}' (Settings > Rules > Rulesets)`);
      else if (by.length) warn(`ruleset '${d.name}' has an app or role in its bypass list`);
      if (d.target === "tag" && d.enforcement === "active") tagRule = true;
    }
    if (tagRule) ok("a tag ruleset is active");
    else advice.push("Protect tags with a tag ruleset (no one creates, moves or deletes tags; edit it when you release): without one, the agents' push token could create tags");
    // P6: the approval labels exist, so the customer can add them on a PR
    for (const l of LABELS) {
      const g = await api("GET", `/repos/${repo}/labels/${encodeURIComponent(l)}`, { auth, allow404: true });
      if (g.status === 200) ok(`label ${l} exists`);
      else need.push(`Create the label '${l}' (Issues > Labels > New label). You add it on a PR to approve ${l === "risky-approved" ? "a risky change such as a new package" : "a change that deletes or rewrites data"}; it counts only from you, never from the operator or a bot`);
    }
    // T7: default-branch workflows a push token could start
    const wf = await api("GET", `/repos/${repo}/contents/.github/workflows?ref=${encodeURIComponent(branch)}`, { auth, allow404: true });
    if (wf.status !== 404) {
      if (!Array.isArray(wf.json)) stop("the workflows folder answer can't be read");
      for (const f of wf.json) {
        if (!f || f.type !== "file" || typeof f.name !== "string" || !/\.ya?ml$/i.test(f.name) || !/^[A-Za-z0-9._-]{1,100}$/.test(f.name)) continue;
        const { json: c } = await api("GET", `/repos/${repo}/contents/.github/workflows/${f.name}?ref=${encodeURIComponent(branch)}`, { auth });
        const text = c && c.encoding === "base64" && typeof c.content === "string" ? Buffer.from(c.content, "base64").toString("utf8") : null;
        if (text === null) warn(`.github/workflows/${f.name}: can't be read; check its triggers by hand`);
        else if (TRIGGER_RE.test(text)) warn(`.github/workflows/${f.name} runs on a tag, release, create or repository_dispatch: a push token can start it (it runs with this repo's secrets)`);
      }
    }
    // P3: not readable by the App (it needs administration rights the App never asks for): always on the checklist
    advice.push("Settings > Actions > General > Workflow permissions: 'Read repository contents and packages permissions', and untick 'Allow GitHub Actions to create and approve pull requests' (the App can't read this setting, so it isn't checked)");
    const mode = merge || (recorded && recorded.merge) || "manual";
    say(`   merging: ${mode === "auto" ? "automatic (the App merges a PR once merge-gate passes and your own rules allow it)" : "by the customer (you merge each PR yourself)"}`);
    if (need.length || advice.length) {
      say("");
      say(`== The customer's checklist for ${repo}${need.length ? " (the ones marked REQUIRED must be done before any work starts)" : ""}`);
      for (const n of need) say(`   [REQUIRED] ${n}`);
      for (const n of advice) say(`   [ ] ${n}`);
      say("   Then run this again; it only reads.");
    }
    if (need.length) stop(`${need.length} required item${need.length === 1 ? "" : "s"} of the customer's checklist ${need.length === 1 ? "is" : "are"} missing: ${repo} is not recorded`, 1, "the customer sets them up in their repo's settings (the list above), then run this again");
    // U2: the repo's id and the customer's merge choice, recorded for token and report
    if (!recorded || (recorded.merge || "manual") !== mode) {
      if (dry) say(`   would: record ${repo} (id ${r.id}, merge ${mode}) in repos.json`);
      else {
        const all = reposRecord(place.dir);
        all[repo] = { id: r.id, merge: mode };
        replaceFile(path.join(place.dir, "repos.json"), `${JSON.stringify({ repos: all }, null, 2)}\n`);
        say(`   done: recorded ${repo} (id ${r.id}, merge ${mode}) in repos.json`);
      }
    }
    say(`onboard-customer: ${dry ? "DRY RUN done, nothing recorded" : "DONE"} (${repo})`);
    return 0;
  } finally {
    for (const t of tokens) await revoke(t);
  }
}

// ---------------------------------------------------------------- main
async function main(argv) {
  const cmd = argv[0];
  const o = {};
  let i = 1;
  for (; i < argv.length && argv[i] !== "--"; i += 2) o[argv[i].replace(/^--/, "").replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[i + 1];
  const rest = argv.slice(i + 1);
  if (!["windows", "posix"].includes(o.os) || !["0", "1"].includes(o.keySet) || typeof o.key !== "string" || !o.bash) stop("run this through scripts/gate-app.sh or scripts/onboard-customer.sh", 2);
  if (cmd === "create" && rest.length === 0) return create(o);
  if (cmd === "token" && rest.length === 2 && (rest[0] === "push" || rest[0] === "read")) return tokenPush(o, rest[1], rest[0]);
  if (cmd === "report") return report(o, rest);
  if (cmd === "onboard") return onboard(o, rest);
  stop("unknown command", 2);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    if (e instanceof Stop) {
      say(`${PREFIX}: STOPPED: ${e.message}`);
      if (e.hint) say(`  what to do: ${e.hint}`);
      process.exit(e.code);
    }
    say(`${PREFIX}: STOPPED: unexpected error (${e && e.name})`);
    process.exit(1);
  });
}
