// scan.mjs: the value checks shared by export-template.mjs (task 4i) and leak-check.mjs (task 6a).
// Pure functions: no file or git access, no process exit. Messages name a path, line and kind, never a value.
import { createHash } from "node:crypto";
import { isUtf8 } from "node:buffer";

export const sha256 = (s) => createHash("sha256").update(s).digest("hex");
// Every printed line has its control, line-separator and bidi characters escaped (\uXXXX), so a file name can't
// forge an output line or a terminal escape.
export const esc = (s) => String(s).replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
  (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
// Hashed values. Both the value and the scanned text go through fold(): NFKD, then upper and lower case (full case
// folding, so "ß" is "ss"), then combining marks dropped, then NFC. So "İlker", "ilker", "ILKER" and an NFD "İlker"
// all match, and accents are ignored ("José" matches "jose"). A value that is wholly one e-mail, one host or one
// word is hashed as it is; anything else is split on non-letters and non-digits into 1-3 words joined by one space
// ("Jean-Luc" -> "jean luc"). A hashed host also matches every subdomain of it.
export const WORD = /[\p{L}\p{N}]+/gu;
export const fold = (s) => s.normalize("NFKD").toUpperCase().toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").normalize("NFC");
export const EMAIL_RE = /[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/g;
export const HOST_RE = /(?:[a-z0-9-]+\.)+[a-z]{2,}/g;
const isWhole = (re, v) => new RegExp(`^(?:${re.source})$`, "u").test(v);
// The form a value is hashed in; throws an Error whose message is safe to print (it never holds the value).
export const hashForm = (input) => {
  const v = fold(input.trim());
  if (!v) throw new Error("--hash: no value on stdin");
  if (isWhole(EMAIL_RE, v) || isWhole(HOST_RE, v) || /^[\p{L}\p{N}]+$/u.test(v)) return v;
  if (v.includes("://") || v.includes("/")) throw new Error("--hash: a URL or path never matches; hash its host name (or each name in it) on its own");
  if (v.includes("@")) throw new Error("--hash: not one e-mail address; hash the whole address on its own");
  const words = v.match(WORD) ?? [];
  if (!words.length) throw new Error("--hash: no letters or digits in the value");
  if (words.length > 3) throw new Error("--hash: at most 3 words (one hash line per name or part)");
  return words.join(" ");
};

export const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const emptyChecks = () => ({ deny: [], word: new Set(), owner: new Set(), host: new Set(), hash: new Set(), binary: new Set() });
// Adds one checks file's lines to `checks`. A hash line is exactly "hash" and 64 lowercase hex characters (task
// 4ie): anything else would never match and silently check nothing. hashOnly files may hold hash lines only;
// denyHashOnly files may hold deny and hash lines only (a workspace's own list, task 6a).
export const parseChecks = (checks, text, name, fail, { hashOnly = false, denyHashOnly = false } = {}) =>
  text.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const [kind, ...rest] = line.split(/\s+/);
    if (kind === "hash") {
      if (rest.length === 1 && /^[0-9a-f]{64}$/.test(rest[0])) checks.hash.add(rest[0]);
      else fail(`${name} line ${i + 1}: hash (not 64 lowercase hex characters)`);
    } else if (hashOnly) fail(`${name} line ${i + 1}: not a hash line`); // its word could be a value: never printed
    else if (kind === "deny" && rest.length) {
      // Kept in two forms: a-z0-9 only (as task 4i), and folded first (task 6a: "Zürich" also as "zurich").
      const ds = [...new Set([norm(rest.join("")), norm(fold(rest.join("")))])].filter(Boolean);
      if (ds.length) checks.deny.push(...ds); else fail(`${name} line ${i + 1}: deny (no letters or digits)`);
    } else if (denyHashOnly) fail(`${name} line ${i + 1}: not a deny or hash line`);
    else if (kind in checks && kind !== "deny" && rest.length >= 1) checks[kind].add(kind === "binary" ? rest.join(" ") : rest[0].toLowerCase());
    else fail(`${name} line ${i + 1}: ${kind}`);
  });

// The text views of some bytes: UTF-8 (latin1 when not valid UTF-8), plus UTF-16 little and big endian when a BOM is
// present or the bytes hold a NUL (task 6a, threat model W1.4, W3.9).
export const textViews = (buf) => {
  const views = [isUtf8(buf) ? buf.toString("utf8") : buf.toString("latin1")];
  const bom = buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff));
  if (bom || buf.includes(0)) {
    const even = buf.subarray(0, buf.length & ~1);
    const swapped = Buffer.from(even).swap16();
    views.push(even.toString("utf16le"), swapped.toString("utf16le"));
  }
  return views;
};

// Deny and hash values in one text (a file's bytes plus its path, or a commit message, ...). Returns the kinds hit.
// Deny values are matched on the a-z0-9 form of the latin1 view and of each folded text view.
// Task 6a made the export (export-template.mjs) stricter than task 4i's, never looser; each is pinned in
// export-template.test.ts ("6a stricter scan"): (a) a deny value is also kept folded, so "Zürich" matches "zurich";
// (b) UTF-16 views of bytes with a BOM or a NUL, and the folded file name, are scanned for deny and hash values;
// (c) a deny line with no letters or digits fails the checks list (4i pushed an empty value that matched every file);
// (d) for one file, "hashed value" is reported before the file name's shape findings, so FAIL lines may come in
// another order than 4i's.
export const valueHits = (checks, data, path = "") => {
  const hits = [];
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
  const views = textViews(buf);
  if (checks.deny.length) {
    const flat = [norm(buf.toString("latin1")), ...views.map((v) => norm(fold(v)))];
    if (checks.deny.some((d) => flat.some((f) => f.includes(d)))) hits.push("deny-list");
    if (path && checks.deny.some((d) => norm(path).includes(d) || norm(fold(path)).includes(d))) hits.push("deny-list in file name");
  }
  if (checks.hash.size) {
    const cands = new Set();
    for (const view of views) {
      const raw = fold(`${view}\n${path}`);
      const words = raw.match(WORD) ?? [];
      for (const m of raw.match(EMAIL_RE) ?? []) cands.add(m);
      for (const m of raw.match(HOST_RE) ?? []) {
        const labels = m.split(".");
        for (let i = 0; i <= labels.length - 2; i++) cands.add(labels.slice(i).join(".")); // the host and each parent domain
      }
      for (let i = 0; i < words.length; i++) {
        cands.add(words[i]);
        if (i + 1 < words.length) cands.add(`${words[i]} ${words[i + 1]}`);
        if (i + 2 < words.length) cands.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
      }
    }
    for (const t of cands) if (checks.hash.has(sha256(t))) { hits.push("hashed value"); break; }
  }
  return hits;
};

// Framework-only phrases (task 6a, threat model W3.4 (b)): a partial or edited copy of a rule or orchestrator file
// still holds one of them. Matched on the folded text views, so case and Unicode forms don't matter. The role header
// is not here: "# Role: admin" is ordinary text; leak-check adds roleHeader() for the framework's own role names.
export const MARKERS = [
  /framework-change-approved/,
  /orchestrator\.md section/,
  /every agent reads this file before doing anything/,
];
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A role contract's header: "# Role: <name>" alone on its line. Front matter alone ("name: <role>" then
// "description:") is not enough: Claude Code agent files in customer apps use the same shape.
export const roleHeader = (names) => {
  const alt = names.map((n) => reEsc(fold(n))).join("|");
  return new RegExp(`(?:^|\\n)#[ \\t]*role:[ \\t]*(?:${alt})[ \\t]*\\r?(?:\\n|$)`);
};
export const markerHit = (data, extra = []) => {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
  const res = [...MARKERS, ...extra];
  return textViews(buf).some((v) => { const f = fold(v); return res.some((re) => re.test(f)); });
};
