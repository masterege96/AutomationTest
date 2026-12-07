// Task 6b: `scripts/gate-app.sh create` (AC1, AC5) and the rows of specs/6b/threat-model.md about the key's place and
// file and the manifest flow: K1-K4, M1-M6, T6, U1 (GitHub's App answer). Each `it` starts with its row.
// Fixture: gate-app-fixture.ts (fake GitHub on 127.0.0.1, fake gh, a fake browser playing the person's clicks).
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_ID, fakeWindows, freshState, git, MY_SID, MARK, PEM, PEM_LINE, readCalls, run, setup, VALID_CODE, type Fx, type Run, type State } from "./gate-app-fixture";

const TIMEOUT = 120_000;
const fresh = (s: State = freshState()) => setup(s, { key: false, record: false, repos: {} });
const create = (fx: Fx, extra: Record<string, string | undefined> = {}) => run(fx, "gate-app.sh", ["create"], extra);
const conversions = (r: Run) => r.calls.filter((c) => c.method === "POST" && /conversions$/.test(c.url ?? ""));
const opened = (r: Run) => r.calls.filter((c) => c.open);
const keyThere = (fx: Fx) => existsSync(fx.key);
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== ".git") out.push(...filesUnder(p)); } else if (e.isFile()) out.push(p);
  }
  return out;
}
function noSecretLeft(fx: Fx, r: Run) {
  for (const m of [PEM_LINE, MARK]) expect(r.out).not.toContain(m);
  for (const f of filesUnder(fx.tmp)) {
    if (f === fx.key) continue;
    const t = readFileSync(f, "utf8");
    expect(t.includes(PEM_LINE) || t.includes(MARK), f).toBe(false);
  }
}
const route = (s: State, key: string, v: State["routes"][string]) => { s.routes[key] = v; return s; };
const CONV = `POST /app-manifests/${VALID_CODE}/conversions`;
const badConversion = (over: Record<string, unknown>) => freshState({ conversion: over });

describe.concurrent("gate-app.sh create", { timeout: TIMEOUT }, () => {
  it("AC1: makes the App, writes the key (mode 600) and app.json, prints id and slug, never the key", async () => {
    const fx = fresh();
    const r = await create(fx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain(`App merge-gate-owner-ab12 (id ${APP_ID}) made`);
    expect(readFileSync(fx.key, "utf8")).toBe(PEM);
    expect(statSync(fx.key).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(fx.keyDir, "app.json"), "utf8"))).toEqual({ id: APP_ID, slug: "merge-gate-owner-ab12", owner: "owner" });
    expect(conversions(r)).toHaveLength(1);
    expect(r.out).not.toContain(PEM_LINE);
  });

  it("AC1: the default key path is ~/.gate-app/key.pem; the folder is made owner-only when missing", async () => {
    const fx = fresh();
    const r = await create({ ...fx }, { HOME: join(fx.tmp, "home2") });
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(join(fx.tmp, "home2", ".gate-app", "key.pem"), "utf8")).toBe(PEM);
    expect(statSync(join(fx.tmp, "home2", ".gate-app")).mode & 0o777).toBe(0o700);
  });

  it("K1: a key path inside a git repo, a subdir of one, under OneDrive, relative, or empty -> exit 1, no file, no browser", async () => {
    const fx = fresh();
    const repoDir = join(fx.tmp, "somerepo");
    mkdirSync(repoDir); git(repoDir, "init", "-q");
    mkdirSync(join(fx.tmp, "OneDrive - Home"));
    const paths = [join(repoDir, "k.pem"), join(repoDir, "sub", "deeper", "k.pem"), join(fx.tmp, "OneDrive - Home", "k.pem"), "k.pem", "./x/../k.pem", ""];
    for (const p of paths) {
      const r = await create(fx, { GATE_APP_KEY_FILE: p });
      expect(r.code, `${p}: ${r.out}`).toBe(1);
      expect(opened(r)).toEqual([]);
      expect(r.calls.filter((c) => c.gh)).toEqual([]);
    }
    expect(existsSync(join(repoDir, "k.pem")) || existsSync(join(repoDir, "sub")) || existsSync(join(fx.tmp, "OneDrive - Home", "k.pem"))).toBe(false);
  });

  it("K2: an existing file, a symlink to another file, or a symlinked folder at the key path -> FAIL before the browser, target unchanged", async () => {
    const fx = fresh();
    writeFileSync(join(fx.tmp, "x"), "target\n");
    mkdirSync(join(fx.tmp, "realdir"), { mode: 0o700 });
    symlinkSync(join(fx.tmp, "realdir"), join(fx.tmp, "linkdir"));
    symlinkSync(join(fx.tmp, "x"), join(fx.tmp, "home", ".gate-app", "link.pem"));
    writeFileSync(join(fx.keyDir, "old.pem"), "old\n", { mode: 0o600 });
    for (const p of [join(fx.keyDir, "old.pem"), join(fx.keyDir, "link.pem"), join(fx.tmp, "linkdir", "key.pem")]) {
      const r = await create(fx, { GATE_APP_KEY_FILE: p });
      expect(r.code, `${p}: ${r.out}`).toBe(1);
      expect(opened(r)).toEqual([]);
      expect(conversions(r)).toEqual([]);
    }
    expect(readFileSync(join(fx.tmp, "x"), "utf8")).toBe("target\n");
    expect(readFileSync(join(fx.keyDir, "old.pem"), "utf8")).toBe("old\n");
    expect(existsSync(join(fx.tmp, "realdir", "key.pem"))).toBe(false);
  });

  it("K3: on Windows create grants *<SID>:F with icacls, writes app.json before the check, and a failed check is recovered by a rerun", async () => {
    const fx = fresh();
    writeFileSync(join(fx.bin, "rundll32"), `#!/usr/bin/env bash\n[ "$1" = url.dll,FileProtocolHandler ] && exec "$(dirname "$0")/xdg-open" "$2"\n`);
    chmodSync(join(fx.bin, "rundll32"), 0o755);
    const w = fakeWindows(fx, { sddl: "D:AI(A;ID;FA;;;BU)", grant_exit: 5 });
    const r = await create(fx, w.env);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("could not limit the key file to you (icacls exited 5)");
    expect(r.out).toContain(`MSYS_NO_PATHCONV=1 icacls "$(cygpath -w '${fx.key}')" /inheritance:r /grant:r "*${MY_SID}:F"`);
    expect(readFileSync(fx.key, "utf8")).toBe(PEM);
    expect(existsSync(join(fx.keyDir, "app.json"))).toBe(true);
    w.set({ grant_exit: 0 });
    const again = await create(fx, w.env);
    expect(again.code, again.out).toBe(0);
    expect(again.out).toContain("already exists and its key works; nothing changed");
    expect(again.out).toContain("key file: only you can read it (icacls, by SID)");
    expect(opened(again)).toEqual([]);
    const log = readFileSync(join(w.dir, "icacls.log"), "utf8").split("\n").filter(Boolean);
    expect(log[0]).toBe(`${fx.key} /inheritance:r /grant:r *${MY_SID}:F`);
    expect(log.slice(1).map((l) => l.replace(/ \S+acl\.txt$/, " <tmp>"))).toEqual([`${fx.key} /inheritance:r /grant:r *${MY_SID}:F`, `${fx.key} /save <tmp>`]);
  });

  it("K4: under bash -x, create exits 2 before anything; a normal run leaves the PEM nowhere but the key file", async () => {
    const fx = fresh();
    const x = await run(fx, "gate-app.sh", ["create"], {}, (cmd) => [cmd[0], "-x", ...cmd.slice(1)]);
    expect(x.code).toBe(2);
    expect(x.calls).toEqual([]);
    const r = await create(fx);
    expect(r.code, r.out).toBe(0);
    noSecretLeft(fx, r);
  });

  it("M1: wrong or missing state, a foreign Host, Host localhost, a non-hex code and a second valid callback are refused; one conversion", async () => {
    const fx = fresh();
    const plan = [
      { query: `code=${VALID_CODE}&state=0000` }, { query: `code=${VALID_CODE}` },
      { query: `code=${VALID_CODE}&state=STATE`, host: "evil.test" }, { query: `code=${VALID_CODE}&state=STATE`, host: "localhost:PORT" },
      { query: "code=not-hex-code-zzzzzzzzzzzz&state=STATE" }, { query: `code=${VALID_CODE}&state=STATE` }, { query: `code=${VALID_CODE}&state=STATE` },
    ];
    const r = await create(fx, { GATE_TEST_BROWSER: JSON.stringify(plan) });
    expect(r.code, r.out).toBe(0);
    const answers = () => readCalls(fx).filter((c) => c.browser !== undefined);
    for (let i = 0; i < 100 && answers().length < 7; i++) await new Promise((ok) => setTimeout(ok, 100)); // the browser outlives the script
    const st = answers().map((c) => c.status);
    expect(st.slice(0, 6)).toEqual([400, 400, 400, 400, 400, 200]);
    expect([0, 400]).toContain(st[6]);
    expect(conversions(r).map((c) => c.url)).toEqual([`/app-manifests/${VALID_CODE}/conversions`]);
  });

  it("M1: no valid callback in time -> exit 1, no conversion, no key", async () => {
    const fx = fresh();
    const r = await create(fx, { GATE_TEST_BROWSER: JSON.stringify([{ query: `code=${VALID_CODE}&state=bad` }]), GATE_CREATE_WAIT: "3" });
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("no answer from GitHub within 3 s");
    expect(conversions(r)).toEqual([]);
    expect(keyThere(fx)).toBe(false);
  });

  it("M2: a conversion answering 404 or 422 -> exit 1, no key file, tells to delete the half-made App, exactly one POST", async () => {
    for (const status of [404, 422]) {
      const fx = fresh(route(freshState(), CONV, { status, body: { message: "x" } }));
      const r = await create(fx);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("delete the half-made App");
      expect(conversions(r)).toHaveLength(1);
      expect(keyThere(fx)).toBe(false);
    }
  });

  it("M3: an App owned by someone else, or by an organization -> FAIL, key file absent", async () => {
    for (const owner of [{ login: "someone-else", type: "User" }, { login: "owner", type: "Organization" }]) {
      const fx = fresh(badConversion({ owner }));
      const r = await create(fx);
      expect(r.code, r.out).toBe(1);
      expect(keyThere(fx)).toBe(false);
      expect(existsSync(join(fx.keyDir, "app.json"))).toBe(false);
      expect(r.out).toContain("delete the half-made App");
    }
  });

  it("M4: the manifest asks exactly for the four permissions; an answer with workflows, administration, issues, statuses or events -> FAIL", async () => {
    const ok = await create(fresh());
    const m = JSON.parse(ok.manifest);
    expect(m.default_permissions).toEqual({ contents: "write", pull_requests: "write", checks: "write", metadata: "read" });
    expect(m.default_events).toEqual([]);
    expect(m.public).toBe(false);
    expect(m.hook_attributes.active).toBe(false);
    expect(m.request_oauth_on_install).toBe(false);
    expect(m.setup_on_update).toBe(false);
    expect(m).not.toHaveProperty("callback_urls");
    expect(m.redirect_url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/done$/);
    const base = { contents: "write", pull_requests: "write", checks: "write", metadata: "read" };
    for (const extra of [{ workflows: "write" }, { administration: "write" }, { issues: "write" }, { statuses: "write" }]) {
      const fx = fresh(badConversion({ permissions: { ...base, ...extra } }));
      const r = await create(fx);
      expect(r.code, r.out).toBe(1);
      expect(keyThere(fx)).toBe(false);
    }
    const fx = fresh(badConversion({ events: ["push"] }));
    const r = await create(fx);
    expect(r.code).toBe(1);
    expect(keyThere(fx)).toBe(false);
  });

  it("M5: the client_secret and webhook_secret of the answer appear in no output and no file", async () => {
    const fx = fresh();
    const r = await create(fx);
    expect(r.code, r.out).toBe(0);
    expect(r.out).not.toContain(MARK);
    for (const f of filesUnder(fx.tmp)) expect(readFileSync(f, "utf8").includes(MARK), f).toBe(false);
  });

  it("M6: a second run with key and record verifies the App and changes nothing; half a setup FAILs without a POST", async () => {
    const fx = fresh();
    expect((await create(fx)).code).toBe(0);
    const again = await create(fx);
    expect(again.code, again.out).toBe(0);
    expect(again.out).toContain("already exists and its key works; nothing changed");
    expect(opened(again)).toEqual([]);
    expect(again.calls.filter((c) => c.method && c.method !== "GET")).toEqual([]);
    const noKey = setup(freshState(), { key: false, repos: {} });
    let r = await create(noKey);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("no key file");
    expect(conversions(r)).toEqual([]);
    const noRec = setup(freshState(), { record: false, repos: {} });
    r = await create(noRec);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("no App record");
    expect(conversions(r)).toEqual([]);
    expect(opened(r)).toEqual([]);
  });

  it("T6: the manifest built by create has no workflows permission (GitHub then refuses workflow pushes by App tokens)", async () => {
    const r = await create(fresh());
    expect(JSON.parse(r.manifest).default_permissions).not.toHaveProperty("workflows");
    expect(r.manifest).not.toContain("workflows");
  });

  it("U1: a conversion with slug '../../x' or a login holding a newline and bidi characters -> FAIL, no file, output escaped", async () => {
    for (const c of [{ slug: "../../x" }, { owner: { login: "own\ner‮", type: "User" } }, { id: "1 OR 1" }]) {
      const fx = fresh(badConversion(c));
      const r = await create(fx);
      expect(r.code, r.out).toBe(1);
      expect(keyThere(fx)).toBe(false);
      expect(r.out).not.toMatch(/‮/);
      expect(r.out).not.toContain("own\ner");
      expect(existsSync(join(fx.keyDir, "..", "..", "x"))).toBe(false);
      expect(lstatSync(fx.keyDir).isDirectory()).toBe(true);
    }
  });
});
