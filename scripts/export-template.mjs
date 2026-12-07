#!/usr/bin/env node
// export-template.mjs: builds the template repo's tree from one commit of this repo (task 4i, slice 4ib-1).
//   node scripts/export-template.mjs <commit> <out-dir>
//   node scripts/export-template.mjs --hash        reads one value on stdin, prints its line for checks.txt
// Reads only git objects of <commit> (ls-tree, cat-file blob): never the working tree, the index, attributes or
// filters (threat model F1). The classification (scripts/template/manifest.txt), the checks list
// (scripts/template/checks.txt) and the gitleaks config come from the same commit. Fails closed on unlisted files,
// symlinks, submodules and unsafe or duplicate paths (F2), then checks the written tree (F3, F4) and prints its git
// tree id (F5). Messages name a path, line and kind, never a value. Contract: tasks/4i/TASK_BRIEF.md Handoff.
// Task 4ie: one exception to "git objects only": scripts/template/checks.local.txt in the working tree, git-ignored,
// holds extra `hash` lines that must stay out of this public repo. It can only add checks (hash lines only), it is
// never exported, and committing it fails the export. Missing = no extra lines.
// Exit: 0 PASS, 1 a check failed, 2 usage, 3 gitleaks missing or failed. On 1 and 3 <out-dir> is removed.
import { execFileSync, spawnSync } from "node:child_process";
import { isUtf8 } from "node:buffer";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
// The value checks (deny, hash, fold, ...) are shared with leak-check.mjs (task 6a).
import { emptyChecks, esc, hashForm, parseChecks as parseChecksInto, sha256, valueHits } from "./lib/scan.mjs";

const MANIFEST = "scripts/template/manifest.txt", CHECKS = "scripts/template/checks.txt";
const CHECKS_LOCAL = "scripts/template/checks.local.txt";
const GITLEAKS_CFG = "scripts/template/gitleaks.toml", VERSION_FILE = "TEMPLATE_VERSION";
const say = (s) => console.log(`export: ${esc(s)}`);
const usage = (why) => { console.error(`export: ${esc(why)}\nusage: node scripts/export-template.mjs <commit> <out-dir>`); process.exit(2); };

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--hash") {
  let form;
  try { form = hashForm(readFileSync(0, "utf8")); } catch (e) { usage(e.message); }
  console.log(`hash ${sha256(form)}`);
  process.exit(0);
}
if (args.length !== 2) usage("two arguments needed");
const [commitArg, outArg] = args;
if (commitArg.startsWith("-")) usage("a commit can't start with '-'");

const git = (a, opts = {}) => execFileSync("git", ["--no-replace-objects", ...a], { maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "ignore"], ...opts });
let root, sha;
try { root = git(["rev-parse", "--show-toplevel"]).toString().trim(); } catch { usage("not inside a git repository"); }
try { sha = git(["rev-parse", "--verify", "--quiet", `${commitArg}^{commit}`], { cwd: root }).toString().trim(); } catch { usage(`not a commit: ${commitArg}`); }
const out = resolve(outArg);
if (existsSync(out) || lstatSync(out, { throwIfNoEntry: false })) {
  const st = lstatSync(out);
  if (!st.isDirectory() || readdirSync(out).length) usage(`output dir is not an empty directory: ${out}`);
}

// --- classification stage: nothing is written ---
const problems = [];
const fail = (s) => problems.push(s);
const unsafe = (p) =>
  !p || p.startsWith("/") || /[\\\x00-\x1f\x7f]/.test(p) ||
  p.split("/").some((s) => s === "" || s === "." || s === ".." || s.toLowerCase() === ".git");

const tree = new Map(); // path -> { mode, oid }
for (const rec of git(["ls-tree", "-r", "-z", "--full-tree", sha], { cwd: root }).toString("utf8").split("\0")) {
  if (!rec) continue;
  const tab = rec.indexOf("\t");
  const [mode, , oid] = rec.slice(0, tab).split(" ");
  const path = rec.slice(tab + 1);
  if (unsafe(path)) fail(`unsafe path: ${path}`);
  else if (mode !== "100644" && mode !== "100755") fail(`mode ${mode}: ${path}`);
  else tree.set(path, { mode, oid });
}
const blob = (oid) => git(["cat-file", "blob", oid], { cwd: root });
const readListed = (p) => {
  if (!tree.has(p)) { fail(`listed but missing: ${p}`); return ""; }
  return blob(tree.get(p).oid).toString("utf8");
};

let version = "";
const F = new Set(), G = new Set(), T = [], P = [], S = new Map();
readListed(MANIFEST).split("\n").forEach((raw, i) => {
  const line = raw.trim();
  if (!line || line.startsWith("#")) return;
  const [kind, ...rest] = line.split(/\s+/);
  const whole = line.slice(kind.length).trim(); // F, G and P take the rest of the line (a path may hold spaces)
  const bad = () => fail(`manifest line ${i + 1}: ${kind}`);
  if (kind === "version" && version) fail(`manifest line ${i + 1}: version`); // a second version line
  else if (kind === "version" && rest.length === 1 && /^\d+\.\d+\.\d+$/.test(rest[0])) version = rest[0];
  else if ((kind === "F" || kind === "G" || kind === "T") && (kind === "T" ? rest : [whole]).some((p) => unsafe(p))) fail(`unsafe path: ${whole}`);
  else if (kind === "F" || kind === "G") (kind === "F" ? F : G).add(whole);
  else if (kind === "T" && rest.length === 2) T.push({ src: rest[0], out: rest[1] });
  else if (kind === "P" && !unsafe(whole)) {
    // "**/" is zero or more whole directories (so a/**/b matches a/b), a trailing "**" is anything, "*" is one segment's part.
    const re = whole.split(/(\*\*\/|\*\*|\*)/).map((t) =>
      t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("");
    P.push(new RegExp(`^${re}$`));
  } else if (kind === "S") {
    const m = /^S\s+(\S+)\s+(\d+)\s+(.+?) => (.*)$/.exec(line);
    if (!m) return bad();
    if (!S.has(m[1])) S.set(m[1], []);
    S.get(m[1]).push({ count: Number(m[2]), from: m[3], to: m[4] });
  } else bad();
});
if (!version) fail("manifest line 0: version missing");
const checksText = readListed(CHECKS), gitleaksCfg = readListed(GITLEAKS_CFG);
// The local checks file (task 4ie): never committed; read from the working tree only if it is a regular file.
if (tree.has(CHECKS_LOCAL)) fail(`committed: ${CHECKS_LOCAL} (keep it on your machine; it is git-ignored)`);
let localChecksText = null;
const localSt = lstatSync(join(root, CHECKS_LOCAL), { throwIfNoEntry: false });
// Its folders must be the checkout's own (a symlinked scripts/ or scripts/template/ is never followed).
const localDirOk = !localSt || ["scripts", "scripts/template"].every((d) => lstatSync(join(root, d), { throwIfNoEntry: false })?.isDirectory());
if (localSt && (!localSt.isFile() || !localDirOk)) fail(`not a regular file: ${CHECKS_LOCAL}`);
else if (localSt) localChecksText = readFileSync(join(root, CHECKS_LOCAL), "utf8");
for (const p of [...F, ...G, ...T.map((t) => t.src)]) if (!tree.has(p)) fail(`listed but missing: ${p}`);
for (const p of G) if (!S.has(p)) fail(`substitution: ${p} (G file without an S line)`);
for (const p of S.keys()) if (!G.has(p)) fail(`substitution: ${p} (not a G file)`);
const tSources = new Set(T.map((t) => t.src));
for (const path of tree.keys()) {
  const n = (F.has(path) ? 1 : 0) + (G.has(path) ? 1 : 0) + (P.some((re) => re.test(path)) ? 1 : 0);
  if (n > 1) fail(`classified twice: ${path}`);
  else if (n === 0 && !tSources.has(path)) fail(`unlisted: ${path}`);
}
// The export's own script, lists and template-only sources never go out as themselves (only P, or T for a
// templates/template-repo/ source); the manifest alone doesn't decide that.
const exportOnly = (p) => p === "scripts/export-template.mjs" || p.startsWith("scripts/template/");
for (const p of [...F, ...G]) if (exportOnly(p) || p.startsWith("templates/template-repo/")) fail(`not exportable: ${p}`);
for (const t of T) if (exportOnly(t.src)) fail(`not exportable: ${t.src}`);

const outputs = new Map(); // out path -> { mode, oid?, data?, subst? }
const addOut = (p, v, fromT) => {
  if (outputs.has(p)) return fail(`duplicate output: ${p}`);
  const lp = p.toLowerCase();
  if (lp.startsWith("specs/") || (lp.startsWith("tasks/") && !fromT) || lp.split("/").pop() === ".gitleaksignore")
    return fail(`output not allowed: ${p}`);
  outputs.set(p, v);
};
for (const p of [...F, ...G]) if (tree.has(p)) addOut(p, { ...tree.get(p), subst: S.get(p) }, false);
for (const t of T) if (tree.has(t.src)) addOut(t.out, { ...tree.get(t.src) }, true);
addOut(VERSION_FILE, { mode: "100644", data: Buffer.from(`template-version ${version}\nsource-commit ${sha}\n`) }, false);
const paths = [...outputs.keys()].sort();
for (const p of paths) if (paths.some((q) => q.startsWith(`${p}/`))) fail(`duplicate output: ${p} (also a directory)`);

if (problems.length) {
  for (const p of problems) say(`FAIL ${p}`);
  say(`FAIL (${problems.length} problems); nothing written`);
  if (existsSync(out)) { try { rmdirSync(out); } catch { /* not empty any more: left as found */ } }
  process.exit(1);
}

// --- write stage ---
let tmp = "";
const giveUp = (code) => {
  for (const p of problems) say(`FAIL ${p}`);
  for (const d of [out, tmp]) if (d) { try { rmSync(d, { recursive: true, force: true }); } catch { /* reported below */ } }
  say(`FAIL (${problems.length} problems); ${existsSync(out) ? `${out} could not be removed` : `${out} removed`}`);
  process.exit(code);
};
const files = [];
let glCode = 0;
// Any unexpected throw from here on (a missing blob, an unwritable parent, ...) removes <out-dir> and exits 1 with
// one line: never a stack trace or the error's text, which could hold a value.
try {
  mkdirSync(out, { recursive: true });
  for (const p of paths) {
    const o = outputs.get(p);
    let data = o.data ?? blob(o.oid);
    if (o.subst) {
      let text = data.toString("utf8");
      for (const s of o.subst) {
        const found = text.split(s.from).length - 1;
        if (found !== s.count) fail(`substitution: ${p} expected ${s.count}, found ${found}`);
        text = text.split(s.from).join(s.to);
      }
      data = Buffer.from(text, "utf8");
    }
    try {
      mkdirSync(dirname(join(out, p)), { recursive: true });
      writeFileSync(join(out, p), data, { flag: "wx" });
      chmodSync(join(out, p), o.mode === "100755" ? 0o755 : 0o644);
    } catch { fail(`cannot write: ${p}`); }
    files.push({ path: p, mode: o.mode, data, oid: o.oid });
  }

  // --- checks stage (F3, F4) ---
  const checks = emptyChecks();
  const parseChecks = (text, name, hashOnly) => parseChecksInto(checks, text, name, fail, { hashOnly });
  parseChecks(checksText, "checks", false);
  if (localChecksText !== null) parseChecks(localChecksText, "local checks", true);
  const EMAIL_OK = new Set(["example.com", "example.test", "example.invalid", "test.local", "email.com"]);
  const SHAPES = [
    ["ref", /(?<![A-Za-z0-9])[a-z]{20}(?![A-Za-z0-9])/g, (m) => !checks.word.has(m[0])],
    ["supabase host", /(?<![A-Za-z0-9.-])(?:[A-Za-z0-9-]+\.)+supabase\.com?(?![A-Za-z0-9-])/gi, (m) => !checks.host.has(m[0].toLowerCase())],
    ["vercel host", /(?:[A-Za-z0-9-]+\.)+vercel\.app(?![A-Za-z0-9-])/gi, (m) => !checks.host.has(m[0].toLowerCase())],
    ["e-mail", /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/g,
      (m) => !EMAIL_OK.has(m[1].toLowerCase()) && m[0].toLowerCase() !== "noreply@anthropic.com"],
    // The owner is the first path segment, or the one after repos/, users/ or orgs/ on api.github.com.
    ["github owner", /(?:api\.github\.com\/(?:repos|users|orgs)\/|github\.com[/:])([A-Za-z0-9_.-]+)/gi, (m) => !checks.owner.has(m[1].toLowerCase())],
    ["session link", /claude\.ai\/code\/session/gi, () => true],
  ];
  const shapes = (s, where) => { for (const [kind, re, hit] of SHAPES) for (const m of s.matchAll(re)) if (hit(m)) fail(`shape ${kind}: ${where}`); };
  for (const f of files) {
    for (const kind of valueHits(checks, f.data, f.path)) fail(`${kind}: ${f.path}`);
    shapes(f.path, `${f.path}:0`); // a file name is scanned too (line 0)
    const text = !f.data.includes(0) && isUtf8(f.data);
    if (!text) { if (!checks.binary.has(`${f.oid} ${f.path}`)) fail(`binary not allowlisted: ${f.path}`); continue; }
    f.data.toString("utf8").split("\n").forEach((l, i) => shapes(l, `${f.path}:${i + 1}`));
  }
  const lock = files.find((f) => f.path === "package-lock.json");
  if (lock) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(lock.data.toString("utf8")).packages)) {
        if (k === "" || v.inBundle) continue;
        if (v.link || typeof v.resolved !== "string" || !v.resolved.startsWith("https://registry.npmjs.org/") || !v.integrity) fail(`lockfile: ${k}`);
      }
    } catch { fail("lockfile: not JSON"); }
  }

  // gitleaks with the export's own config only: the tree's .gitleaks.toml, .gitleaksignore and gitleaks:allow are
  // ignored. Leaks exit 99; any other non-zero exit is gitleaks failing (exit 3).
  tmp = mkdtempSync(join(tmpdir(), "export-gitleaks-"));
  const cfg = join(tmp, "gitleaks.toml"), report = join(tmp, "report.json"), empty = join(tmp, "empty");
  mkdirSync(empty);
  writeFileSync(cfg, gitleaksCfg);
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("GITLEAKS_")) delete env[k];
  const gl = spawnSync("gitleaks", ["dir", out, "--config", cfg, "--no-banner", "--redact", "--ignore-gitleaks-allow",
    "--gitleaks-ignore-path", empty, "--report-format", "json", "--report-path", report, "--exit-code", "99"],
    { cwd: empty, env, stdio: "ignore" });
  if (gl.error || (gl.status !== 0 && gl.status !== 99)) { fail(gl.error ? "gitleaks: not found on PATH" : `gitleaks: failed to run (exit ${gl.status})`); glCode = 3; }
  else if (gl.status === 99) {
    let found = [];
    try { found = JSON.parse(readFileSync(report, "utf8")); } catch { /* counted below */ }
    for (const r of found) fail(`gitleaks: ${String(r.File).replace(`${out}/`, "")}:${r.StartLine} ${r.RuleID}`);
    if (!found.length) fail("gitleaks: findings (report unreadable)");
  }
  rmSync(tmp, { recursive: true, force: true });
  tmp = "";
} catch {
  fail("internal error");
  giveUp(1);
}
if (problems.length) giveUp(glCode || 1);

// --- git tree id of the written tree (what a commit of exactly these files would hold; F5) ---
const obj = (type, body) => createHash("sha1").update(`${type} ${body.length}\0`).update(body).digest();
const dirs = new Map([["", new Map()]]);
for (const f of files) {
  const parts = f.path.split("/");
  let d = dirs.get("");
  for (const seg of parts.slice(0, -1)) { if (!d.has(seg)) d.set(seg, new Map()); d = d.get(seg); }
  d.set(parts.at(-1), f);
}
const treeOf = (d) => {
  const ents = [...d].map(([name, v]) => v instanceof Map
    ? { name, key: `${name}/`, mode: "40000", id: treeOf(v) }
    : { name, key: name, mode: v.mode, id: obj("blob", v.data) });
  ents.sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)));
  return obj("tree", Buffer.concat(ents.flatMap((e) => [Buffer.from(`${e.mode} ${e.name}\0`), e.id])));
};
say(`${files.length} files written to ${out}`);
say(`source commit ${sha}`);
if (localChecksText !== null) say(`local checks read: ${CHECKS_LOCAL}`);
say(`tree ${treeOf(dirs.get("")).toString("hex")}`);
say("PASS");
