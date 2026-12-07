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
      const d = norm(rest.join(""));
      if (d) checks.deny.push(d); else fail(`${name} line ${i + 1}: deny (no letters or digits)`);
    } else if (denyHashOnly) fail(`${name} line ${i + 1}: not a deny or hash line`);
    else if (kind in checks && kind !== "deny" && rest.length >= 1) checks[kind].add(kind === "binary" ? rest.join(" ") : rest[0].toLowerCase());
    else fail(`${name} line ${i + 1}: ${kind}`);
  });

// Deny and hash values in one text (a file's bytes plus its path, or a commit message, ...). Returns the kinds hit.
export const valueHits = (checks, data, path = "") => {
  const hits = [];
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
  const latin = buf.toString("latin1");
  if (checks.deny.some((d) => norm(latin).includes(d))) hits.push("deny-list");
  if (path && checks.deny.some((d) => norm(path).includes(d))) hits.push("deny-list in file name");
  if (checks.hash.size) {
    const raw = fold(`${isUtf8(buf) ? buf.toString("utf8") : latin}\n${path}`);
    const words = raw.match(WORD) ?? [];
    const cands = new Set(raw.match(EMAIL_RE) ?? []);
    for (const m of raw.match(HOST_RE) ?? []) {
      const labels = m.split(".");
      for (let i = 0; i <= labels.length - 2; i++) cands.add(labels.slice(i).join(".")); // the host and each parent domain
    }
    for (let i = 0; i < words.length; i++) {
      cands.add(words[i]);
      if (i + 1 < words.length) cands.add(`${words[i]} ${words[i + 1]}`);
      if (i + 2 < words.length) cands.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
    }
    for (const t of cands) if (checks.hash.has(sha256(t))) { hits.push("hashed value"); break; }
  }
  return hits;
};
