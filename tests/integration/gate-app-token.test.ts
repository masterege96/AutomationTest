// Task 6b: `scripts/gate-app.sh token push <owner>/<repo>` (AC3, AC5) and the rows of specs/6b/threat-model.md that
// concern installation tokens, the key's readers and GitHub's answers: T1-T5, T8, K3 (readers), K4, K5, K6, U1-U4,
// V1-V3. Each `it` starts with its row. Fixture: gate-app-fixture.ts (fake GitHub on 127.0.0.1, fake gh, throwaway key).
import { spawnSync } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ID, deletes, freshState, MARK, PEM_LINE, REPO, REPO_ID, repo, run, SECRET_MARKS, setup, tokenPosts, type Run, type State,
} from "./gate-app-fixture";

const TIMEOUT = 60_000;
const push = (s: State = freshState(), extra: Record<string, string | undefined> = {}, o = {}) => run(setup(s, o), "gate-app.sh", ["token", "push", REPO], extra);
const tokenLine = (r: Run) => r.stdout.trim();
// a failed run: exit 1, nothing on stdout, no secret anywhere in the output
function failedClean(r: Run, code = 1) {
  expect(r.code, r.out).toBe(code);
  expect(r.stdout).toBe("");
  expect(SECRET_MARKS(r)).toEqual([]);
}

describe.concurrent("gate-app.sh token push", { timeout: TIMEOUT }, () => {
  it("AC3: prints exactly one push token on stdout, scoped to the repo; messages go to stderr", async () => {
    const r = await push();
    expect(r.code, r.out).toBe(0);
    expect(r.stdout).toMatch(/^ghs_[A-Za-z0-9]+\n$/);
    expect(r.stderr).not.toContain("ghs_");
    const t = r.state.tokens[tokenLine(r)];
    expect(t.perms).toEqual({ contents: "write", pull_requests: "write", metadata: "read" });
    expect(t.repos).toEqual([REPO]);
    expect(t.revoked).toBe(false);
    expect(r.calls.some((c) => c.gh)).toBe(false);
  });

  it("T1: the token request names exactly one repo id and exactly the push permissions", async () => {
    const r = await push();
    expect(tokenPosts(r).map((c) => c.body)).toEqual([{ repository_ids: [REPO_ID], permissions: { contents: "write", pull_requests: "write" } }]);
  });

  it("T2: an answer with a second repo, checks or statuses write, all repositories, no repositories or another token shape -> exit 1, revoked", async () => {
    const patches: Record<string, unknown>[] = [
      { repositories: [{ id: REPO_ID, full_name: REPO }, { id: 5, full_name: "owner/other" }] },
      { permissions: { contents: "write", pull_requests: "write", checks: "write", metadata: "read" } },
      { permissions: { contents: "write", pull_requests: "write", statuses: "write" } },
      { repository_selection: "all" },
      { repositories: null },
      { token: "ghp_" + "x".repeat(36) },
    ];
    for (const p of patches) {
      const r = await push(freshState({ tokenPatch: { push: p } }));
      failedClean(r);
      expect(r.out).toContain("not what was asked");
      expect(deletes(r)).toHaveLength(1); // even a token of another shape goes back to GitHub only, to be revoked
    }
  });

  it("T3: expires_at missing, in the past or two hours ahead -> exit 1, revoked", async () => {
    const iso = (ms: number) => new Date(Date.now() + ms).toISOString().replace(/\.\d+Z$/, "Z");
    for (const e of [null, iso(-60_000), iso(7_200_000)]) {
      const r = await push(freshState({ tokenPatch: { push: { expires_at: e } } }));
      failedClean(r);
      expect(r.out).toMatch(/expires_at/);
      expect(deletes(r)).toHaveLength(1);
    }
  });

  it("T4: stdout a terminal -> exit 2 and no token minted; normal run: one ghs_ line on stdout, none on stderr", async () => {
    const fx = setup(freshState());
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], {}, (cmd) => ["script", "-qec", cmd.map((a) => `'${a}'`).join(" "), "/dev/null"]);
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("stdout is a terminal");
    expect(tokenPosts(r)).toEqual([]);
    const ok = await run(fx, "gate-app.sh", ["token", "push", REPO]);
    expect(ok.stdout.split("\n").filter(Boolean)).toHaveLength(1);
    expect(ok.stderr).not.toContain("ghs_");
  });

  it("T5: there is no `token gate` (exit 2, no token request); `token` accepts only push", async () => {
    for (const kind of ["gate", "read", "list"]) {
      const r = await run(setup(freshState()), "gate-app.sh", ["token", kind, REPO]);
      expect(r.code, r.out).toBe(2);
      expect(tokenPosts(r)).toEqual([]);
    }
  });

  it("T8: key missing with GH_TOKEN set -> exit 1, the fake gh is never called, no token", async () => {
    const r = await push(freshState(), { GH_TOKEN: "marker-gh-token" }, { key: false });
    failedClean(r);
    expect(r.out).toContain("no key file");
    expect(r.calls.filter((c) => c.gh)).toEqual([]);
    expect(tokenPosts(r)).toEqual([]);
  });

  it("K3: a reader refuses a key with mode 644 or 640, and says the POSIX check ran (icacls is Windows-only)", async () => {
    for (const mode of [0o644, 0o640]) {
      const r = await push(freshState(), {}, { mode });
      failedClean(r);
      expect(r.out).toContain(`mode is ${mode.toString(8)}, not 600`);
      expect(tokenPosts(r)).toEqual([]);
    }
    const ok = await push();
    expect(ok.out).toContain("key file: mode 600, yours (POSIX check; icacls is used on Windows only)");
  });

  it("K3: on Windows (OSTYPE msys) a reader runs icacls: Everyone:(R) or an icacls failure -> FAIL; user, SYSTEM, Administrators -> PASS", async () => {
    const fx = setup(freshState());
    const icacls = (out: string, code: number) => {
      writeFileSync(join(fx.bin, "icacls"), `#!/usr/bin/env bash\nprintf '%s' '${out.replace(/'/g, "'\\''")}' | sed "s|KEY|$1|"\nexit ${code}\n`);
      chmodSync(join(fx.bin, "icacls"), 0o755);
    };
    const tail = "\nSuccessfully processed 1 files; Failed processing 0 files\n";
    const win = { OSTYPE: "msys", USERNAME: "tester" };
    icacls(`KEY DESKTOP-1\\tester:(F)\n    Everyone:(R)${tail}`, 0);
    let r = await run(fx, "gate-app.sh", ["token", "push", REPO], win);
    failedClean(r);
    expect(r.out).toContain("can be read by Everyone");
    icacls("Access is denied.\n", 1);
    r = await run(fx, "gate-app.sh", ["token", "push", REPO], win);
    failedClean(r);
    icacls(`KEY DESKTOP-1\\tester:(F)\n    NT AUTHORITY\\SYSTEM:(F)\n    BUILTIN\\Administrators:(F)${tail}`, 0);
    r = await run(fx, "gate-app.sh", ["token", "push", REPO], win);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("key file: only you can read it (icacls)");
  });

  it("K3: on Windows with no icacls on PATH -> FAIL (fail closed)", async () => {
    const fx = setup(freshState());
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], { OSTYPE: "msys", USERNAME: "tester", PATH: `${fx.bin}:/usr/bin:/bin:${process.execPath.replace(/\/node$/, "")}` });
    failedClean(r);
    expect(r.out).toContain("icacls is not available");
  });

  it("K4: under bash -x, `token push` exits 2 before anything is read or asked", async () => {
    const r = await run(setup(freshState()), "gate-app.sh", ["token", "push", REPO], {}, (cmd) => [cmd[0], "-x", ...cmd.slice(1)]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("refusing to run with xtrace");
    expect(r.calls).toEqual([]);
  });

  it("K5: no PEM line, JWT or token in any child's argv or environment; GATE_APP_KEY_FILE reaches no child", async () => {
    const fx = setup(freshState());
    const log = join(fx.tmp, "k5.log");
    const wrap = join(fx.tmp, "wrap");
    spawnSync("mkdir", [wrap]);
    for (const tool of ["node", "curl", "git"]) {
      const real = tool === "node" ? process.execPath : spawnSync("bash", ["-c", `command -v ${tool} || echo /bin/false`], { encoding: "utf8" }).stdout.trim();
      writeFileSync(join(wrap, tool), `#!/usr/bin/env bash\n{ printf 'ARGV ${tool}'; printf ' %q' "$@"; printf '\\n'; env | sed 's/^/ENV /'; } >> '${log}'\nexec '${real}' "$@"\n`);
      chmodSync(join(wrap, tool), 0o755);
    }
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], { PATH: `${wrap}:${fx.bin}:${process.env.PATH}`, GATE_APP_KEY_FILE: fx.key });
    expect(r.code, r.out).toBe(0);
    const seen = (await import("node:fs")).readFileSync(log, "utf8");
    expect(seen).toContain("ARGV node");
    expect(seen).not.toContain(PEM_LINE);
    expect(seen).not.toContain("BEGIN RSA PRIVATE KEY");
    expect(seen).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
    expect(seen).not.toContain("ghs_");
    expect(seen).not.toContain("GATE_APP_KEY_FILE");
  });

  it("K6: /app answering another id, another owner or an Organization owner -> exit 1, no token minted", async () => {
    for (const app of [{ id: 778, slug: "x", owner: { login: "owner", type: "User" } }, { id: APP_ID, slug: "x", owner: { login: "other", type: "User" } },
      { id: APP_ID, slug: "x", owner: { login: "owner", type: "Organization" } }]) {
      const s = freshState();
      s.routes["GET /app"] = { status: 200, body: app };
      const r = await push(s);
      failedClean(r);
      expect(tokenPosts(r)).toEqual([]);
    }
  });

  it("U1: answers with a shell string as full_name, a non-number id, or control and bidi characters -> FAIL, nothing run, output escaped", async () => {
    const s1 = freshState({ tokenPatch: { push: { repositories: [{ id: REPO_ID, full_name: "a/b; touch /tmp/pwn-6b" }] } } });
    const s2 = freshState(); s2.routes["GET /app"] = { body: { id: "1 OR 1", slug: "x", owner: { login: "owner", type: "User" } } };
    const s3 = freshState(); s3.routes["GET /repos/owner/erp/installation"] = { body: { id: 55, app_id: APP_ID, account: { login: "own\ner‮" }, repository_selection: "selected" } };
    for (const s of [s1, s2, s3]) {
      const r = await push(s);
      failedClean(r);
      expect(r.out).not.toMatch(/[‮]/);
    }
    expect(spawnSync("test", ["-e", "/tmp/pwn-6b"]).status).toBe(1);
  });

  it("U2: the recorded repo id no longer matches the repo (re-created under the same name) -> FAIL, no stdout", async () => {
    const s = freshState(); s.repos[REPO] = repo(REPO, { id: 9555 });
    const r = await push(s);
    failedClean(r);
  });

  it("U3: HTTP 500, {}, truncated JSON, a 403 rate limit and a hang past the timeout -> exit 1", async () => {
    const cases: State["routes"][string][] = [
      { status: 500, body: {} }, { status: 200, body: {} }, { status: 200, raw: '{"id": 77' },
      { status: 403, body: {}, headers: { "x-ratelimit-remaining": "0" } }, { hang: true },
    ];
    for (const c of cases) {
      const s = freshState(); s.routes["GET /app"] = c;
      const t0 = Date.now();
      const r = await push(s, { GATE_API_TIMEOUT: "2" });
      failedClean(r);
      expect(tokenPosts(r)).toEqual([]);
      if (c.hang) { expect(r.out).toContain("no answer within 2 s"); expect(Date.now() - t0).toBeLessThan(20_000); }
      if (c.headers) expect(r.out).toContain("rate limit");
    }
  });

  it("U4: GATE_GITHUB_API other than http://127.0.0.1:<port> -> exit 2 before the key is read", async () => {
    for (const v of ["https://evil.test", "http://10.0.0.1:80", "http://localhost.evil.test", "http://127.0.0.1:80/x", ""]) {
      const fx = setup(freshState(), { key: false });
      const r = await run(fx, "gate-app.sh", ["token", "push", REPO], { GATE_GITHUB_API: v });
      expect(r.code, v).toBe(2);
      expect(r.out).toContain("GATE_GITHUB_API may only be");
      expect(r.out).not.toContain("no key file");
      expect(r.calls).toEqual([]);
    }
  });

  it("V1: /app answering 401 for an old key -> exit 1, 'key rejected: rotate it', nothing on stdout", async () => {
    const s = freshState(); s.routes["GET /app"] = { status: 401, body: { message: "Bad credentials" } };
    const r = await push(s);
    failedClean(r);
    expect(r.out).toContain("key rejected: rotate it");
  });

  it("V2: the repo removed from the installation -> token push FAILs, nothing on stdout", async () => {
    const s = freshState(); s.installation!.repos = ["owner/other"]; s.repos["owner/other"] = repo("owner/other", { id: 5 });
    const r = await push(s);
    failedClean(r);
    expect(r.out).toContain("not installed on owner/erp");
    expect(tokenPosts(r)).toEqual([]);
  });

  it("V3: a token is revoked whenever its check fails (T2, T3); a good push token is left for the runner (6c) to revoke", async () => {
    const bad = await push(freshState({ tokenPatch: { push: { permissions: { contents: "write" } } } }));
    expect(bad.code).toBe(1);
    expect(Object.values(bad.state.tokens).map((t) => t.revoked)).toEqual([true]);
    const good = await push();
    expect(Object.values(good.state.tokens).map((t) => t.revoked)).toEqual([false]);
    expect(MARK).toBeTruthy();
  });

  it("AC3: an App installed on all repositories -> FAIL before any token", async () => {
    const s = freshState(); s.installation!.selection = "all";
    const r = await push(s);
    failedClean(r);
    expect(r.out).toContain("installed on ALL repositories");
    expect(tokenPosts(r)).toEqual([]);
  });

  it("AC3: a repo that was never onboarded -> FAIL before any call to GitHub", async () => {
    const r = await push(freshState(), {}, { repos: {} });
    failedClean(r);
    expect(r.out).toContain("not onboarded");
    expect(r.calls).toEqual([]);
  });
});
