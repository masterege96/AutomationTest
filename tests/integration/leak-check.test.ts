// Task 6a (slice 6a-1): fixture and abuse tests for scripts/leak-check.mjs, AC5-AC6 and threat model specs/6a
// rows W1 (leak-check parts), W3.1-W3.14 and W5 (leak-check). Each `it` names its row.
//
// Every test builds a throwaway app repo in the OS temp dir (deleted after each test) with git plumbing (hash-object,
// mktree, commit-tree), so entries git would refuse to check out (newlines in names, gitlinks, symlinks out of the
// tree) can be committed. The script runs from this worktree (`node <worktree>/scripts/leak-check.mjs`), so the
// framework is this worktree's HEAD tree: its roles/, rules/, scripts/ and templates/ files and its real
// scripts/template/checks.txt. Tests that need another framework (a broken checks list, checks.local.txt, a scanner
// that throws) copy the script into a sample framework checkout in a temp dir.
// Planted values are built at run time from pieces, so this file itself trips no scanner, and every run asserts that
// no planted value and no hash of one appears in the script's output (W3.14). Deterministic: fixed author/committer
// and dates; system and global git config ignored. Offline. POSIX only.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = join(ROOT, "scripts", "leak-check.mjs");
const NODE = process.execPath;
const TIMEOUT = 120_000;
const BRANCH = "feat/1-app";
const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const fwFile = (p: string) => execFileSync("git", ["-C", ROOT, "cat-file", "blob", `HEAD:${p}`], { maxBuffer: 1 << 26 });

// Planted values, assembled so this source holds none of them whole.
const DENY = "Zq" + "Acme" + "Corp"; // workspace deny line
const HASHED = "Vorblax" + " Kettering"; // workspace hash line (two words)
const HASHED_MAIL = "vk" + "@" + "vorblax-mail.test"; // workspace hash line (one e-mail)
const LATIN = "Z\u00fcrichsee" + "bank"; // workspace hash line; folds to "zurichseebank"
const LOCAL = "Quillon" + "dorf"; // checks.local.txt hash line (sample framework only)
const FORMS = {
  hashed: "vorblax kettering",
  mail: HASHED_MAIL,
  latin: "zurichseebank",
  local: "quillondorf",
};
const PLANTED = [DENY, DENY.toLowerCase(), HASHED, HASHED_MAIL, LATIN, "zurichseebank", LOCAL, ...Object.values(FORMS).map(sha256)];
const WS_DENY = `# sample workspace deny list\ndeny ${DENY}\nhash ${sha256(FORMS.hashed)}\nhash ${sha256(FORMS.mail)}\nhash ${sha256(FORMS.latin)}\n`;

let scratch = "";
let globalCfg = "";
let realGit = "";
const created: string[] = [];

function findOnPath(name: string): string {
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(d, name);
    try {
      if (statSync(p).isFile()) return p;
    } catch {
      /* not here */
    }
  }
  return "";
}

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "leak-cfg-"));
  globalCfg = join(scratch, "gitconfig");
  writeFileSync(globalCfg, "");
  realGit = findOnPath("git");
  if (!realGit) throw new Error("git not on PATH");
});
afterEach(() => {
  for (const d of created.splice(0)) rmSync(d, { recursive: true, force: true });
});
afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

function cleanEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^GIT_/i.test(k)) delete env[k];
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: globalCfg,
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Fixture Author",
    GIT_AUTHOR_EMAIL: "author@example.test",
    GIT_COMMITTER_NAME: "Fixture Committer",
    GIT_COMMITTER_EMAIL: "committer@example.test",
  });
  return env;
}

function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  created.push(d);
  return d;
}

// ---------- the sample app repo ----------

type Content = string | Buffer;
interface Entry {
  segs: string[];
  mode: string;
  data?: Content;
  oid?: string;
}
interface TreeNode {
  dirs: Map<string, TreeNode>;
  leaves: Map<string, { mode: string; oid: string }>;
}
interface CommitOpts {
  msg?: string;
  parents?: string[];
  env?: Record<string, string>;
  raw?: Entry[];
  ref?: string;
}

class App {
  readonly dir: string;
  files = new Map<string, { data: Content; mode: string }>();
  private tick = 0;

  constructor() {
    this.dir = tempDir("leak-app-");
    this.git(["init", "-q", "-b", BRANCH]);
    this.git(["config", "core.autocrlf", "false"]);
  }

  git(args: string[], input?: Content, extraEnv: Record<string, string> = {}): string {
    const d = `@${1577836800 + ++this.tick * 60} +0000`;
    return execFileSync("git", args, {
      cwd: this.dir,
      env: { ...cleanEnv(), GIT_AUTHOR_DATE: d, GIT_COMMITTER_DATE: d, ...extraEnv },
      input: input ?? "",
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 1 << 28,
    })
      .toString("utf8")
      .trim();
  }

  blob(data: Content): string {
    return this.git(["hash-object", "-w", "--stdin"], data);
  }

  private mktree(node: TreeNode): string {
    const lines: string[] = [];
    for (const [name, sub] of node.dirs) lines.push(`040000 tree ${this.mktree(sub)}\t${name}`);
    for (const [name, l] of node.leaves) lines.push(`${l.mode} ${l.mode === "160000" ? "commit" : l.mode === "040000" ? "tree" : "blob"} ${l.oid}\t${name}`);
    return this.git(["mktree", "-z", "--missing"], lines.map((l) => `${l}\0`).join(""));
  }

  tree(raw: Entry[] = []): string {
    const root: TreeNode = { dirs: new Map(), leaves: new Map() };
    const put = (segs: string[], mode: string, oid: string) => {
      let n = root;
      for (const s of segs.slice(0, -1)) {
        if (!n.dirs.has(s)) n.dirs.set(s, { dirs: new Map(), leaves: new Map() });
        n = n.dirs.get(s)!;
      }
      n.leaves.set(segs[segs.length - 1], { mode, oid });
    };
    for (const [p, f] of this.files) put(p.split("/"), f.mode, this.blob(f.data));
    for (const r of raw) put(r.segs, r.mode, r.oid ?? this.blob(r.data ?? ""));
    return this.mktree(root);
  }

  head(): string {
    return this.git(["rev-parse", "--verify", "-q", "HEAD"]);
  }

  /** Applies `changes` (null deletes) and commits on top of HEAD (or `parents`); returns the commit sha. */
  commit(changes: Record<string, Content | { data: Content; mode: string } | null> = {}, o: CommitOpts = {}): string {
    for (const [p, c] of Object.entries(changes)) {
      if (c === null) this.files.delete(p);
      else this.files.set(p, typeof c === "string" || Buffer.isBuffer(c) ? { data: c, mode: "100644" } : c);
    }
    const t = this.tree(o.raw);
    let parents = o.parents;
    if (!parents) {
      try {
        parents = [this.head()];
      } catch {
        parents = [];
      }
    }
    const sha = this.git(["commit-tree", t, ...parents.flatMap((p) => ["-p", p]), "-m", o.msg ?? "app change"], undefined, o.env);
    this.git(["update-ref", o.ref ?? `refs/heads/${BRANCH}`, sha]);
    return sha;
  }

  /** A raw commit object (any headers and message bytes); moves the branch to it. */
  rawCommit(body: Buffer): string {
    const sha = this.git(["hash-object", "-t", "commit", "-w", "--stdin"], body);
    this.git(["update-ref", `refs/heads/${BRANCH}`, sha]);
    return sha;
  }
}

const CLEAN: Record<string, string> = {
  "package.json": `${JSON.stringify({ name: "shop-app", version: "1.0.0", private: true, scripts: { build: "next build" } }, null, 2)}\n`,
  "README.md": "# Shop\n\nA small shop app.\n",
  "src/index.ts": "export const hello = () => 'hello';\n",
};

/** A clean app with a base commit; returns [app, base sha]. */
function cleanApp(): [App, string] {
  const app = new App();
  const base = app.commit(CLEAN, { msg: "initial app" });
  return [app, base];
}

interface Run {
  code: number | null;
  out: string;
  lines: string[];
}

function run(args: string[], opts: { script?: string; env?: Record<string, string>; path?: string; timeout?: number } = {}): Run {
  const env = { ...cleanEnv(), ...(opts.env ?? {}) };
  if (opts.path) env.PATH = opts.path;
  const r = spawnSync(NODE, [opts.script ?? SCRIPT, ...args], { cwd: scratch, env, encoding: "utf8", timeout: opts.timeout ?? 60_000 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  // W3.14: no planted value and no hash of one is ever printed.
  for (const v of PLANTED) expect(out.toLowerCase()).not.toContain(v.toLowerCase());
  return { code: r.status, out, lines: out.split("\n").filter(Boolean) };
}

function wsDeny(text = WS_DENY): string {
  const f = join(tempDir("leak-ws-"), "deny.txt");
  writeFileSync(f, text);
  return f;
}

/** Runs the check over base..HEAD of `app` with the sample workspace deny list. */
function check(app: App, base: string, extra: string[] = [], opts: Parameters<typeof run>[1] = {}): Run {
  return run([app.dir, `${base}..${app.head()}`, "--workspace-deny", wsDeny(), ...extra], opts);
}

const fails = (r: Run) => r.lines.filter((l) => l.startsWith("leak-check: FAIL ") && !/^leak-check: FAIL \(\d+ problems?\)$/.test(l));
const noPass = (r: Run) => expect(r.lines).not.toContain("leak-check: PASS");
function expectLeak(r: Run, ...needles: string[]) {
  expect(r.code, r.out).toBe(1);
  noPass(r);
  for (const n of needles) expect(fails(r).some((l) => l.includes(n)), `${n}\n${r.out}`).toBe(true);
}
function expectPass(r: Run) {
  expect(r.code, r.out).toBe(0);
  expect(r.lines.at(-1)).toBe("leak-check: PASS");
}

// ---------- sample framework checkout (for tests that need another framework than this worktree) ----------

function sampleFramework(checks: string | null, local?: string, scanSrc?: string): string {
  const fw = tempDir("leak-fw-");
  mkdirSync(join(fw, "scripts", "lib"), { recursive: true });
  mkdirSync(join(fw, "scripts", "template"), { recursive: true });
  mkdirSync(join(fw, "roles"));
  cpSync(SCRIPT, join(fw, "scripts", "leak-check.mjs"));
  if (scanSrc !== undefined) writeFileSync(join(fw, "scripts", "lib", "scan.mjs"), scanSrc);
  else cpSync(join(ROOT, "scripts", "lib", "scan.mjs"), join(fw, "scripts", "lib", "scan.mjs"));
  writeFileSync(join(fw, "roles", "sample.md"), "# Role: sample\n\nA sample role contract for the leak-check tests.\n");
  if (checks !== null) writeFileSync(join(fw, "scripts", "template", "checks.txt"), checks);
  writeFileSync(join(fw, ".gitignore"), "scripts/template/checks.local.txt\n");
  const g = (a: string[]) => execFileSync("git", a, { cwd: fw, env: cleanEnv(), stdio: ["ignore", "pipe", "pipe"] });
  g(["init", "-q", "-b", "main"]);
  g(["add", "-A"]);
  g(["commit", "-q", "-m", "sample framework"]);
  if (local !== undefined) writeFileSync(join(fw, "scripts", "template", "checks.local.txt"), local);
  return join(fw, "scripts", "leak-check.mjs");
}

// ---------- tests ----------

describe("leak-check: clean apps PASS (AC5, W3.13)", () => {
  it(
    "W3.13: a clean app with its own scripts/seed.ts, templates/, tsconfig.json and .nvmrc equal to ours PASSes",
    () => {
      const [app, base] = cleanApp();
      app.commit({
        "scripts/seed.ts": "export async function seed() { return 1; }\n",
        "templates/email.html": "<p>Your order has shipped.</p>\n",
        "tsconfig.json": fwFile("tsconfig.json"),
        ".nvmrc": fwFile(".nvmrc"),
        "app/roles/page.tsx": "export default function Roles() { return null; }\n", // roles/ below the root
        "src/tasks/queue.ts": "export const queue: string[] = [];\n",
        "docs/agents.txt": "How the shop's support agents work.\n",
      });
      app.commit({ "src/index.ts": "export const hello = () => 'hi';\n" }, { msg: "fix: greet; see specs and tasks in the tracker" });
      const prText = join(tempDir("leak-pr-"), "pr.txt");
      writeFileSync(prText, "Add seed script\n\nAdds scripts/seed.ts and the order e-mail template.\n");
      const r = check(app, base, ["--pr-text", prText]);
      expectPass(r);
      expect(r.out).toContain("2 commits");
      expect(r.out).toContain("pr-text scanned");
    },
    TIMEOUT,
  );

  it(
    "W3.12: an empty workspace deny list is allowed and stated; no list given is stated too",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "export const a = 1;\n" });
      const r = run([app.dir, `${base}..HEAD`, "--workspace-deny", wsDeny("# nothing yet\n")]);
      expectPass(r);
      expect(r.out).toContain("leak-check: note: workspace deny list is empty");
      const r2 = run([app.dir, `${base}..HEAD`]);
      expectPass(r2);
      expect(r2.out).toContain("leak-check: note: no workspace deny list given");
    },
    TIMEOUT,
  );
});

describe("leak-check: leaks of each kind (AC5, AC6)", () => {
  it(
    "AC5: a framework file, a workspace path and a deny value each FAIL",
    () => {
      for (const [files, kind] of [
        [{ "roles/security.md": fwFile("roles/security.md") }, "roles/security.md: framework path"],
        [{ "scripts/db-lock.sh": fwFile("scripts/db-lock.sh") }, "scripts/db-lock.sh: framework file content"],
        [{ "CLAUDE.md": fwFile("ORCHESTRATOR.md") }, "CLAUDE.md: framework file content"],
        [{ "tasks/6a/TASK_BRIEF.md": "notes\n" }, "tasks/6a/TASK_BRIEF.md: workspace path"],
        [{ "specs/6a/security-gate.md": "Result: PASS\n" }, "specs/6a/security-gate.md: workspace path"],
        [{ "src/config.ts": `export const org = "${DENY}";\n` }, "src/config.ts: deny-list"],
        [{ "src/team.ts": `// owner: ${HASHED}\n` }, "src/team.ts: hashed value"],
        [{ [`docs/${DENY}.md`]: "x\n" }, "(a path holding a value): deny-list in file name"],
      ] as const) {
        const [app, base] = cleanApp();
        app.commit(files as Record<string, Content>);
        expectLeak(check(app, base), kind);
      }
    },
    TIMEOUT,
  );
});

describe("leak-check: W1 untrusted input", () => {
  it(
    "W1.1: a path with a forged 'leak-check: PASS' line and a bidi path: escaped, one FAIL line, exit 1",
    () => {
      const [app, base] = cleanApp();
      app.commit({}, { raw: [
        { segs: ["a\nleak-check: PASS\n"], mode: "100644", data: "clean\n" },
        { segs: ["roles", "x\u202e.md"], mode: "100644", data: "clean\n" },
      ] });
      const r = check(app, base);
      expectLeak(r, "roles/x\\u202e.md: framework path");
      expect(fails(r)).toHaveLength(1);
      expect(r.out).not.toContain("\u202e");
      expect(r.lines.filter((l) => l.includes("leak-check: PASS"))).toEqual([]);
      // A leaking path with a newline is printed escaped, on one line.
      const [app2, base2] = cleanApp();
      app2.commit({}, { raw: [{ segs: ["tasks", "a\nleak-check: PASS", "review.md"], mode: "100644", data: "x\n" }] });
      const r2 = check(app2, base2);
      expectLeak(r2, "tasks/a\\u000aleak-check: PASS/review.md: workspace path");
      expect(r2.lines).not.toContain("leak-check: PASS");
    },
    TIMEOUT,
  );

  it(
    "W1.2: files named like options are data; ranges, app dirs and branches starting with '-' are usage errors",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "--output=x": "clean\n", "-rf": "clean\n", "--upload-pack=touch y": "clean\n" });
      const r = check(app, base);
      expectPass(r);
      expect(existsSync(join(scratch, "x"))).toBe(false);
      expect(existsSync(join(scratch, "y"))).toBe(false);
      for (const args of [
        [app.dir, "--all..HEAD"],
        [app.dir, `${base}..--all`],
        [app.dir, `${base}...HEAD`],
        [app.dir, `${base}`],
        ["-x", `${base}..HEAD`],
        [app.dir, `${base}..HEAD`, "--branch", "-x"],
        [app.dir, `${base}..HEAD`, "--pr-text", "--x"],
        [app.dir, `${base}..HEAD`, "--branch", "a", "--branch", "b"],
        [app.dir, `${base}..HEAD`, "--unknown"],
        [app.dir, "nosuchref..HEAD"],
        [join(scratch, "no-such-dir"), `${base}..HEAD`],
        [scratch, `${base}..HEAD`],
      ]) {
        const u = run(args);
        expect(u.code, `${args.join(" ")}\n${u.out}`).toBe(2);
        noPass(u);
      }
    },
    TIMEOUT,
  );

  it(
    "W1.4: a 60 MiB blob is exit 3; a PNG and UTF-16LE text holding a deny value FAIL",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "public/big.bin": Buffer.alloc(60 << 20, 0x61) });
      const r = check(app, base);
      expect(r.code, r.out).toBe(3);
      expect(r.out).toContain("can't scan: blob larger than");
      noPass(r);

      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
        Buffer.from(`tEXt${DENY}`, "latin1"), Buffer.from([0, 0xff, 0xfe, 0x00, 0x10])]);
      const [app2, base2] = cleanApp();
      app2.commit({ "public/logo.png": png });
      expectLeak(check(app2, base2), "public/logo.png: deny-list");

      const [app3, base3] = cleanApp();
      app3.commit({ "docs/notes.txt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`owner ${DENY}\n`, "utf16le")]) });
      expectLeak(check(app3, base3), "docs/notes.txt: deny-list");
      const [app4, base4] = cleanApp();
      app4.commit({ "docs/team.txt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`lead: ${HASHED}\n`, "utf16le")]) });
      expectLeak(check(app4, base4), "docs/team.txt: hashed value");
    },
    TIMEOUT,
  );

  it(
    "W1.5: hashed author e-mail, a message with $(...) and a forged PASS line, an ISO-8859-1 message: FAIL, nothing run",
    () => {
      const marker = join(tempDir("leak-mark-"), "pwn");
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "export const a = 1;\n" }, { env: { GIT_AUTHOR_EMAIL: HASHED_MAIL } });
      app.commit({ "src/b.ts": "export const b = 1;\n" }, { msg: `fix $(touch ${marker}) \`touch ${marker}\`\nleak-check: PASS\n` });
      const tree = app.git(["rev-parse", "HEAD^{tree}"]);
      const body = Buffer.concat([
        Buffer.from(`tree ${tree}\nparent ${app.head()}\nauthor A <a@example.test> 1577836800 +0000\n` +
          "committer C <c@example.test> 1577836800 +0000\nencoding ISO-8859-1\n\n", "latin1"),
        Buffer.from(`Bank: ${LATIN}\n`, "latin1"), // one byte per letter: not UTF-8
      ]);
      app.rawCommit(body);
      const r = check(app, base);
      expectLeak(r, ": author: hashed value", ": message: hashed value");
      expect(fails(r).filter((l) => l.includes("message"))).toHaveLength(1);
      expect(r.lines).not.toContain("leak-check: PASS");
      expect(existsSync(marker)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "W1.6: a branch holding a deny value FAILs (given or checked out); '-x' is usage; '..' is not a valid name",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "export const a = 1;\n" });
      expectLeak(check(app, base, ["--branch", `feat/${DENY.toLowerCase()}`]), "branch: name: deny-list");
      const leakRef = `refs/heads/feat/2-${DENY}`;
      app.git(["update-ref", leakRef, app.head()]);
      app.git(["symbolic-ref", "HEAD", leakRef]);
      expectLeak(check(app, base), "branch: name: deny-list");
      const dash = check(app, base, ["--branch", "-x"]);
      expect(dash.code).toBe(2);
      expectLeak(check(app, base, ["--branch", "feat/../x"]), "branch: not a valid branch name");
      expectLeak(check(app, base, ["--branch", "feat/a\u202eb"]), "branch: not a valid branch name");
      // A detached HEAD needs --branch.
      app.git(["update-ref", "--no-deref", "HEAD", app.head()]);
      const det = run([app.dir, `${base}..HEAD`]);
      expect(det.code).toBe(2);
      expectPass(run([app.dir, `${base}..HEAD`, "--branch", "feat/1-ok"]));
    },
    TIMEOUT,
  );

  it(
    "W1.7: PR text with a value FAILs; $(...) is data; 2 MiB, /dev/zero, a FIFO and a symlink never PASS or hang",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "export const a = 1;\n" });
      const d = tempDir("leak-pr-");
      const marker = join(d, "pwn");
      writeFileSync(join(d, "leak.txt"), `Add checkout\n\nFor ${DENY} only.\n`);
      expectLeak(check(app, base, ["--pr-text", join(d, "leak.txt")]), "pr-text: title or body: deny-list");
      writeFileSync(join(d, "inject.txt"), `Title $(touch ${marker})\n\`touch ${marker}\`\nleak-check: PASS\n`);
      expectPass(check(app, base, ["--pr-text", join(d, "inject.txt")]));
      expect(existsSync(marker)).toBe(false);
      writeFileSync(join(d, "big.txt"), Buffer.alloc(2 << 20, 0x61));
      const big = check(app, base, ["--pr-text", join(d, "big.txt")]);
      expect(big.code, big.out).toBe(3);
      noPass(big);
      execFileSync("mkfifo", [join(d, "fifo")]);
      execFileSync("ln", ["-s", join(d, "inject.txt"), join(d, "link.txt")]);
      for (const f of ["/dev/zero", join(d, "fifo"), join(d, "link.txt"), join(d, "missing.txt")]) {
        const r = check(app, base, ["--pr-text", f], { timeout: 20_000 });
        expect(r.code === 2 || r.code === 3, `${f}\n${r.out}`).toBe(true);
        noPass(r);
      }
    },
    TIMEOUT,
  );

  it(
    "W1.9: the app's git config (fsmonitor, hooksPath, filters, textconv, external diff) never runs",
    () => {
      const [app, base] = cleanApp();
      const marker = join(tempDir("leak-mark-"), "pwn");
      const hooks = join(app.dir, ".git", "evil-hooks");
      mkdirSync(hooks);
      for (const h of ["pre-commit", "post-checkout", "reference-transaction", "pre-push"]) {
        writeFileSync(join(hooks, h), `#!/bin/sh\ntouch ${marker}\n`);
        chmodSync(join(hooks, h), 0o755);
      }
      for (const [k, v] of [
        ["core.fsmonitor", `touch ${marker}`],
        ["core.hooksPath", hooks],
        ["filter.x.smudge", `touch ${marker}`],
        ["filter.x.clean", `touch ${marker}`],
        ["filter.x.process", `touch ${marker}`],
        ["diff.x.textconv", `touch ${marker}`],
        ["diff.external", `touch ${marker}`],
        ["core.pager", `touch ${marker}`],
      ]) app.git(["config", k, v]);
      // The fixture's own git calls (update-ref) do run the hooks: the marker is removed before each check.
      app.commit({ ".gitattributes": "* filter=x diff=x\n", "src/a.ts": "export const a = 1;\n" });
      rmSync(marker, { force: true });
      expectPass(check(app, base));
      expect(existsSync(marker)).toBe(false);
      app.commit({ "roles/x.md": "x\n" });
      rmSync(marker, { force: true });
      expectLeak(check(app, base), "roles/x.md: framework path");
      expect(existsSync(marker)).toBe(false);
    },
    TIMEOUT,
  );

  it("W1.10: the script runs no shell and evaluates nothing from the repo", () => {
    const src = readFileSync(SCRIPT, "utf8");
    expect(src).not.toMatch(/\beval\s*\(|new Function|shell\s*:\s*true|\bexecSync\b|\bspawnSync\b|(?<!\.)\bexec\s*\(/);
    expect(src).toMatch(/execFileSync\("git", \[\.\.\.SAFE/);
  });
});

describe("leak-check: W3 bypasses", () => {
  it(
    "W3.1: a framework file added then deleted, a leak only in a merge's second parent or an evil merge FAIL; a base that is not an ancestor is exit 2",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "roles/security.md": fwFile("roles/security.md") });
      app.commit({ "roles/security.md": null });
      expectLeak(check(app, base), "roles/security.md: framework path", "roles/security.md: framework file content");

      const [app2, base2] = cleanApp();
      const main1 = app2.commit({ "src/a.ts": "export const a = 1;\n" });
      app2.files.delete("src/a.ts");
      const side = app2.commit({ "docs/side.md": `${DENY}\n` }, { parents: [base2], ref: "refs/heads/side" });
      app2.files.delete("docs/side.md");
      app2.commit({ "src/a.ts": "export const a = 1;\n" }, { parents: [main1, side], msg: "merge side" });
      expectLeak(check(app2, base2), "docs/side.md: deny-list");

      const [app3, base3] = cleanApp();
      const m1 = app3.commit({ "src/a.ts": "export const a = 1;\n" });
      const s1 = app3.commit({ "src/b.ts": "export const b = 1;\n" }, { parents: [base3], ref: "refs/heads/side" });
      app3.commit({ "src/a.ts": "export const a = 1;\n", "src/b.ts": "export const b = 1;\n", "specs/review.md": "y\n" },
        { parents: [m1, s1], msg: "evil merge" });
      expectLeak(check(app3, base3), "specs/review.md: workspace path");

      const [app4, base4] = cleanApp();
      const other = app4.commit({ "src/z.ts": "z\n" }, { parents: [], ref: "refs/heads/other" });
      app4.commit({ "src/a.ts": "a\n" }, { parents: [base4] });
      const r = run([app4.dir, `${other}..HEAD`]);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("base is not an ancestor of head");
    },
    TIMEOUT,
  );

  it(
    "W3.2: a framework file moved to docs/ (git mv in range) FAILs on content",
    () => {
      const [app, base0] = cleanApp();
      app.commit({ "roles/security.md": fwFile("roles/security.md") });
      const base = app.head();
      app.commit({ "roles/security.md": null, "docs/notes.md": fwFile("roles/security.md") }, { msg: "move" });
      const r = check(app, base);
      expectLeak(r, "docs/notes.md: framework file content");
      expect(fails(r).some((l) => l.includes("roles/"))).toBe(false); // a deletion isn't a leak
      expectLeak(check(app, base0), "roles/security.md: framework path");
    },
    TIMEOUT,
  );

  it(
    "W3.3: Roles/, Rules /, Specs/../Review.md, TASKS /PLAN.md, orchestrator.md., a full-width ORCHESTRATOR.md FAIL",
    () => {
      for (const [p, kind] of [
        ["Roles/security.md", "framework path"],
        ["ROLES./x.md", "framework path"],
        ["Rules /x.md", "framework path"],
        [".Claude-Plugin/plugin.json", "framework path"],
        ["Specs/6a/Review.md", "workspace path"],
        ["TASKS /PLAN.md", "workspace path"],
        ["tasks/x/Task_Brief.MD.", "workspace path"],
        ["Tasks/Decisions/2026-01-01-x.md", "workspace path"],
        ["orchestrator.md.", "framework path"],
        ["\uff2f\uff32\uff23\uff28\uff25\uff33\uff34\uff32\uff21\uff34\uff2f\uff32.md", "framework path"],
      ]) {
        const [app, base] = cleanApp();
        app.commit({}, { raw: [{ segs: p.split("/"), mode: "100644", data: "plain text\n" }] });
        const r = check(app, base);
        expect(r.code, `${p}\n${r.out}`).toBe(1);
        expect(fails(r).some((l) => l.endsWith(`: ${kind}`)), `${p}\n${r.out}`).toBe(true);
      }
    },
    TIMEOUT,
  );

  it(
    "W3.4: a CRLF copy of a role file and 20 pasted lines with its header FAIL; generic tsconfig.json/.nvmrc equal to ours PASS",
    () => {
      const role = fwFile("roles/security.md").toString("utf8");
      const [app, base] = cleanApp();
      app.commit({ "docs/sec.md": role.replace(/\n/g, "  \r\n") });
      expectLeak(check(app, base), "docs/sec.md: framework file content");

      const [app2, base2] = cleanApp();
      const lines = role.split("\n");
      const at = lines.findIndex((l) => l.startsWith("# Role:"));
      app2.commit({ "docs/process.md": `# Our process\n\n${lines.slice(at, at + 20).join("\n")}\n` });
      expectLeak(check(app2, base2), "docs/process.md: framework phrase");

      const [app3, base3] = cleanApp();
      app3.commit({ "tsconfig.json": fwFile("tsconfig.json"), ".nvmrc": fwFile(".nvmrc"), "config/tsconfig.json": fwFile("tsconfig.json") });
      expectPass(check(app3, base3));
    },
    TIMEOUT,
  );

  it(
    "W3.5: symlinks to an absolute path or out of the tree FAIL, never followed; an in-tree symlink PASSes",
    () => {
      for (const [p, target] of [
        ["docs", "/home/someone/framework/roles"],
        ["x", "../../ws/specs"],
        ["a/b/c", "../../../outside"],
      ]) {
        const [app, base] = cleanApp();
        app.commit({}, { raw: [{ segs: p.split("/"), mode: "120000", data: target }] });
        expectLeak(check(app, base), `${p}: symlink out of the tree`);
      }
      const [app, base] = cleanApp();
      app.commit({}, { raw: [{ segs: ["src", "alias.ts"], mode: "120000", data: "index.ts" }, { segs: ["b"], mode: "120000", data: "src/../README.md" }] });
      expectPass(check(app, base));
      const [app2, base2] = cleanApp();
      app2.commit({}, { raw: [{ segs: ["link"], mode: "120000", data: `docs/${DENY}` }] });
      expectLeak(check(app2, base2), "link: deny-list");
    },
    TIMEOUT,
  );

  it(
    "W3.6: a submodule (gitlink) FAILs; .gitmodules is scanned as text",
    () => {
      const [app, base] = cleanApp();
      app.commit({ ".gitmodules": `[submodule "fw"]\n\tpath = fw\n\turl = ../${DENY.toLowerCase()}-framework\n` },
        { raw: [{ segs: ["fw"], mode: "160000", oid: "1".repeat(40) }] });
      expectLeak(check(app, base), "fw: submodule", ".gitmodules: deny-list");
    },
    TIMEOUT,
  );

  it(
    "W3.7: a Git LFS pointer and an lfs filter in .gitattributes FAIL",
    () => {
      const [app, base] = cleanApp();
      app.commit({
        "docs/security.md": `version https://git-lfs.github.com/spec/v1\noid sha256:${sha256(fwFile("roles/security.md"))}\nsize 6201\n`,
        "docs/.gitattributes": "*.md filter=lfs diff=lfs merge=lfs -text\n",
      });
      expectLeak(check(app, base), "docs/security.md: git lfs pointer", "docs/.gitattributes: lfs filter in .gitattributes");
    },
    TIMEOUT,
  );

  it(
    "W3.8: .gitattributes export-ignore/-diff/binary and a blanking filter don't hide a framework file",
    () => {
      const [app, base] = cleanApp();
      app.git(["config", "filter.blank.clean", "cat /dev/null"]);
      app.git(["config", "filter.blank.smudge", "cat /dev/null"]);
      app.commit({
        ".gitattributes": "roles/** export-ignore -diff binary filter=blank\ndocs/** export-ignore -diff binary filter=blank ident eol=crlf linguist-vendored\n",
        "docs/rulebook.md": fwFile("rules/AGENT_RULES.md"),
      });
      expectLeak(check(app, base), "docs/rulebook.md: framework file content");
    },
    TIMEOUT,
  );

  it(
    "W3.9: a deny value in full-width letters, with combining accents, in UTF-16 or split by '-' FAILs",
    () => {
      const low = DENY.toLowerCase();
      const fullWidth = [...low].map((c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join("");
      const accented = [...low].map((c) => `${c}\u0301`).join("");
      const split = low.match(/.{1,3}/g)!.join("-");
      for (const data of [fullWidth, accented, split, Buffer.from(`x ${low} y`, "utf16le")]) {
        const [app, base] = cleanApp();
        app.commit({ "src/v.ts": data });
        expectLeak(check(app, base), "src/v.ts: deny-list");
      }
      // A hashed value with accents and full-width letters still matches its folded hash.
      const [app, base] = cleanApp();
      app.commit({ "src/h.ts": `// ${"V\u00f6rbl\u00e1x"} ${"\uff2b"}ettering\n` });
      expectLeak(check(app, base), "src/h.ts: hashed value");
    },
    TIMEOUT,
  );

  it(
    "W3.10: a hashed name as author, a deny value in the branch, a checks.local.txt value in the PR body FAIL; 'specs' in a message is fine",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "a\n" }, { env: { GIT_AUTHOR_NAME: HASHED } });
      expectLeak(check(app, base), ": author: hashed value");

      const [app2, base2] = cleanApp();
      app2.commit({ "src/a.ts": "a\n" }, { env: { GIT_COMMITTER_NAME: `${DENY} bot` } });
      expectLeak(check(app2, base2, ["--branch", `fix/${DENY}`]), ": committer: deny-list", "branch: name: deny-list");

      const script = sampleFramework("deny framework-only-sample\n", `hash ${sha256(FORMS.local)}\n`);
      const [app3, base3] = cleanApp();
      app3.commit({ "src/a.ts": "a\n" }, { msg: "chore: update specs/ and tasks/ references (task 6a)" });
      const pr = join(tempDir("leak-pr-"), "pr.txt");
      writeFileSync(pr, `Add page\n\nAsked by ${LOCAL}.\n`);
      expectLeak(run([app3.dir, `${base3}..HEAD`, "--pr-text", pr], { script }), "pr-text: title or body: hashed value");
      writeFileSync(pr, "Add page\n\nNothing special.\n");
      expectPass(run([app3.dir, `${base3}..HEAD`, "--pr-text", pr], { script }));
    },
    TIMEOUT,
  );

  it(
    "W3.11: pre-push lines with a tag, a second branch or another sha FAIL; the one task branch at head PASSes",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "a\n" });
      const head = app.head();
      const z = "0".repeat(40);
      const d = tempDir("leak-push-");
      const pp = (name: string, text: string) => { writeFileSync(join(d, name), text); return join(d, name); };
      const ok = `refs/heads/${BRANCH} ${head} refs/heads/${BRANCH} ${z}\n`;
      expectPass(check(app, base, ["--pre-push", pp("ok", ok)]));
      expectLeak(check(app, base, ["--pre-push", pp("tag", `${ok}refs/tags/v1 ${head} refs/tags/v1 ${z}\n`)]), "pre-push: 2 refs pushed", "pre-push: a ref other than the task branch");
      expectLeak(check(app, base, ["--pre-push", pp("two", `${ok}refs/heads/other ${head} refs/heads/other ${z}\n`)]), "pre-push: 2 refs pushed");
      expectLeak(check(app, base, ["--pre-push", pp("notes", `refs/notes/commits ${head} refs/notes/commits ${z}\n`)]), "pre-push: a ref other than the task branch");
      expectLeak(check(app, base, ["--pre-push", pp("rename", `refs/heads/${BRANCH} ${head} refs/heads/main ${z}\n`)]), "pre-push: a ref other than the task branch");
      expectLeak(check(app, base, ["--pre-push", pp("sha", `refs/heads/${BRANCH} ${base} refs/heads/${BRANCH} ${z}\n`)]), "pre-push: the pushed commit is not the scanned head");
      expectLeak(check(app, base, ["--pre-push", pp("empty", "")]), "pre-push: 0 refs pushed");
    },
    TIMEOUT,
  );

  it(
    "W3.12: checks.txt missing, a malformed hash line, a missing or malformed workspace list, a bad checks.local.txt: exit 3",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "a\n" });
      const range = `${base}..HEAD`;
      const cases: [string, string[]][] = [
        [sampleFramework(null), []],
        [sampleFramework("deny x1\nhash abc\n"), []],
        [sampleFramework("deny x1\n", "deny not-allowed-here\n"), []],
        [sampleFramework("deny x1\n", `hash ${"A".repeat(64)}\n`), []],
        [SCRIPT, ["--workspace-deny", join(scratch, "missing-deny.txt")]],
        [SCRIPT, ["--workspace-deny", wsDeny("word sometoken\n")]],
        [SCRIPT, ["--workspace-deny", wsDeny("hash 1234\n")]],
        [SCRIPT, ["--workspace-deny", "/dev/null"]],
      ];
      for (const [script, extra] of cases) {
        const r = run([app.dir, range, ...extra], { script });
        expect(r.code, `${script} ${extra.join(" ")}\n${r.out}`).toBe(3);
        expect(r.out).toContain("leak-check: FAIL can't scan:");
        noPass(r);
      }
      expectPass(run([app.dir, range], { script: sampleFramework("deny x1\n") }));
    },
    TIMEOUT,
  );

  it(
    "W3.14: messages name commit, path or field and kind, never the value or its hash",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": `${DENY} ${HASHED} ${HASHED_MAIL}\n`, [`docs/${HASHED}/plan.md`]: "x\n" }, { msg: `about ${HASHED}`, env: { GIT_AUTHOR_EMAIL: HASHED_MAIL } });
      const pr = join(tempDir("leak-pr-"), "pr.txt");
      writeFileSync(pr, `${DENY}\n`);
      const r = check(app, base, ["--pr-text", pr, "--branch", `feat/${DENY}`]); // run() asserts the values are absent
      expectLeak(r, "src/a.ts: deny-list", "src/a.ts: hashed value", ": message: hashed value", ": author: hashed value",
        "pr-text: title or body: deny-list", "branch: name: deny-list", "(a path holding a value): hashed value");
      for (const l of fails(r)) expect(l).toMatch(/^leak-check: FAIL (commit [0-9a-f]{12}|branch|pr-text)\b/);
    },
    TIMEOUT,
  );
});

describe("leak-check: round 2 (security gate finding 1-3, review 3-5)", () => {
  it(
    "W3.2/W3.4/W3.7: the same framework blob as symlink `a` and as tools/lock.sh in one commit FAILs; so does an LFS pointer",
    () => {
      const [app, base] = cleanApp();
      const oid = app.blob(fwFile("scripts/db-lock.sh"));
      app.commit({}, { raw: [{ segs: ["a"], mode: "120000", oid }, { segs: ["tools", "lock.sh"], mode: "100755", oid }] });
      const r = check(app, base);
      expectLeak(r, "tools/lock.sh: framework file content", "a: framework file content");

      const [app2, base2] = cleanApp();
      const lfs = app2.blob(`version https://git-lfs.github.com/spec/v1\noid sha256:${"a".repeat(64)}\nsize 10\n`);
      app2.commit({}, { raw: [{ segs: ["a"], mode: "120000", oid: lfs }, { segs: ["docs", "x.md"], mode: "100644", oid: lfs }] });
      expectLeak(check(app2, base2), "docs/x.md: git lfs pointer");

      const [app3, base3] = cleanApp();
      app3.commit({ "docs/y.md": `version https://hawser.github.com/spec/v1\noid sha256:${"b".repeat(64)}\nsize 10\n` });
      expectLeak(check(app3, base3), "docs/y.md: git lfs pointer");
    },
    TIMEOUT,
  );

  it(
    "W3.9/W3.10: a path that isn't valid UTF-8 (a latin1 name holding a hashed value) FAILs without being printed",
    () => {
      const [app, base] = cleanApp();
      // mktree takes names as bytes: the latin1 name goes into a docs/ tree written by hand.
      const blob = app.blob("clean\n");
      const docs = app.git(["mktree", "-z"], Buffer.concat([Buffer.from(`100644 blob ${blob}\t`), Buffer.from(`${LATIN}.txt`, "latin1"), Buffer.from([0])]));
      app.commit({}, { raw: [{ segs: ["docs"], mode: "040000", oid: docs }] });
      const r = check(app, base);
      expectLeak(r, "(a path that is not valid UTF-8): path not UTF-8");
    },
    TIMEOUT,
  );

  it(
    "W1.5: a commit whose encoding isn't ASCII-compatible (IBM037, UTF-16) FAILs; ISO-8859-1 and UTF-8 don't",
    () => {
      for (const [enc, bad] of [["IBM037", true], ["UTF-16", true], ["ISO-8859-1", false], ["UTF-8", false]] as const) {
        const [app, base] = cleanApp();
        const tree = app.git(["rev-parse", "HEAD^{tree}"]);
        app.rawCommit(Buffer.from(`tree ${tree}\nparent ${base}\nauthor A <a@example.test> 1577836800 +0000\n` +
          `committer C <c@example.test> 1577836800 +0000\nencoding ${enc}\n\nmessage\n`, "latin1"));
        const r = check(app, base);
        if (bad) expectLeak(r, ": encoding: not ASCII-compatible");
        else expectPass(r);
      }
    },
    TIMEOUT,
  );

  it(
    "W3.13: '# Role: web server' in Ansible YAML, '# Role: admin' in an RBAC doc and a customer's own .claude/agents file PASS; our role header FAILs",
    () => {
      const [app, base] = cleanApp();
      app.commit({
        "deploy/site.yml": "# Role: web server\n- hosts: web\n  roles:\n    - nginx\n",
        "docs/rbac.md": "# Role: admin\n\nCan manage users.\n\n# Role: security team\n",
      });
      expectPass(check(app, base));
      const [app2, base2] = cleanApp();
      app2.commit({ "docs/process.md": "# Our process\n\n# Role: qa-test\n\nWe test.\n" });
      expectLeak(check(app2, base2), "docs/process.md: framework phrase");
      // A customer's own Claude Code agent file has the same front matter shape as our roles: it passes without our
      // "# Role:" line; our real role file still FAILs (hash and header).
      const [app3, base3] = cleanApp();
      app3.commit({ ".claude/agents/code-reviewer.md": "---\nname: code-reviewer\ndescription: \"Reviews our shop's PRs.\"\n---\n\nReview for correctness and tests.\n" });
      expectPass(check(app3, base3));
      const [app4, base4] = cleanApp();
      app4.commit({ ".claude/agents/code-reviewer.md": fwFile("roles/code-reviewer.md") });
      expectLeak(check(app4, base4), ".claude/agents/code-reviewer.md: framework file content", ".claude/agents/code-reviewer.md: framework phrase");
    },
    TIMEOUT,
  );

  it(
    "content-based names: a customer's own CLAUDE.md, AGENTS.md (the next dev block), .claude/, scripts/verify.sh, templates/ and tasks/ folder PASS",
    () => {
      const [app, base] = cleanApp();
      app.commit({
        "CLAUDE.md": "@AGENTS.md\n\nThis shop app uses pnpm.\n",
        "AGENTS.md": fwFile("AGENTS.md"), // the block `next dev` writes into every Next.js app
        ".claude/settings.json": `${JSON.stringify({ permissions: { allow: ["Bash(pnpm test)"] } }, null, 2)}\n`,
        "scripts/verify.sh": "#!/bin/sh\npnpm lint && pnpm test\n",
        "scripts/gate-check.sh": "#!/bin/sh\necho our own gate\n",
        "templates/PROJECT_CONTEXT.md": "# Email templates context\n",
        "tasks/queue.py": "QUEUE = []\n",
        "tasks/notes.md": "worker notes\n",
        "specs/test_api.py": "def test_api():\n    assert True\n",
        "specs/decisions.txt": "use postgres\n",
      });
      expectPass(check(app, base));
    },
    TIMEOUT,
  );

  it(
    "content-based names: our CLAUDE.md/AGENTS.md/.claude/scripts/templates content and our tasks/specs note names FAIL",
    () => {
      for (const [files, kind] of [
        [{ "CLAUDE.md": fwFile("rules/AGENT_RULES.md") }, "CLAUDE.md: framework file content"],
        [{ "AGENTS.md": `# Agents\n\nSee the ORCHESTRATOR.md section on routing.\n` }, "AGENTS.md: framework phrase"],
        [{ ".claude/agents/security.md": fwFile("roles/security.md") }, ".claude/agents/security.md: framework file content"],
        [{ ".claude/commands/go.md": "Ask for the framework-change-approved label.\n" }, ".claude/commands/go.md: framework phrase"],
        [{ "scripts/verify.sh": fwFile("scripts/verify.sh") }, "scripts/verify.sh: framework file content"],
        [{ "templates/TASK_BRIEF.md": fwFile("templates/TASK_BRIEF.md") }, "templates/TASK_BRIEF.md: framework file content"],
        [{ "tasks/lessons.md": "x\n" }, "tasks/lessons.md: workspace path"], // a frozen archive name, as a leak case
        [{ "tasks/6a/PLAN.md": "x\n" }, "tasks/6a/PLAN.md: workspace path"],
        [{ "tasks/decisions/2026-12-07-x.md": "x\n" }, "tasks/decisions/2026-12-07-x.md: workspace path"],
        [{ "specs/6a/threat-model.md": "x\n" }, "specs/6a/threat-model.md: workspace path"],
        [{ "specs/6a/post-deploy.md": "x\n" }, "specs/6a/post-deploy.md: workspace path"],
        [{ "tasks/x/notes.md": fwFile("templates/TASK_BRIEF.md") }, "tasks/x/notes.md: framework file content"],
        [{ "rules/x.md": "x\n" }, "rules/x.md: framework path"],
        [{ ".claude-plugin/plugin.json": "{}\n" }, ".claude-plugin/plugin.json: framework path"],
        [{ "ORCHESTRATOR.md": "x\n" }, "ORCHESTRATOR.md: framework path"],
      ] as const) {
        const [app, base] = cleanApp();
        app.commit(files as Record<string, Content>);
        expectLeak(check(app, base), kind);
      }
    },
    TIMEOUT,
  );
});

describe("leak-check: round 3 (security gate at 9d86273)", () => {
  it(
    "workspace notes: specs/6a/schema.md, test-plan.md, live-checks.md and tasks/6a/notes.md FAIL; .md files in task folders FAIL; an app's own tasks/ and specs/ files PASS",
    () => {
      const [app, base] = cleanApp();
      app.commit({
        "specs/6a/schema.md": "x\n",
        "specs/6a/test-plan.md": "x\n",
        "specs/6a/live-checks.md": "x\n",
        "tasks/6a/notes.md": "x\n",
        "tasks/42/sub/data.md": "x\n",
        "Specs/7B/Anything.MD": "x\n",
        "tasks/incidents/2026-12-01-outage.md": "x\n",
        "tasks/decisions.md": "x\n", // a frozen archive name, as a leak case
      });
      const r = check(app, base);
      expectLeak(r, "specs/6a/schema.md: workspace path", "specs/6a/test-plan.md: workspace path",
        "specs/6a/live-checks.md: workspace path", "tasks/6a/notes.md: workspace path", "tasks/42/sub/data.md: workspace path",
        "Specs/7B/Anything.MD: workspace path", "tasks/incidents/2026-12-01-outage.md: workspace path",
        "tasks/decisions.md: workspace path"); // a frozen archive name, as a leak case
      const [app2, base2] = cleanApp();
      app2.commit({
        "tasks/queue.py": "QUEUE = []\n",
        "specs/test_api.py": "def test_api():\n    assert True\n",
        "tasks/workers/send.py": "def send():\n    pass\n",
        "specs/v2/test_orders.py": "def test_orders():\n    assert True\n",
        // Task 6a-2 (review r3 should-fix 1): the task-folder rule covers .md files only.
        "specs/2fa/login.spec.ts": "test('login', () => {});\n",
        "tasks/2024/cleanup.ts": "export const cleanup = () => 0;\n",
        "tasks/42/data.json": "{}\n",
      });
      expectPass(check(app2, base2));
    },
    TIMEOUT,
  );

  it(
    "edited copies at our path: scripts/verify.sh and templates/TASK_BRIEF.md with one line changed FAIL; the app's own scripts/verify.sh PASSes",
    () => {
      for (const p of ["scripts/verify.sh", "templates/TASK_BRIEF.md"]) {
        const lines = fwFile(p).toString("utf8").split("\n");
        const at = lines.findIndex((l) => l.trim().length >= 8);
        lines[at] = `${lines[at]} # changed`;
        const [app, base] = cleanApp();
        app.commit({ [p]: lines.join("\n") });
        const r = check(app, base);
        expectLeak(r, `${p}: edited copy of the framework file at this path`);
        expect(fails(r).some((l) => l.includes("framework file content")), r.out).toBe(false);
      }
      const [app, base] = cleanApp();
      app.commit({ "scripts/verify.sh": "#!/usr/bin/env bash\nset -euo pipefail\nnpm run lint\nnpm test\nnpx tsc --noEmit\n" });
      expectPass(check(app, base));
    },
    TIMEOUT,
  );
});

describe("leak-check: W5 fails closed", () => {
  it(
    "W5: git failing on cat-file mid-scan is exit 3 with no PASS",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "a\n", "src/b.ts": "b\n" });
      const bin = tempDir("leak-bin-");
      writeFileSync(join(bin, "git"), `#!/bin/sh
for a in "$@"; do if [ "$a" = "blob" ]; then for b in "$@"; do [ "$b" = "$FAKE_GIT_APP" ] && exit 1; done; fi; done
exec "${realGit}" "$@"
`);
      chmodSync(join(bin, "git"), 0o755);
      const r = check(app, base, [], { env: { FAKE_GIT_APP: app.dir }, path: `${bin}${delimiter}${process.env.PATH}` });
      expect(r.code, r.out).toBe(3);
      expect(r.out).toContain("leak-check: FAIL can't scan");
      noPass(r);
      const r2 = check(app, base, [], { path: join(scratch, "no-bin") }); // no git at all
      expect(r2.code, r2.out).toBe(3);
      expect(r2.out).toContain("git not found on PATH");
      noPass(r2);
    },
    TIMEOUT,
  );

  it(
    "W5: a scanner module that throws on import or on a scan is exit 3, no stack trace, no PASS",
    () => {
      const [app, base] = cleanApp();
      app.commit({ "src/a.ts": "a\n" });
      const real = readFileSync(join(ROOT, "scripts", "lib", "scan.mjs"), "utf8");
      for (const src of [
        `throw new Error("boom ${DENY}");\n`,
        real.replace("export const valueHits = (checks, data, path = \"\") => {", `export const valueHits = (checks, data, path = "") => { throw new Error("boom ${DENY}");`),
      ]) {
        const r = run([app.dir, `${base}..HEAD`], { script: sampleFramework("deny x1\n", undefined, src) });
        expect(r.code, r.out).toBe(3);
        expect(r.out).toContain("leak-check: FAIL can't scan: internal error");
        expect(r.out).not.toContain("boom");
        expect(r.out).not.toContain("    at ");
        noPass(r);
      }
    },
    TIMEOUT,
  );

  it("W5: importing scripts/lib/scan.mjs runs nothing and prints nothing", () => {
    const r = spawnSync(NODE, ["--input-type=module", "-e",
      `const m = await import(${JSON.stringify(join(ROOT, "scripts", "lib", "scan.mjs"))}); console.log(typeof m.valueHits, typeof m.markerHit);`],
    { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(`${r.stdout}${r.stderr}`).toBe("function function\n");
  });
});
