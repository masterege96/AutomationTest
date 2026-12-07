#!/usr/bin/env node
// leak-check.mjs: refuses anything of the person's side in an app repo branch (task 6a, AC5; threat model W1, W3, W5).
//   node scripts/leak-check.mjs <app-dir> <base>..<head> [--pr-text <file>] [--workspace-deny <file>]
//                               [--branch <name>] [--pre-push <file>]
// FAILs on, in every commit of <base>..<head> (merges included, every added or changed blob, so a file added then
// deleted still counts):
//   - a framework path by name: roles/, rules/, .claude-plugin/, ORCHESTRATOR.md at the app's root;
//   - a framework file's content anywhere, whatever its name or mode: the exact bytes or a normalized form (CRLF,
//     trailing blanks) of any file of ours (roles, rules, .claude*, scripts/, templates/, ORCHESTRATOR.md, AGENTS.md,
//     CLAUDE.md), and the framework-only phrases (scan.mjs MARKERS plus our roles' `# Role: <name>` header). So a
//     customer's own CLAUDE.md, .claude/settings.json or scripts/verify.sh passes, and a copy of ours FAILs;
//   - an edited copy at our own path (scripts/, templates/, .claude/, AGENTS.md, CLAUDE.md): half or more of our
//     file's non-trivial lines (trimmed, 8+ characters, not only braces), and at least 3, are in the app's file;
//   - a workspace path: our note names under tasks/ or specs/ at the root (TASK_BRIEF.md, lessons.md, PLAN.md, the
//     gate files, threat-model.md, schema.md, test-plan.md, live-checks.md, decisions.md, decisions/*.md, incidents/*.md), and any .md
//     file in a task folder tasks/<id>/ or specs/<id>/ (<id> like 6a or 42); an app's own tasks/queue.py,
//     specs/2fa/login.spec.ts or tasks/2024/cleanup.ts passes (task 6a-2: the task-folder rule is .md only);
//   - a deny or hash value (scripts/template/checks.txt from this checkout's HEAD, the git-ignored checks.local.txt,
//     the workspace's own list from --workspace-deny), in blobs, paths, raw commit objects (message, author,
//     committer, every header), the branch name and the PR title and body (--pr-text);
//   - a submodule, a Git LFS pointer or lfs filter, a symlink leaving the tree, an unsafe or non-UTF-8 path, a commit
//     encoding that isn't ASCII-compatible.
// Path rules are compared on a folded path (case, Unicode forms, trailing dots and spaces). Metadata gets the value
// and phrase checks only (the word "specs" in a message is not a leak).
// --branch defaults to the app's checked-out branch (a detached HEAD needs --branch). --pre-push takes the lines git
// gives a pre-push hook (saved to a file); anything but the one branch at the scanned head FAILs (W3.11).
// Reads git objects only (rev-list, diff-tree, cat-file): never the app's working tree, index, attributes, filters,
// hooks or fsmonitor; repo-derived text is never run. Framework files come from this checkout's HEAD tree.
// Messages name a commit, an escaped path or field, and a kind, never a value. Known limit: a content hash catches
// exact (or whitespace-normalized) copies only; paraphrase, base64 and archives are not caught.
// Exit: 0 PASS, 1 leak, 2 usage, 3 can't scan (a limit, a git error, a missing or broken checks list).
import { execFileSync } from "node:child_process";
import { isUtf8 } from "node:buffer";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BLOB = 50 << 20, MAX_TOTAL = 1 << 30, MAX_COMMITS = 10_000, MAX_TEXT = 1 << 20, MIN_HASHED = 32;
const CHECKS = "scripts/template/checks.txt", CHECKS_LOCAL = "scripts/template/checks.local.txt";
// Framework files, by name: only names no customer app would use for its own files. Generic names (AGENTS.md,
// CLAUDE.md, .claude/, scripts/, templates/) are framework files by content only: hash or marker (task 6a, round 2).
const FW_DIRS = new Set(["roles", "rules", ".claude-plugin"]);
const FW_ROOT_FILES = new Set(["orchestrator.md"]);
// Where the framework's own files live in its tree: their contents are hashed.
const FW_SOURCES = (p) => /^(roles|rules|\.claude-plugin|\.claude|scripts|templates)\//.test(p) || ["ORCHESTRATOR.md", "AGENTS.md", "CLAUDE.md"].includes(p);
// Workspace paths: our note names under tasks/ or specs/ at the root (an app's own tasks/ folder is fine).
const WS_DIRS = new Set(["tasks", "specs"]);
const WS_NAMES = new Set(["task_brief.md", "lessons.md", "security-gate.md", "review.md", "post-deploy.md", "threat-model.md", "plan.md",
  "schema.md", "test-plan.md", "live-checks.md", "decisions.md"]);
const WS_NOTE_DIRS = new Set(["decisions", "incidents"]); // tasks/decisions/*.md, tasks/incidents/*.md
const TASK_ID = /^[0-9]+[a-z0-9]*$/; // tasks/<id>/ and specs/<id>/ are task folders: any .md file in them FAILs
// An edited copy at our own path (scripts/, templates/, AGENTS.md, CLAUDE.md, .claude/): FAILs when at least half of
// the framework file's non-trivial lines (trimmed, 8+ characters, not just braces) are in it, and at least MIN_SHARED.
const SAME_PATH = (p) => /^(scripts|templates|\.claude)\//.test(p) || ["AGENTS.md", "CLAUDE.md"].includes(p);
const SHARED_RATIO = 0.5, MIN_SHARED = 3;
const lineSet = (buf) => new Set(buf.toString("latin1").split("\n").map((l) => l.trim())
  .filter((l) => l.length >= 8 && !/^[\s{}()[\];,]*$/.test(l)));
// Commit encodings whose bytes keep ASCII letters as ASCII (so the latin1 and UTF-8 views see every value).
const ENCODINGS = /^(utf-?8|us-?ascii|ascii|iso[-_]?8859-\d{1,2}|latin-?[1-9]|(windows|cp)-?125\d)$/i;
const LFS_PREFIXES = ["version https://git-lfs.github.com/spec/", "version https://hawser.github.com/spec/"];
const HEADERS = new Set(["author", "committer", "encoding", "gpgsig", "gpgsig-sha256", "mergetag"]);
// Generic project files never count as framework content, whatever folder of ours holds a copy (W3.13); nor does a
// file that is only the block `next dev` writes into AGENTS.md (every Next.js app has the same one).
const GENERIC = new Set([".nvmrc", ".node-version", "package.json", "package-lock.json", "tsconfig.json", ".gitignore",
  ".gitkeep", ".gitattributes", ".editorconfig", ".npmrc", ".prettierrc", "license"]);
const GENERIC_TEXT = /^<!-- BEGIN:nextjs-agent-rules -->[\s\S]*<!-- END:nextjs-agent-rules -->$/;

const esc0 = (s) => String(s).replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
  (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`); // as scan.mjs esc(), usable before it loads
const say = (s) => console.log(`leak-check: ${esc0(s)}`);
const USAGE = "usage: node scripts/leak-check.mjs <app-dir> <base>..<head> [--pr-text <file>] [--workspace-deny <file>] [--branch <name>] [--pre-push <file>]";
const usage = (why) => { console.error(`leak-check: ${esc0(why)}\n${USAGE}`); process.exit(2); };
class CantScan extends Error {}
const cant = (why) => { throw new CantScan(why); };

// --- arguments ---
const OPTS = new Set(["--pr-text", "--workspace-deny", "--branch", "--pre-push"]);
const opt = {}, pos = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (OPTS.has(a)) {
    if (a in opt) usage(`${a} given twice`);
    const v = argv[++i];
    if (v === undefined || v === "") usage(`${a} needs a value`);
    if (v.startsWith("-")) usage(`${a}: a value can't start with '-'`);
    opt[a] = v;
  } else if (a.startsWith("-")) usage(`unknown option, or an argument starting with '-': ${a}`);
  else pos.push(a);
}
if (pos.length !== 2) usage("two arguments needed");
const [appArg, rangeArg] = pos;
const ends = rangeArg.split("..");
if (ends.length !== 2 || !ends[0] || !ends[1] || ends.some((e) => e.startsWith("-") || e.startsWith(".")))
  usage("range must be <base>..<head>");

// --- git: plumbing only, the repo's own config can't run anything (W1.9) ---
const env = { ...process.env };
for (const k of Object.keys(env)) if (k.startsWith("GIT_") && k !== "GIT_CONFIG_GLOBAL") delete env[k];
Object.assign(env, { GIT_CONFIG_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" });
const SAFE = ["--no-replace-objects", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
  "-c", "core.commitGraph=false", "-c", "core.attributesFile=/dev/null", "-c", "diff.external=",
  "-c", "core.untrackedCache=false"];
const git = (dir, args, { input, max = 64 << 20 } = {}) => {
  try {
    return execFileSync("git", [...SAFE, "-C", dir, ...args], { env, input: input ?? "", maxBuffer: max, stdio: ["pipe", "pipe", "ignore"] });
  } catch (e) {
    if (e.code === "ENOENT") cant("git not found on PATH");
    throw e;
  }
};
const gitOk = (dir, args) => {
  try { git(dir, args); return 0; } catch (e) { if (e instanceof CantScan) throw e; return typeof e.status === "number" ? e.status : -1; }
};

// A file the person names (PR text, workspace list): opened without following a final symlink and without blocking
// on a FIFO; regular files only, size-limited (W1.7).
const readFile = (file, label) => {
  let fd;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return { err: `${label}: cannot open` }; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return { err: `${label}: not a regular file`, usage: true };
    if (st.size > MAX_TEXT) return { err: `${label}: larger than ${MAX_TEXT} bytes (not scanned)` };
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) { const n = readSync(fd, buf, off, st.size - off, null); if (!n) break; off += n; }
    return { buf: buf.subarray(0, off) };
  } finally { closeSync(fd); }
};

const problems = [];
const seen = new Set();
const fail = (s) => { if (!seen.has(s)) { seen.add(s); problems.push(s); } };
const notes = [];

try {
  const scan = await import("./lib/scan.mjs");
  const { emptyChecks, esc, fold, markerHit, parseChecks, roleHeader, sha256, valueHits } = scan;

  // --- the app repo and range (W1.2, W3.1) ---
  const app = resolve(appArg);
  if (!lstatSync(app, { throwIfNoEntry: false })?.isDirectory()) usage("app dir is not a directory");
  if (gitOk(app, ["rev-parse", "--git-dir"]) !== 0) usage("app dir is not a git repository");
  const commitOf = (x, what) => {
    try { return git(app, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${x}^{commit}`]).toString().trim(); }
    catch { return usage(`not a commit: ${what}`); }
  };
  const base = commitOf(ends[0], "base"), head = commitOf(ends[1], "head");
  const anc = gitOk(app, ["merge-base", "--is-ancestor", "--end-of-options", base, head]);
  if (anc === 1) usage("base is not an ancestor of head");
  if (anc !== 0) cant("merge-base failed");
  const common = resolve(app, git(app, ["rev-parse", "--git-common-dir"]).toString().trim());
  if (lstatSync(join(common, "info", "grafts"), { throwIfNoEntry: false }))
    cant("info/grafts present (history may be rewritten)");

  // --- the branch (W1.6) ---
  let branch = opt["--branch"];
  if (branch === undefined) {
    try { branch = git(app, ["symbolic-ref", "-q", "--short", "HEAD"]).toString().replace(/\n$/, ""); }
    catch { usage("HEAD is detached: pass --branch <name>"); }
  }

  // --- the framework checkout this script lives in: its HEAD tree ---
  const fwDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  let fwRoot, fwHead;
  try {
    fwRoot = git(fwDir, ["rev-parse", "--show-toplevel"]).toString().trim();
    fwHead = git(fwRoot, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).toString().trim();
  } catch { cant("framework checkout: not readable"); }
  const fwTree = new Map();
  for (const rec of git(fwRoot, ["ls-tree", "-r", "-z", "--full-tree", "--end-of-options", fwHead], { max: 256 << 20 }).toString("utf8").split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    const [mode, type, oid] = rec.slice(0, tab).split(" ");
    if (type === "blob") fwTree.set(rec.slice(tab + 1), { mode, oid });
  }
  // All framework blobs in one cat-file --batch call.
  const fwBlobs = new Map();
  {
    const oids = [...new Set([...fwTree.values()].map((e) => e.oid))];
    const out = git(fwRoot, ["cat-file", "--batch"], { input: oids.join("\n") + "\n", max: MAX_TOTAL });
    let at = 0;
    for (const oid of oids) {
      const nl = out.indexOf(10, at);
      const [got, type, size] = out.subarray(at, nl).toString().split(" ");
      if (got !== oid || type !== "blob") cant("framework checkout: blob unreadable");
      fwBlobs.set(oid, out.subarray(nl + 1, nl + 1 + Number(size)));
      at = nl + 1 + Number(size) + 1;
    }
  }

  // --- checks lists (W3.12): checks.txt from framework HEAD, required; checks.local.txt optional, hash only ---
  const checks = emptyChecks();
  const bad = [];
  const checksEntry = fwTree.get(CHECKS);
  if (!checksEntry || !["100644", "100755"].includes(checksEntry.mode)) cant(`${CHECKS}: missing from the framework checkout`);
  parseChecks(checks, fwBlobs.get(checksEntry.oid).toString("utf8"), "checks", (s) => bad.push(s));
  const localSt = lstatSync(join(fwRoot, CHECKS_LOCAL), { throwIfNoEntry: false });
  if (localSt) {
    const dirsOk = ["scripts", "scripts/template"].every((d) => lstatSync(join(fwRoot, d), { throwIfNoEntry: false })?.isDirectory());
    const r = dirsOk ? readFile(join(fwRoot, CHECKS_LOCAL), "local checks") : { err: "local checks: not a regular file" };
    if (r.err) cant(r.err);
    parseChecks(checks, r.buf.toString("utf8"), "local checks", (s) => bad.push(s), { hashOnly: true });
  }
  if (opt["--workspace-deny"] !== undefined) {
    const r = readFile(opt["--workspace-deny"], "workspace deny list");
    if (r.err) cant(r.err);
    const before = checks.deny.length + checks.hash.size;
    parseChecks(checks, r.buf.toString("utf8"), "workspace deny list", (s) => bad.push(s), { denyHashOnly: true });
    if (checks.deny.length + checks.hash.size === before) notes.push("workspace deny list is empty");
  } else notes.push("no workspace deny list given");
  if (bad.length) cant(bad.join("; "));

  // --- path rules (W3.3) ---
  const foldPath = (p) => fold(p).split("/").map((s) => s.replace(/[. ]+$/, "")).join("/");
  const isFwPath = (fp) => {
    const segs = fp.split("/");
    return (segs.length > 1 && FW_DIRS.has(segs[0])) || (segs.length === 1 && FW_ROOT_FILES.has(segs[0]));
  };
  const isWsPath = (fp) => {
    const segs = fp.split("/"), name = segs.at(-1);
    return segs.length > 1 && WS_DIRS.has(segs[0]) &&
      (WS_NAMES.has(name) || (WS_NOTE_DIRS.has(segs.at(-2)) && name.endsWith(".md")) || (segs.length > 2 && TASK_ID.test(segs[1]) && name.endsWith(".md")));
  };
  const normalized = (buf) => Buffer.from(buf.toString("latin1").replace(/\r\n?/g, "\n").replace(/[ \t\f\v]+$/gm, "").replace(/\n+$/, ""), "latin1");
  const fwHashes = new Set();
  for (const [p, e] of fwTree) {
    if (!FW_SOURCES(p) || GENERIC.has(posix.basename(p).toLowerCase())) continue;
    const data = fwBlobs.get(e.oid), n = normalized(data);
    if (n.length < MIN_HASHED || GENERIC_TEXT.test(n.toString("latin1"))) continue;
    fwHashes.add(sha256(data)).add(sha256(n));
  }
  const fwLines = new Map(); // folded path -> the framework file's non-trivial lines
  for (const [p, e] of fwTree) {
    if (!SAME_PATH(p) || GENERIC.has(posix.basename(p).toLowerCase())) continue;
    const data = fwBlobs.get(e.oid);
    if (GENERIC_TEXT.test(normalized(data).toString("latin1"))) continue;
    const lines = lineSet(data);
    if (lines.size >= MIN_SHARED) fwLines.set(foldPath(p), lines);
  }
  // The role header of the framework's own roles (`# Role: security`), not any "# Role: ..." line.
  const roleNames = [...fwTree.keys()].map((p) => /^roles\/([a-z0-9-]+)\.md$/.exec(p)?.[1]).filter((n) => n && n !== "readme");
  const extraMarkers = roleNames.length ? [roleHeader(roleNames)] : [];
  const phrase = (data) => markerHit(data, extraMarkers);
  const pathKinds = (p) => {
    const raw = p.split("/");
    if (raw.some((s) => { const f = fold(s).replace(/[. ]+$/, ""); return s === "" || f === "" || f === ".git"; })) return ["unsafe path"];
    const fp = foldPath(p), kinds = [];
    if (isFwPath(fp)) kinds.push("framework path");
    if (isWsPath(fp)) kinds.push("workspace path");
    return kinds;
  };

  // --- the commits (W3.1) ---
  const revs = git(app, ["rev-list", "--end-of-options", head, `^${base}`], { max: 64 << 20 }).toString().split("\n").filter(Boolean);
  if (revs.length > MAX_COMMITS) cant(`more than ${MAX_COMMITS} commits in the range`);
  // A shallow clone is fine as long as no commit of the range lost its parents (else history may be cut).
  if (git(app, ["rev-parse", "--is-shallow-repository"]).toString().trim() !== "false") {
    const r = readFile(resolve(app, git(app, ["rev-parse", "--git-path", "shallow"]).toString().trim()), "shallow");
    if (r.err) cant("shallow clone: boundary list unreadable");
    const cut = new Set(r.buf.toString().split("\n").filter(Boolean));
    if (revs.some((r) => cut.has(r))) cant("shallow clone cuts the range (fetch more history)");
  }
  const entries = []; // { short, path, mode, oid }
  const fieldText = (field, data, where) => {
    for (const k of valueHits(checks, data)) fail(`${where}: ${field}: ${k}`);
    if (phrase(data)) fail(`${where}: ${field}: framework phrase`);
  };
  for (const sha of revs) {
    const short = sha.slice(0, 12);
    // The raw commit object: every header (author, committer, encoding, ...) and the message (W1.5, W3.10).
    const obj = git(app, ["cat-file", "commit", sha], { max: MAX_TEXT * 8 });
    const sep = obj.indexOf("\n\n");
    const hdr = sep < 0 ? obj : obj.subarray(0, sep), msg = sep < 0 ? Buffer.alloc(0) : obj.subarray(sep + 2);
    const fields = new Map();
    let last = "";
    for (const line of hdr.toString("latin1").split("\n")) {
      if (line.startsWith(" ") && last) { fields.get(last).push(line); continue; }
      const sp = line.indexOf(" ");
      last = sp < 0 ? line : line.slice(0, sp);
      if (!fields.has(last)) fields.set(last, []);
      fields.get(last).push(sp < 0 ? "" : line.slice(sp + 1));
    }
    // W1.5: an encoding that isn't ASCII-compatible (EBCDIC, UTF-16, ...) would hide a value from both views.
    for (const v of fields.get("encoding") ?? []) if (!ENCODINGS.test(v.trim())) fail(`commit ${short}: encoding: not ASCII-compatible`);
    for (const [f, v] of fields) if (f !== "tree" && f !== "parent") fieldText(HEADERS.has(f) ? f : "other header", Buffer.from(v.join("\n"), "latin1"), `commit ${short}`);
    fieldText("message", msg, `commit ${short}`);
    // Every added or changed entry against each parent (-m), the root against the empty tree.
    const out = git(app, ["diff-tree", "-r", "-z", "-m", "--root", "--no-renames", "--no-commit-id", "--no-ext-diff",
      "--no-textconv", "--end-of-options", sha], { max: 256 << 20 });
    const parts = [];
    for (let at = 0; at < out.length;) { const z = out.indexOf(0, at); const end = z < 0 ? out.length : z; parts.push(out.subarray(at, end)); at = end + 1; }
    for (let i = 0; i < parts.length; i++) {
      const meta = parts[i].toString("latin1");
      if (!meta.startsWith(":")) continue;
      const [, newMode, , newOid, status] = meta.slice(1).split(" ");
      const pathBytes = parts[++i] ?? Buffer.alloc(0);
      if (status === "D") continue;
      // A path that isn't valid UTF-8 would be decoded lossily (and a value in it missed): it FAILs, unprinted.
      if (!isUtf8(pathBytes)) { fail(`commit ${short} (a path that is not valid UTF-8): path not UTF-8`); continue; }
      entries.push({ short, path: pathBytes.toString("utf8"), mode: newMode, oid: newOid });
    }
  }

  // --- sizes first, then every blob once (W1.4) ---
  const oids = [...new Set(entries.filter((e) => e.mode !== "160000").map((e) => e.oid))];
  const sizes = new Map();
  if (oids.length) {
    const out = git(app, ["cat-file", "--batch-check"], { input: oids.join("\n") + "\n" }).toString().split("\n");
    oids.forEach((oid, i) => {
      const [got, type, size] = (out[i] ?? "").split(" ");
      if (got !== oid || type !== "blob" || !/^\d+$/.test(size ?? "")) cant(`object unreadable: ${oid.slice(0, 12)}`);
      sizes.set(oid, Number(size));
    });
  }
  let total = 0;
  for (const e of entries) {
    if (!sizes.has(e.oid)) continue;
    if (sizes.get(e.oid) > MAX_BLOB) cant(`blob larger than ${MAX_BLOB} bytes: commit ${e.short}${valueHits(checks, Buffer.alloc(0), e.path).length ? "" : ` ${esc(e.path)}`}`);
  }
  for (const s of sizes.values()) total += s;
  if (total > MAX_TOTAL) cant(`more than ${MAX_TOTAL} bytes of blobs in the range`);

  // Content checks run on every blob whatever its mode (a symlink's target text included), so the result can be cached
  // per blob: the same blob as a symlink and as a file gets the same kinds.
  const blobKinds = new Map(); // oid -> { kinds, data (symlinks only), lfsFilter }
  const contentKinds = (oid) => {
    if (blobKinds.has(oid)) return blobKinds.get(oid);
    const data = git(app, ["cat-file", "blob", oid], { max: MAX_BLOB + 1 });
    if (data.length !== sizes.get(oid)) cant(`blob read short: ${oid.slice(0, 12)}`);
    const kinds = [...valueHits(checks, data)];
    if (phrase(data)) kinds.push("framework phrase");
    if (fwHashes.has(sha256(data)) || fwHashes.has(sha256(normalized(data)))) kinds.push("framework file content");
    const head64 = data.subarray(0, 64).toString("latin1");
    if (LFS_PREFIXES.some((p) => head64.startsWith(p))) kinds.push("git lfs pointer");
    const r = { kinds, data: data.length <= 4096 ? data : null, lfsFilter: /filter\s*=\s*lfs/i.test(data.toString("latin1")) };
    blobKinds.set(oid, r);
    return r;
  };
  const files = new Set();
  for (const e of entries) {
    // A path that holds a value is never printed (W3.14).
    const pathHits = valueHits(checks, Buffer.alloc(0), e.path);
    const where = `commit ${e.short} ${pathHits.length ? "(a path holding a value)" : e.path}`;
    files.add(e.path);
    for (const k of pathHits) fail(`${where}: ${k}`);
    for (const k of pathKinds(e.path)) fail(`${where}: ${k}`);
    if (e.mode === "160000") { fail(`${where}: submodule (can't be scanned)`); continue; }
    if (!["100644", "100755", "120000"].includes(e.mode)) { fail(`${where}: mode ${e.mode}`); continue; }
    const { kinds, data, lfsFilter } = contentKinds(e.oid);
    for (const k of kinds) fail(`${where}: ${k}`);
    if (e.mode === "120000" && !data) fail(`${where}: symlink target longer than 4096 bytes`);
    else if (e.mode === "120000") { // W3.5: never followed; the target must stay inside the tree
      const target = data.toString("utf8");
      const joined = posix.normalize(posix.join(posix.dirname(e.path), target));
      if (target.startsWith("/") || joined === ".." || joined.startsWith("../")) fail(`${where}: symlink out of the tree`);
    }
    const ours = e.mode !== "120000" && fwLines.get(foldPath(e.path));
    if (ours && !kinds.includes("framework file content")) {
      const mine = lineSet(data ?? git(app, ["cat-file", "blob", e.oid], { max: MAX_BLOB + 1 }));
      let shared = 0;
      for (const l of ours) if (mine.has(l)) shared++;
      if (shared >= MIN_SHARED && shared >= ours.size * SHARED_RATIO) fail(`${where}: edited copy of the framework file at this path`);
    }
    if (posix.basename(e.path).toLowerCase() === ".gitattributes" && e.mode !== "120000" && lfsFilter)
      fail(`${where}: lfs filter in .gitattributes`);
  }

  // --- the branch (W1.6) and the PR text (W1.7) ---
  if (branch.startsWith("-") || esc(branch) !== branch || gitOk(fwRoot, ["check-ref-format", `refs/heads/${branch}`]) !== 0) fail("branch: not a valid branch name");
  fieldText("name", Buffer.from(branch, "utf8"), "branch");
  if (opt["--pr-text"] !== undefined) {
    const r = readFile(opt["--pr-text"], "pr-text");
    if (r.err && r.usage) usage(r.err);
    if (r.err) cant(r.err);
    fieldText("title or body", r.buf, "pr-text");
  }

  // --- what is pushed (W3.11): exactly the one branch, at the scanned head ---
  if (opt["--pre-push"] !== undefined) {
    const r = readFile(opt["--pre-push"], "pre-push");
    if (r.err && r.usage) usage(r.err);
    if (r.err) cant(r.err);
    const lines = r.buf.toString("latin1").split("\n").filter((l) => l.trim());
    if (lines.length !== 1) fail(`pre-push: ${lines.length} refs pushed (exactly the task branch is allowed)`);
    for (const l of lines) {
      const [lref, lsha, rref] = l.trim().split(" ");
      if (lref !== `refs/heads/${branch}` || rref !== `refs/heads/${branch}`) fail("pre-push: a ref other than the task branch");
      else if (lsha !== head) fail("pre-push: the pushed commit is not the scanned head");
    }
  }

  for (const n of notes) say(`note: ${n}`);
  if (problems.length) {
    for (const p of problems) say(`FAIL ${p}`);
    say(`FAIL (${problems.length} problem${problems.length === 1 ? "" : "s"})`);
    process.exit(1);
  }
  say(`${revs.length} commits, ${files.size} paths, branch and commit text scanned${opt["--pr-text"] !== undefined ? ", pr-text scanned" : ""}`);
  say("PASS");
  process.exit(0);
} catch (e) {
  // Never a stack trace or an error's text (it could hold a value); only our own CantScan messages.
  say(`FAIL can't scan: ${e instanceof CantScan ? e.message : "internal error"}`);
  process.exit(3);
}
