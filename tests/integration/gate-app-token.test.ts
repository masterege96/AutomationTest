// Task 6b: `scripts/gate-app.sh token push <owner>/<repo>` (AC3, AC5) and the rows of specs/6b/threat-model.md that
// concern installation tokens, the key's readers and GitHub's answers: T1-T5, T8, K3 (readers), K4, K5, K6, U1-U4,
// V1-V3. Each `it` starts with its row. Fixture: gate-app-fixture.ts (fake GitHub on 127.0.0.1, fake gh, throwaway key).
import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ID, deletes, fakeWindows, freshState, MARK, MY_SID, PEM_LINE, REPO, REPO_ID, repo, ROOT, run, SECRET_MARKS, setup, tokenPosts, type Run, type State,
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

  it("6fix: `token read` prints one read token (contents and pull requests read, that one repo): the runner's clone of a private customer repo", async () => {
    const r = await run(setup(freshState()), "gate-app.sh", ["token", "read", REPO]);
    expect(r.code, r.out).toBe(0);
    expect(r.stdout).toMatch(/^ghs_[A-Za-z0-9]+\n$/);
    expect(tokenPosts(r).map((c) => c.body)).toEqual([{ repository_ids: [REPO_ID], permissions: { contents: "read", pull_requests: "read" } }]);
    const t = r.state.tokens[tokenLine(r)];
    expect(t.perms).toEqual({ contents: "read", pull_requests: "read", metadata: "read" });
    expect(t.repos).toEqual([REPO]);
    expect(r.stderr).toContain("read token for owner/erp (contents and pull requests read, 1 hour)");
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

  it("T2: GitHub's longer tokens with '_', '-' or '.' are accepted; a space, newline, quote or another prefix is refused with only its shape shown", async () => {
    // built at run time so the secret scan sees no token-shaped literal
    const long = ["ghs", "A1b2".repeat(40) + "_x-y.z" + "Q".repeat(60)].join("_");
    const ok = await push(freshState({ tokenPatch: { push: { token: long } } }));
    expect(ok.code, ok.out).toBe(0);
    expect(tokenLine(ok)).toBe(long);
    const secret = "S3cr3tPart" + "9".repeat(30);
    for (const [tok, shape] of [
      [["ghs", secret + " tail"].join("_"), /prefix ghs, \d+ characters, uses letters, digits, other characters/],
      [["ghs", secret + "\ninjected"].join("_"), /other characters/],
      [["ghs", secret + '"'].join("_"), /other characters/],
      [["ght", secret].join("_"), /prefix ght, \d+ characters/],
    ] as const) {
      const r = await push(freshState({ tokenPatch: { push: { token: tok } } }));
      failedClean(r);
      expect(r.out).toMatch(shape);
      expect(r.out).not.toContain("S3cr3tPart");
      // sent back to GitHub to be revoked when it can go in a header at all; one with a space or newline can't, and
      // the run says so (it expires within the hour)
      if (/\s/.test(tok)) {
        expect(deletes(r)).toHaveLength(0);
        expect(r.out).toContain("could not be revoked");
        expect(r.out).toContain("thrown away, not used");
      } else {
        expect(deletes(r)).toHaveLength(1);
        expect(r.out).toContain("revoked, not used");
      }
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

  it("T5: there is no `token gate` (exit 2, no token request); `token` accepts only push and read (6fix)", async () => {
    for (const kind of ["gate", "merge", "list", "scan"]) {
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

  it("K3: on Windows a reader judges the SDDL by SID: only the person's SID, SY and BA, protected -> PASS (the Swedish listing is never read)", async () => {
    const fx = setup(freshState());
    const w = fakeWindows(fx);
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], w.env);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("key file: only you can read it (icacls, by SID)");
    const calls = readFileSync(join(w.dir, "icacls.log"), "utf8").split("\n").filter(Boolean);
    expect(calls).toHaveLength(1);
    expect(calls[0].startsWith(`${fx.key} /save `) && calls[0].endsWith("acl.txt")).toBe(true);
  });

  it("K3: on Windows Everyone, Users, Authenticated Users, the same user name's SID from another domain, or an inherited DACL -> FAIL", async () => {
    const other = "S-1-5-21-9999999999-8888888888-7777777777-1001"; // another domain's 'tester'
    for (const sddl of [`D:PAI(A;;FA;;;${MY_SID})(A;;FR;;;WD)`, `D:PAI(A;;FA;;;${MY_SID})(A;;FR;;;BU)`, `D:PAI(A;;FA;;;${MY_SID})(A;;FR;;;AU)`,
      `D:PAI(A;;FA;;;${other})`, `D:AI(A;ID;FA;;;${MY_SID})`, "garbage"]) {
      const fx = setup(freshState());
      const r = await run(fx, "gate-app.sh", ["token", "push", REPO], fakeWindows(fx, { sddl }).env);
      failedClean(r);
      expect(r.out, sddl).toContain("the key must be readable by you only");
      expect(r.out).toContain("MSYS_NO_PATHCONV=1 icacls");
      expect(r.out).not.toContain("%USERNAME%");
      expect(tokenPosts(r)).toEqual([]);
    }
  });

  it("K3: on Windows icacls /save failing, whoami failing, or no icacls.exe in System32 -> FAIL (judged by exit codes, fail closed)", async () => {
    for (const o of [{ save_exit: 5 }, { whoami_exit: 1 }]) {
      const fx = setup(freshState());
      const r = await run(fx, "gate-app.sh", ["token", "push", REPO], fakeWindows(fx, o).env);
      failedClean(r);
    }
    const fx = setup(freshState());
    const w = fakeWindows(fx);
    rmSync(join(w.dir, "System32", "icacls.exe"));
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], w.env);
    failedClean(r);
    expect(r.out).toContain("icacls.exe could not run");
  });

  it("K4: under bash -x, `token push` exits 2 before anything is read or asked", async () => {
    const r = await run(setup(freshState()), "gate-app.sh", ["token", "push", REPO], {}, (cmd) => [cmd[0], "-x", ...cmd.slice(1)]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("refusing to run with xtrace");
    expect(r.calls).toEqual([]);
  });

  it("K5: no PEM line, JWT or token in any child's argv or environment; the caller's own tokens, NODE_* and GATE_APP_KEY_FILE reach no child", async () => {
    const fx = setup(freshState());
    const log = join(fx.tmp, "k5.log");
    const wrap = join(fx.tmp, "wrap");
    spawnSync("mkdir", [wrap]);
    for (const tool of ["node", "curl", "git"]) {
      const real = tool === "node" ? process.execPath : spawnSync("bash", ["-c", `command -v ${tool} || echo /bin/false`], { encoding: "utf8" }).stdout.trim();
      writeFileSync(join(wrap, tool), `#!/usr/bin/env bash\n{ printf 'ARGV ${tool}'; printf ' %q' "$@"; printf '\\n'; env | sed 's/^/ENV /'; } >> '${log}'\nexec '${real}' "$@"\n`);
      chmodSync(join(wrap, tool), 0o755);
    }
    // what an agent's or a CI runner's environment carries: none of it may reach node (the wrappers' allow-list)
    const planted = { ACTIONS_RUNTIME_TOKEN: ["eyJhbGciOiJSUzI1NiJ9", "eyJzdWIiOiJ4In0", "planted"].join(".") /* built at run time so the secret scan sees no token-shaped literal */, GITHUB_TOKEN: "ghs_" + "P".repeat(36),
      NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_EXTRA_CA_CERTS: "/tmp/planted-ca.pem", NODE_USE_ENV_PROXY: "1", NODE_OPTIONS: "--no-warnings" };
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], { PATH: `${wrap}:${fx.bin}:${process.env.PATH}`, GATE_APP_KEY_FILE: fx.key, ...planted });
    expect(r.code, r.out).toBe(0);
    const seen = (await import("node:fs")).readFileSync(log, "utf8");
    for (const k of Object.keys(planted)) expect(seen).not.toContain(`${k}=`);
    for (const v of [planted.ACTIONS_RUNTIME_TOKEN, planted.GITHUB_TOKEN, planted.NODE_EXTRA_CA_CERTS]) expect(seen).not.toContain(v);
    expect(seen).not.toContain(tokenLine(r));
    expect(seen).toContain("ARGV node");
    expect(seen).not.toContain(PEM_LINE);
    expect(seen).not.toContain("BEGIN RSA PRIVATE KEY");
    expect(seen).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
    expect(seen).not.toContain("ghs_");
    expect(seen).not.toContain("GATE_APP_KEY_FILE");
  });

  it("K5: exported names the wrappers also use (Windows exports OS=Windows_NT) neither break them nor reach node", async () => {
    const fx = setup(freshState());
    const log = join(fx.tmp, "k5b.log");
    const wrap = join(fx.tmp, "wrap");
    spawnSync("mkdir", [wrap]);
    writeFileSync(join(wrap, "node"), `#!/usr/bin/env bash\n{ printf 'ARGV node'; printf ' %q' "$@"; printf '\\n'; env | sed 's/^/ENV /'; } >> '${log}'\nexec '${process.execPath}' "$@"\n`);
    chmodSync(join(wrap, "node"), 0o755);
    const clash = { OS: "Windows_NT", KEY: "planted-key", KEY_SET: "planted-set", HERE: "planted-here", REPO_RE: "planted-re" };
    const r = await run(fx, "gate-app.sh", ["token", "push", REPO], { PATH: `${wrap}:${fx.bin}:${process.env.PATH}`, GATE_APP_KEY_FILE: fx.key, ...clash });
    expect(r.code, r.out).toBe(0);
    expect(r.out).not.toContain("unbound variable");
    const seen = (await import("node:fs")).readFileSync(log, "utf8");
    for (const k of Object.keys(clash)) expect(seen).not.toMatch(new RegExp(`^ENV ${k}=`, "m"));
    for (const v of Object.values(clash)) expect(seen).not.toContain(v);
    expect(seen).toMatch(/ARGV node .* --os posix /);
    for (const script of ["gate-app.sh", "onboard-customer.sh"]) {
      const src = readFileSync(join(ROOT, "scripts", script), "utf8");
      expect(src, script).not.toMatch(/\bunset "\$v"/); // export -n keeps the shell's own value of a clashing name
    }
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
