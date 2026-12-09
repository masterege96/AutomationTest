// Task 6a, AC2 (threat model W1.8): scripts/new-workspace.sh makes a local workspace repo from the framework's
// committed templates/workspace skeleton, with nothing created on GitHub and nothing left behind on refusal.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { BASH, ROOT, posix, tempDir, temps } from "./bootstrap-fixture";

const SCRIPT = posix(join(ROOT, "scripts", "new-workspace.sh"));
const IDENT = {
  GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com",
};
function run(cwd: string, args: string[], env: Record<string, string> = IDENT) {
  const r = spawnSync(BASH, [SCRIPT, ...args], {
    cwd, encoding: "utf8", timeout: 60_000,
    env: { PATH: process.env.PATH ?? "", HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", ...env } as unknown as NodeJS.ProcessEnv,
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const git = (cwd: string, ...a: string[]) =>
  spawnSync("git", a, { cwd, encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: cwd } as unknown as NodeJS.ProcessEnv }).stdout.trim();

afterAll(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

describe("new-workspace.sh", () => {
  it("makes ws-<customer> with one commit on main, WORKSPACE exact, every placeholder filled", () => {
    const dir = tempDir("nws-");
    const r = run(dir, ["acme", "acme-inc/shop-app"]);
    expect(r.code, r.out).toBe(0);
    const ws = join(dir, "ws-acme");
    expect(readFileSync(join(ws, "WORKSPACE"), "utf8")).toBe("customer: acme\napp: acme-inc/shop-app\n");
    expect(readFileSync(join(ws, "PROJECT_CONTEXT.md"), "utf8")).toContain("- **App repo:** acme-inc/shop-app");
    for (const f of ["README.md", "deny.txt", "tasks/README.md", "tasks/decisions/README.md", "specs/README.md"]) {
      expect(existsSync(join(ws, f)), f).toBe(true);
    }
    expect(git(ws, "grep", "-c", "{{")).toBe("");
    expect(git(ws, "rev-list", "--count", "main")).toBe("1");
    expect(git(ws, "status", "--porcelain")).toBe("");
    expect(git(ws, "remote")).toBe(""); // nothing on GitHub, no remote
    expect(r.out).toContain("create the private repo ws-acme on GitHub");
  });

  it("takes a target dir", () => {
    const dir = tempDir("nws-");
    const r = run(dir, ["acme", "acme-inc/shop", "my-ws"]);
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(join(dir, "my-ws", "WORKSPACE"), "utf8")).toContain("customer: acme\n");
  });

  const bad: [string, string[]][] = [
    ["customer ../x", ["../x", "a/b"]],
    ["customer -rf", ["-rf", "a/b"]],
    ["customer with a space", ["a b", "a/b"]],
    ["customer with a newline", ["a\nb", "a/b"]],
    ["customer upper case", ["Acme", "a/b"]],
    ["customer 40 characters", ["a".repeat(40), "a/b"]],
    ["app owner/../repo", ["acme", "owner/../repo"]],
    ["app without owner", ["acme", "repo"]],
    ["app repo ..", ["acme", "owner/.."]],
    ["app with a $(...)", ["acme", "owner/$(touch pwn)"]],
    ["app with a #", ["acme", "owner/a#b"]],
    ["app owner starting with -", ["acme", "-x/repo"]],
    ["app owner ending with -", ["acme", "x-/repo"]],
    ["app owner with --", ["acme", "a--b/repo"]],
    ["app repo ending with .", ["acme", "owner/b."]],
    ["app repo only dots", ["acme", "owner/..."]],
    ["app repo ending in .git", ["acme", "owner/repo.git"]],
    ["target starting with -", ["acme", "a/b", "-x"]],
    ["one argument", ["acme"]],
    ["four arguments", ["acme", "a/b", "c", "d"]],
  ];
  for (const [name, args] of bad) {
    it(`refuses ${name}: exit 2, nothing created`, () => {
      const dir = tempDir("nws-");
      const r = run(dir, args);
      expect(r.code, r.out).toBe(2);
      expect(readdirSync(dir)).toEqual([]);
    });
  }

  it("refuses an existing target and leaves it untouched", () => {
    const dir = tempDir("nws-");
    mkdirSync(join(dir, "ws-acme"));
    const r = run(dir, ["acme", "a/b"]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("target already exists");
    expect(readdirSync(join(dir, "ws-acme"))).toEqual([]);
  });

  it("refuses a target whose parent is a symlink", () => {
    const dir = tempDir("nws-");
    mkdirSync(join(dir, "real"));
    symlinkSync(join(dir, "real"), join(dir, "link"));
    const r = run(dir, ["acme", "a/b", "link/ws"]);
    expect(r.code).toBe(2);
    expect(readdirSync(join(dir, "real"))).toEqual([]);
  });

  it("refuses a target with a symlink further up (link/sub/ws)", () => {
    const dir = tempDir("nws-");
    mkdirSync(join(dir, "real", "sub"), { recursive: true });
    symlinkSync(join(dir, "real"), join(dir, "link"));
    const r = run(dir, ["acme", "a/b", "link/sub/ws"]);
    expect(r.code).toBe(2);
    expect(readdirSync(join(dir, "real", "sub"))).toEqual([]);
  });

  it("a symlinked folder above the current one (macOS /tmp) is fine for a relative target", () => {
    const dir = tempDir("nws-");
    mkdirSync(join(dir, "real"));
    symlinkSync(join(dir, "real"), join(dir, "link"));
    const r = run(join(dir, "link"), ["acme", "a/b"]);
    expect(r.code, r.out).toBe(0);
    expect(existsSync(join(dir, "real", "ws-acme", "WORKSPACE"))).toBe(true);
  });

  it("an inherited GIT_DIR can't point it at another repo (run from a hook or rebase -x)", () => {
    const dir = tempDir("nws-");
    const other = join(dir, "other");
    mkdirSync(other);
    git(other, "init", "-q");
    const r = run(dir, ["acme", "a/b"], { ...IDENT, GIT_DIR: join(other, ".git"), GIT_WORK_TREE: other });
    expect(r.code, r.out).toBe(0);
    expect(git(join(dir, "ws-acme"), "rev-list", "--count", "main")).toBe("1");
    expect(git(other, "rev-list", "--all", "--count")).toBe("0"); // nothing committed there
  });

  it("works where git prints a Windows path for the top folder (Git for Windows says C:/..., Git Bash's pwd /c/...)", () => {
    const dir = tempDir("nws-");
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    writeFileSync(join(bin, "git"),
      `#!/bin/sh\ncase " $* " in *" rev-parse --show-toplevel "*) echo "C:/Users/someone/ws-acme"; exit 0 ;; esac\nexec "${real}" "$@"\n`);
    chmodSync(join(bin, "git"), 0o755);
    const r = run(dir, ["acme", "a/b"], { ...IDENT, PATH: `${bin}:${process.env.PATH ?? ""}` });
    expect(r.code, r.out).toBe(0);
    expect(git(join(dir, "ws-acme"), "rev-list", "--count", "main")).toBe("1");
  });

  it("a failure after the folder exists leaves nothing behind (exit 1)", () => {
    const dir = tempDir("nws-");
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "tar"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(bin, "tar"), 0o755);
    const r = run(join(dir), ["acme", "a/b"], { ...IDENT, PATH: `${bin}:${process.env.PATH ?? ""}` });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toMatch(/failed at line \d+; nothing left behind/);
    expect(existsSync(join(dir, "ws-acme"))).toBe(false);
  });

  it("refuses a skeleton holding a non-regular file (a symlink) and creates nothing", () => {
    const dir = tempDir("nws-");
    const fw = join(dir, "fw");
    mkdirSync(join(fw, "scripts"), { recursive: true });
    mkdirSync(join(fw, "templates", "workspace"), { recursive: true });
    writeFileSync(join(fw, "scripts", "new-workspace.sh"), readFileSync(SCRIPT));
    writeFileSync(join(fw, "templates", "workspace", "WORKSPACE"), "customer: {{CUSTOMER}}\napp: {{APP_REPO}}\n");
    symlinkSync("/etc/passwd", join(fw, "templates", "workspace", "link"));
    git(fw, "init", "-q");
    spawnSync("git", ["add", "-A"], { cwd: fw });
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x"], { cwd: fw });
    const r = spawnSync(BASH, [posix(join(fw, "scripts", "new-workspace.sh")), "acme", "a/b"], {
      cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH ?? "", HOME: dir, ...IDENT } as unknown as NodeJS.ProcessEnv,
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(1);
    expect(r.stderr).toContain("non-regular file");
    expect(existsSync(join(dir, "ws-acme"))).toBe(false);
  });

  it("without a git identity: exit 1, nothing left behind", () => {
    const dir = tempDir("nws-");
    const r = run(dir, ["acme", "a/b"], { GIT_CONFIG_GLOBAL: "/dev/null", EMAIL: "" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("git has no user.name");
    expect(existsSync(join(dir, "ws-acme"))).toBe(false);
  });
});
