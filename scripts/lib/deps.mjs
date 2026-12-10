// deps.mjs: the runner's checks of an npm app's dependency files and of what an install wrote (task 6d, slice 6d-1;
// threat model specs/6d rows N, Q, V, D). Pure functions of their inputs (and, for walkModules, of one folder):
// everything here runs in node on the person's side BEFORE any install or test container starts, or right after
// one ended. Loaded by runner.mjs; tests import the functions directly.
//   packageProblem(buf)            N2: package.json is JSON, every dependency spec a plain registry range
//   lockProblem(buf)               N2: package-lock.json v3, every package from https://registry.npmjs.org/ with sha512
//   newDirectProblem(base, now, allowed)   Z2 (N5): new direct dependency names only if the brief names them
//   binProblem(lock)               N9: no package installs a bin named like a tool of the test image
//   depChanges(base, now, basePkg, pkg)    D1-D3: added, removed and changed packages from the two lockfiles
//   testArgv(cmd)                  V1: the brief's Test row to a fixed argv, from an allow-list
//   walkModules(dir, caps)         Q2, Q3: the installed tree, read with lstat only (never following a link)
import fs from "node:fs";
import path from "node:path";

export const REGISTRY = "https://registry.npmjs.org/";
// npm's package name rule (validate-npm-package-name, new packages): lower case, url-safe, at most 214 characters
const NAME_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
// the legacy rule: registry packages published before the lower-case rule keep their capitals (JSONStream is a common
// transitive one); accepted in package.json and the lockfile, never as a new direct name (the brief's Dependencies row
// takes the new rule only)
const LEGACY_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const nameRule = (re) => (n) => typeof n === "string" && n.length <= 214 && re.test(n) && !/(^|\/)\.|node_modules|favicon\.ico/i.test(n);
export const nameOk = nameRule(NAME_RE);
export const legacyNameOk = nameRule(LEGACY_RE);
const SEMVER_RE = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})(-[0-9A-Za-z-]{1,40}(\.[0-9A-Za-z-]{1,40}){0,5})?(\+[0-9A-Za-z-]{1,40}(\.[0-9A-Za-z-]{1,40}){0,5})?$/;
export const versionOk = (v) => typeof v === "string" && v.length <= 100 && SEMVER_RE.test(v);
const PART = "(?:0|[1-9][0-9]{0,8}|x|X|\\*)";
const PARTIAL = `${PART}(?:\\.${PART}(?:\\.${PART}(?:-[0-9A-Za-z-]{1,40}(?:\\.[0-9A-Za-z-]{1,40}){0,5})?)?)?`;
const COMPARATOR = new RegExp(`^(?:<=|>=|<|>|=|\\^|~)?${PARTIAL}$`);
const HYPHEN = new RegExp(`^${PARTIAL} - ${PARTIAL}$`);
// rangeOk (N2): a plain semver range or exact version. Never a git, github:, user/repo, http(s):, file:, link:,
// workspace: or npm: alias spec, and never a dist-tag (latest, next): those hide the source or the real name
export function rangeOk(spec) {
  if (typeof spec !== "string" || spec.length === 0 || spec.length > 100) return false;
  return spec.split("||").every((alt) => {
    const a = alt.trim().replace(/\s+/g, " ");
    if (!a) return false;
    if (HYPHEN.test(a)) return true;
    return a.split(" ").every((c) => COMPARATOR.test(c));
  });
}
const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const REFUSED_FIELDS = ["workspaces", "bundleDependencies", "bundledDependencies", "publishConfig"];
const parse = (buf, max) => {
  if (!Buffer.isBuffer(buf) || buf.length > max) return null;
  const s = buf.toString("utf8").replace(/^﻿/, "");
  try { const j = JSON.parse(s); return j && typeof j === "object" && !Array.isArray(j) ? j : null; } catch { return null; }
};
const show = (s) => String(s).replace(/[^A-Za-z0-9@/._~^<>=|*+ -]/g, "?").slice(0, 80);
// overrides: { name or name@range: range | { ...same } } (refused: "$name" references and anything else)
function overridesProblem(o, depth = 0) {
  if (depth > 5 || !o || typeof o !== "object" || Array.isArray(o)) return "overrides is not a plain object of names and ranges";
  for (const [k, v] of Object.entries(o)) {
    if (k !== ".") {
      const at = k.lastIndexOf("@");
      const name = at > 0 ? k.slice(0, at) : k, range = at > 0 ? k.slice(at + 1) : "";
      if (!legacyNameOk(name) || (at > 0 && !rangeOk(range))) return `overrides holds ${show(k)}: not a package name (with an optional @range)`;
    }
    if (typeof v === "string") { if (!rangeOk(v)) return `overrides sets ${show(k)} to ${show(v)}: not a registry version range`; } else {
      const bad = overridesProblem(v, depth + 1);
      if (bad) return bad;
    }
  }
  return "";
}
// packageProblem: { err } or { pkg, direct: Map<name, { spec, section }> }
export function packageProblem(buf) {
  const pkg = parse(buf, 1 << 20);
  if (!pkg) return { err: "package.json is not a JSON object (or is larger than 1 MB)" };
  for (const f of REFUSED_FIELDS) if (pkg[f] !== undefined) return { err: `package.json has ${f}: refused (only registry packages are installed)` };
  const direct = new Map();
  for (const sec of SECTIONS) {
    const d = pkg[sec];
    if (d === undefined) continue;
    if (!d || typeof d !== "object" || Array.isArray(d)) return { err: `package.json's ${sec} is not an object` };
    for (const [name, spec] of Object.entries(d)) {
      if (!legacyNameOk(name)) return { err: `package.json's ${sec} holds ${show(name)}: not a valid package name` };
      if (!rangeOk(spec)) return { err: `${name}: not a registry package (package.json gives ${show(spec)}; only a plain version range is allowed, never git, github:, a URL, file:, link:, workspace:, npm: or a dist-tag)` };
      if (!direct.has(name) || sec !== "peerDependencies") direct.set(name, { spec, section: sec });
    }
  }
  if (direct.size > 500) return { err: "package.json names more than 500 direct dependencies" };
  if (pkg.overrides !== undefined) { const bad = overridesProblem(pkg.overrides); if (bad) return { err: `package.json: ${bad}` }; }
  return { pkg, direct };
}
// keyName: node_modules/a/node_modules/@s/b -> @s/b (null when the key is not such a path)
export function keyName(key) {
  if (typeof key !== "string" || !key.startsWith("node_modules/") || key.includes("\\") || key.length > 1000) return null;
  const parts = key.slice("node_modules/".length).split("/node_modules/");
  for (const p of parts) if (!legacyNameOk(p) || p.split("/").some((s) => s === "." || s === "..")) return null;
  return parts[parts.length - 1];
}
export const tarballUrl = (name, version) => `${REGISTRY}${name}/-/${name.replace(/^@[^/]+\//, "")}-${version}.tgz`;
// lockProblem: { err } or { lock, entries: Map<key, { name, version, entry }> }
export function lockProblem(buf) {
  const lock = parse(buf, 32 << 20);
  if (!lock) return { err: "package-lock.json is not a JSON object (or is larger than 32 MB)" };
  if (lock.lockfileVersion !== 3) return { err: "package-lock.json is not lockfileVersion 3 (npm 9 or newer writes it)" };
  if (lock.dependencies !== undefined) return { err: "package-lock.json has an old-style dependencies section" };
  const pk = lock.packages;
  if (!pk || typeof pk !== "object" || Array.isArray(pk)) return { err: "package-lock.json has no packages" };
  const keys = Object.keys(pk);
  if (keys.length > 20000) return { err: "package-lock.json lists more than 20000 packages" };
  const entries = new Map();
  for (const key of keys) {
    const e = pk[key];
    if (!e || typeof e !== "object" || Array.isArray(e)) return { err: "package-lock.json has an entry that is not an object" };
    if (key === "") {
      if (e.workspaces !== undefined || e.link) return { err: "package-lock.json's root entry has workspaces or a link" };
      continue;
    }
    const name = keyName(key);
    if (!name) return { err: `package-lock.json has the entry ${show(key)}: not a node_modules/<name> path` };
    // L3: a package with its own npm-shrinkwrap.json brings a subtree npm installs from that file, past every check here
    if (e.hasShrinkwrap === true) return { err: `${name}: has its own npm-shrinkwrap.json (hasShrinkwrap in package-lock.json): refused (its packages would not be checked)` };
    if (e.link === true || e.inBundle === true) return { err: `${name}: not a registry package (a link or a bundled package in package-lock.json)` };
    if (e.name !== undefined && e.name !== name) return { err: `${name}: not a registry package (package-lock.json names it ${show(e.name)}: an alias)` };
    if (!versionOk(e.version)) return { err: `${name}: package-lock.json gives no plain version` };
    if (e.resolved !== tarballUrl(name, e.version)) return { err: `${name}: not a registry package (package-lock.json resolves it to ${show(e.resolved ?? "nothing")}, not ${REGISTRY})` };
    if (typeof e.integrity !== "string" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(e.integrity)) return { err: `${name}: package-lock.json has no sha512 integrity for it` };
    if (e.bin !== undefined) {
      if (!e.bin || typeof e.bin !== "object" || Array.isArray(e.bin)) return { err: `${name}: its bin in package-lock.json is not an object` };
      for (const [b, t] of Object.entries(e.bin)) if (!/^[A-Za-z0-9@._-]{1,100}$/.test(b) || typeof t !== "string") return { err: `${name}: a bin name in package-lock.json is not plain` };
    }
    entries.set(key, { name, version: e.version, entry: e });
  }
  return { lock, entries };
}
// the image's own tools: a package bin by one of these names would run in their place in the test step (N9)
export const TOOL_BINS = ["node", "npm", "npx", "corepack", "sh", "bash", "dash", "env", "yarn", "pnpm", "git"];
export function binProblem(entries) {
  for (const { name, entry } of entries.values()) {
    for (const b of Object.keys(entry.bin || {})) if (TOOL_BINS.includes(b.toLowerCase())) return `${name}: installs a command named ${b}, like a tool of the test image: refused`;
  }
  return "";
}
// newDirectProblem (Z2, N5): every direct dependency of now that base didn't have is named in the brief's
// Dependencies row, exactly (case and scope included)
export function newDirectProblem(baseDirect, direct, allowed) {
  const fresh = [...direct.keys()].filter((n) => !(baseDirect && baseDirect.has(n)));
  const out = fresh.filter((n) => !(allowed || []).includes(n));
  if (!out.length) return "";
  const legacy = out.find((n) => !nameOk(n));
  if (legacy) return `${legacy} is a legacy package name (capital letters): a new direct dependency must have a lower-case name`;
  return `${out.slice(0, 5).join(", ")}${out.length > 5 ? ` and ${out.length - 5} more` : ""} ${out.length === 1 ? "is" : "are"} not in the brief's Dependencies (add a | Dependencies | row naming each new direct dependency)`;
}
// depChanges (D1-D3): computed from the two lockfiles (never from the agent's words). Returns
// { lines, flagged, counts: { added, removed, changed, installScripts, direct, transitive }, pkgNotes }.
export function depChanges(baseEntries, entries, basePkg, pkg) {
  const direct = new Set(SECTIONS.flatMap((s) => Object.keys((pkg && pkg[s]) || {})));
  const dev = new Set(Object.keys((pkg && pkg.devDependencies) || {}));
  const parentOf = (name) => {
    let best = "";
    for (const { name: p, entry } of entries.values()) {
      const ds = { ...(entry.dependencies || {}), ...(entry.optionalDependencies || {}), ...(entry.peerDependencies || {}) };
      if (Object.hasOwn(ds, name)) { if (direct.has(p)) return p; if (!best) best = p; }
    }
    return best || "?";
  };
  const items = [];
  const base = baseEntries || new Map();
  for (const [k, now] of entries) {
    const was = base.get(k);
    if (was && was.version === now.version && was.entry.integrity === now.entry.integrity) continue;
    const isDirect = !k.includes("/node_modules/") && direct.has(now.name);
    const oldBins = new Set(Object.keys((was && was.entry.bin) || {}));
    const bins = Object.keys(now.entry.bin || {}).filter((b) => !oldBins.has(b));
    const flags = [];
    if (now.entry.hasInstallScript === true) flags.push("install script: skipped");
    if (bins.length) flags.push(`new bin: ${bins.join(" ")}`);
    if (typeof now.entry.deprecated === "string") flags.push("deprecated");
    const lic = typeof now.entry.license === "string" && /^[A-Za-z0-9.+() -]{1,60}$/.test(now.entry.license) ? now.entry.license : "license ?";
    const where = isDirect ? `direct${dev.has(now.name) ? ", dev" : ""}` : `via ${parentOf(now.name)}`;
    items.push({
      kind: was ? "changed" : "added", direct: isDirect, flagged: flags.length > 0, installScript: now.entry.hasInstallScript === true, name: now.name, version: now.version,
      text: `${was ? "~" : "+"} ${now.name}@${was ? `${was.version} -> ${now.version}` : now.version} (${where}; ${lic}${flags.length ? `; ${flags.join("; ")}` : ""})`,
    });
  }
  for (const [k, was] of base) {
    if (entries.has(k)) continue;
    const isDirect = !k.includes("/node_modules/") && SECTIONS.some((s) => basePkg && basePkg[s] && Object.hasOwn(basePkg[s], was.name));
    items.push({ kind: "removed", direct: isDirect, flagged: false, installScript: false, text: `- ${was.name}@${was.version} (${isDirect ? "direct" : "transitive"})` });
  }
  // direct first, then transitive; flagged ones always above the cap (D3)
  const order = { added: 0, changed: 1, removed: 2 };
  items.sort((a, b) => Number(b.flagged) - Number(a.flagged) || Number(b.direct) - Number(a.direct) || order[a.kind] - order[b.kind] || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  const pkgNotes = [];
  const scripts = (p) => (p && p.scripts && typeof p.scripts === "object" && !Array.isArray(p.scripts) ? p.scripts : {});
  const sNames = [...new Set([...Object.keys(scripts(basePkg)), ...Object.keys(scripts(pkg))])].filter((n) => scripts(basePkg)[n] !== scripts(pkg)[n]);
  if (sNames.length) pkgNotes.push(`package.json scripts changed: ${sNames.map((n) => (/^[A-Za-z0-9:_.-]{1,40}$/.test(n) ? n : "(a script with an unusual name)")).join(", ")}`);
  for (const f of ["overrides", "engines"]) if (JSON.stringify((basePkg || {})[f] ?? null) !== JSON.stringify((pkg || {})[f] ?? null)) pkgNotes.push(`package.json ${f} changed`);
  const count = (k) => items.filter((i) => i.kind === k).length;
  return {
    lines: items.map((i) => i.text), flagged: items.filter((i) => i.flagged).length, pkgNotes,
    // 6d-1b (D1, L4): the added or changed direct packages, by their place in lines, for the registry facts
    directNew: items.flatMap((i, at) => (i.direct && i.kind !== "removed" ? [{ at, name: i.name, version: i.version }] : [])),
    counts: { added: count("added"), removed: count("removed"), changed: count("changed"), installScripts: items.filter((i) => i.installScript).length,
      direct: items.filter((i) => i.direct).length, transitive: items.filter((i) => !i.direct).length },
  };
}
// registryFacts (6d-1b, D1, L4): from a package's registry document (GET https://registry.npmjs.org/<name>), the
// publish date of <version> and the package's creation date, as text for the dependency list; young is true when the
// package was first published less than youngDays ago (a new name is where typosquats live). Dates must be ISO times;
// anything else is "registry facts: unreadable".
export function registryFacts(doc, version, nowMs, youngDays = 90) {
  const t = doc && typeof doc === "object" && doc.time && typeof doc.time === "object" ? doc.time : null;
  const iso = (v) => (typeof v === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$/.test(v) && Number.isFinite(Date.parse(v)) ? v : "");
  const created = t ? iso(t.created) : "", published = t && Object.hasOwn(t, version) ? iso(t[version]) : "";
  if (!created || !published) return { text: "registry facts: unreadable", young: false };
  const days = Math.floor((nowMs - Date.parse(created)) / 86400_000);
  const young = days < youngDays;
  return { text: `published ${published.slice(0, 10)}; package since ${created.slice(0, 10)}${young ? `; NEW PACKAGE: first published ${Math.max(0, days)} day(s) ago` : ""}`, young };
}
// testArgv (V1): the brief's Test row, matched whole, to a fixed argv; null when it is not one of the forms
export function testArgv(cmd) {
  const c = String(cmd ?? "").trim().replace(/[ \t]+/g, " ");
  if (c === "npm test") return ["npm", "test"];
  const m = /^npm run ([a-z][a-z0-9:_-]{0,40})$/.exec(c);
  if (m) return ["npm", "run", m[1]];
  if (c === "npx vitest run") return ["npx", "--no", "vitest", "run"];
  if (c === "npx jest --ci") return ["npx", "--no", "jest", "--ci"];
  if (c === "node --test") return ["node", "--test"];
  return null;
}
// walkModules (Q2, Q3): the tree an install container wrote, read with lstat (a link is never followed). Refused:
// a symlink whose target is absolute or leads outside the folder (the whole chain resolved on paper: each link
// relative to its own folder, every hop inside node_modules), anything but a folder, regular file or symlink, a
// hard-linked file, a setuid or setgid bit, a .bin entry named like a tool of the test image (it would come first on
// PATH in npm test; npm makes .bin links from the tarball's package.json, which can differ from the lockfile's bin);
// more than caps.bytes in all or caps.files entries. Returns { files, bytes } or { err }.
const MAX_HOPS = 40;
const absTarget = (t) => path.isAbsolute(t) || /^[A-Za-z]:|^[\\/]/.test(t) || t.includes("\\");
// linkEnd (L1): where a symlink leads, resolved hop by hop without following anything for real. null: a hop leaves
// root (or a target is absolute); "loop": more than MAX_HOPS links. Otherwise the end path (inside root).
export function linkEnd(root, link) {
  const inRoot = (p) => p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
  let hops = 0;
  const follow = (dir, target) => {
    if (++hops > MAX_HOPS) return "loop";
    if (absTarget(target)) return null;
    let cur = dir; // always a path without links in it, inside root
    for (const part of target.split("/")) {
      if (part === "" || part === ".") continue;
      cur = part === ".." ? path.dirname(cur) : path.join(cur, part);
      if (!inRoot(cur)) return null;
      let st = null;
      try { st = fs.lstatSync(cur); } catch { st = null; }
      if (st && st.isSymbolicLink()) {
        const end = follow(path.dirname(cur), fs.readlinkSync(cur));
        if (end === null || end === "loop") return end;
        cur = end;
      }
    }
    return cur;
  };
  return follow(path.dirname(link), fs.readlinkSync(link));
}
export function walkModules(root, { bytes: maxBytes = 1 << 30, files: maxFiles = 200_000, win = process.platform === "win32" } = {}) {
  let files = 0, bytes = 0;
  const stack = [root];
  const rel = (p) => path.relative(root, p).split(path.sep).join("/").replace(/[^A-Za-z0-9@/._+-]/g, "?").slice(0, 120);
  while (stack.length) {
    const dir = stack.pop();
    let names;
    try { names = fs.readdirSync(dir); } catch { return { err: `node_modules/${rel(dir)} can't be read` }; }
    const isBin = path.basename(dir) === ".bin";
    for (const name of names) {
      const p = path.join(dir, name);
      const st = fs.lstatSync(p);
      if (++files > maxFiles) return { err: `node_modules holds more than ${maxFiles} files` };
      // L2: a .bin entry by a tool's name (node.cmd and the like too)
      if (isBin && TOOL_BINS.includes(name.toLowerCase().replace(/\.(cmd|ps1|bat|exe)$/, ""))) return { err: `node_modules/${rel(p)} is a command named like a tool of the test image: refused` };
      if (st.isSymbolicLink()) {
        const t = fs.readlinkSync(p);
        if (absTarget(t)) return { err: `node_modules/${rel(p)} is a symlink to an absolute path: refused` };
        const end = linkEnd(root, p);
        if (end === "loop") return { err: `node_modules/${rel(p)} is a chain of more than ${MAX_HOPS} symlinks: refused` };
        if (end === null || end === root) return { err: `node_modules/${rel(p)} is a symlink leading outside node_modules: refused` };
        continue;
      }
      if (st.isDirectory()) { stack.push(p); continue; }
      if (!st.isFile()) return { err: `node_modules/${rel(p)} is not a regular file (a FIFO, socket or device): refused` };
      if (st.nlink > 1) return { err: `node_modules/${rel(p)} is a hard-linked file: refused` };
      if (!win && (st.mode & 0o6000)) return { err: `node_modules/${rel(p)} has a setuid or setgid bit: refused` };
      bytes += st.size;
      if (bytes > maxBytes) return { err: `node_modules is larger than ${Math.round(maxBytes / (1 << 20))} MB` };
    }
  }
  return { files, bytes };
}
