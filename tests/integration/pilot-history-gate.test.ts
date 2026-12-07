// Pilot-only (task 4ia AC-A4): the history-pinned gate tests, moved without dropping an assertion out of
// gate-spoof.test.ts (task 4ca AC14 against main at 491996d, task 4cb AC4 against main at 2ba244c) and
// gate-app.test.ts (task 4cb TM2, TM3, AC1, AC13/AC19, AC17/AC18 "unchanged since 2ba244c"). They read earlier
// versions of gate.yml, gate-check.sh and gate-report.sh from this repository's history, so they can't run in a
// repository with a fresh history: this file is never part of the template. CI checks out the full history.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jobsOf, PINNED_ACTION_COMMIT, stripComment, TOKEN_ACTION } from "./gate-yml";
import {
  B2,
  B4_ACTION,
  B4_ENV,
  B4_VAR,
  type Files,
  GATE,
  JOB_MG,
  LABEL_PASS,
  NO_LABEL,
  NOT_EXEMPT,
  ROOT,
  Repo,
  SCRIPT,
  SPOOF_PASS,
  TIMEOUT,
  WF_GATE,
  created,
  expectFail,
  expectLine,
  expectNoLine,
  expectNoSpoof,
  expectPass,
  expectSpoof,
  job,
  lastLine,
  spoofFail,
  spoofLines,
  spoofRepo,
  wf,
} from "./gate-spoof-fixture";

// =====================================================================================================
// From gate-spoof.test.ts
// =====================================================================================================
// Task 4c AC14 with the 4c gate.yml itself (the framework test uses this gate.yml with its judge job renamed).
describe.concurrent("pilot history: a copy of the 4c gate.yml (main at 491996d) is a reserved merge-gate job (task 4c AC14)", () => {
  it("AC14: the 4c gate.yml added as gate3.yml, or as merge.yml in place of gate.yml -> job id 'merge-gate' FAIL", { timeout: TIMEOUT }, async () => {
    const r1 = spoofRepo({ ".github/workflows/gate3.yml": atBase(GATE) });
    const res = await r1.run(r1.labelNow());
    expectSpoof(res, ".github/workflows/gate3.yml", "job id 'merge-gate' is a reserved check name");
    const r2 = spoofRepo({ [GATE]: null, ".github/workflows/merge.yml": atBase(GATE) });
    const old = await r2.run(r2.labelNow());
    expectSpoof(old, ".github/workflows/merge.yml", "job id 'merge-gate' is a reserved check name");
  });
});

// ---------- task 4ca: the App jobs in gate.yml (AC14), B4 (AC15), header (AC17) ----------
// Brief: tasks/4ca/TASK_BRIEF.md. Same fixture as above (label current unless a test says otherwise). The task's base
// (main at 491996d: 4c's gate.yml and gate-check.sh) is read from git; CI checks out the full history.
const BASE_4CA = "491996d";
function atBase(path: string): string {
  const r = spawnSync("git", ["show", `${BASE_4CA}:${path}`], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git show ${BASE_4CA}:${path} failed (needs the full history): ${r.stderr}`);
  return r.stdout.replace(/\r\n/g, "\n");
}
let baseScriptPath: string | undefined;
/** main's gate-check.sh at the task's base, written once to a temp file (removed in afterAll). */
function baseScript(): string {
  if (!baseScriptPath) {
    const d = mkdtempSync(join(tmpdir(), "gate-spoof-base-"));
    created.push(d);
    baseScriptPath = join(d, "gate-check.sh");
    writeFileSync(baseScriptPath, atBase("scripts/gate-check.sh"));
  }
  return baseScriptPath.split("\\").join("/");
}
/** Task 4cb AC4: the rename (judge job merge-gate -> gate-run) is this PR's real gate.yml, no longer made by the test. */
const GATE_4CB = (() => {
  if (!/^ {2}gate-run:$/m.test(WF_GATE) || /^ {2}merge-gate:$/m.test(WF_GATE) || /needs\.merge-gate\b/.test(WF_GATE)) {
    throw new Error("GATE_4CB: this PR's gate.yml is not the 4cb rename");
  }
  return WF_GATE;
})();
/** A gate.yml text with extra triggers inserted at the top of its on: block. */
const withTrigger = (text: string, insert: string) => {
  if (!text.includes("\non:\n  pull_request_target:\n")) throw new Error("gate.yml's on: block changed: update withTrigger");
  return text.replace("\non:\n  pull_request_target:\n", `\non:\n${insert}  pull_request_target:\n`);
};
/** Brief fixture with main's gate.yml at the task's base and `spoof` on the branch. */
function baseGateRepo(spoof: Files): Repo {
  return spoofRepo(spoof, { [GATE]: atBase(".github/workflows/gate.yml") });
}

describe.concurrent("gate-check.sh and the merge-gate App jobs in gate.yml (task 4ca AC14)", () => {
  it("AC14: base gate.yml at main, this PR's gate.yml (App jobs) at the head, label current -> no spoof FAIL, PASS (this script and main's)", { timeout: TIMEOUT }, async () => {
    const r = baseGateRepo({ [GATE]: WF_GATE });
    expect(r.git(["rev-parse", `HEAD:${GATE}`])).not.toBe(r.git(["rev-parse", `main:${GATE}`]));
    for (const script of [SCRIPT, baseScript()]) {
      const res = await r.run(r.labelNow(), undefined, script);
      expectNoSpoof(res);
      expectNoLine(res, spoofFail(GATE));
      expectLine(res, LABEL_PASS);
      expectPass(res);
    }
  });

  it("AC14: the same without the label -> no spoof FAIL; the 4b label rule decides (no-label FAIL)", { timeout: TIMEOUT }, async () => {
    const r = baseGateRepo({ [GATE]: WF_GATE });
    for (const script of [SCRIPT, baseScript()]) {
      const res = await r.run({}, undefined, script);
      expectNoSpoof(res);
      expectLine(res, NO_LABEL);
      expect(res.lines.map((l) => l.trim()), res.out).toContain(GATE);
      expectFail(res);
    }
  });

  it("AC14: the 4cb rename (job merge-gate -> gate-run) at the head -> no spoof FAIL, PASS (this script and main's)", { timeout: TIMEOUT }, async () => {
    const r = baseGateRepo({ [GATE]: GATE_4CB });
    for (const script of [SCRIPT, baseScript()]) {
      const res = await r.run(r.labelNow(), undefined, script);
      expectNoSpoof(res);
      expectPass(res);
    }
  });

  it.each([
    ["this PR's gate.yml + pull_request", () => withTrigger(WF_GATE, "  pull_request:\n")],
    ["this PR's gate.yml + push", () => withTrigger(WF_GATE, "  push:\n")],
    ["this PR's gate.yml + workflow_dispatch", () => withTrigger(WF_GATE, "  workflow_dispatch:\n")],
    ["the 4cb rename + pull_request", () => withTrigger(GATE_4CB, "  pull_request:\n")],
    ["the 4cb rename + push", () => withTrigger(GATE_4CB, "  push:\n")],
    ["the 4cb rename + workflow_dispatch", () => withTrigger(GATE_4CB, "  workflow_dispatch:\n")],
  ] as [string, () => string][])("AC14: %s -> the 4c AC15 FAIL line (not exempt) and the B4 lines, label current", { timeout: TIMEOUT }, async (_n, text) => {
    const r = baseGateRepo({ [GATE]: text() });
    const res = await r.run(r.labelNow());
    expectSpoof(res, GATE, NOT_EXEMPT);
    // Not exempt, so B4 applies to gate.yml too: its App variable/secret, token action and environment.
    expectSpoof(res, GATE, B4_VAR);
    expectSpoof(res, GATE, B4_ACTION);
    expectSpoof(res, GATE, `${B4_ENV} `);
  });
});

// ---------- task 4cb: judged and exempt against main at 2ba244c (AC4; threat model section 6 fixture 4) ----------
// Brief: tasks/4cb/TASK_BRIEF.md AC4. main = gate.yml at 2ba244c (4ca merged, judge job merge-gate); the head carries
// this PR's gate.yml. Every case runs under this PR's gate-check.sh AND main's at 2ba244c (the script that judges
// this PR). Label current, so any FAIL is the spoof check's.
const BASE_4CB = "2ba244c";
function at4cb(path: string): string {
  const r = spawnSync("git", ["show", `${BASE_4CB}:${path}`], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git show ${BASE_4CB}:${path} failed (needs the full history): ${r.stderr}`);
  return r.stdout.replace(/\r\n/g, "\n");
}
let script4cbPath: string | undefined;
/** main's gate-check.sh at 2ba244c, written once to a temp file (removed in afterAll). */
function script4cb(): string {
  if (!script4cbPath) {
    const d = mkdtempSync(join(tmpdir(), "gate-spoof-4cb-"));
    created.push(d);
    script4cbPath = join(d, "gate-check.sh");
    writeFileSync(script4cbPath, at4cb("scripts/gate-check.sh"));
  }
  return script4cbPath.split("\\").join("/");
}
const BOTH_4CB = () => [["this PR's gate-check.sh", SCRIPT], [`main's gate-check.sh at ${BASE_4CB}`, script4cb()]] as const;
/** Brief fixture with main's gate.yml at 2ba244c and `spoof` on the branch. */
const repo4cb = (spoof: Files) => spoofRepo(spoof, { [GATE]: at4cb(GATE) });
/** This PR's gate.yml with one more line in the gate-report job's permissions. */
const reportPerms = (extra: string) => {
  const from = "    permissions:\n      contents: read\n      actions: read\n    steps:\n";
  if (WF_GATE.split(from).length !== 2) throw new Error("gate.yml's gate-report permissions changed: update reportPerms");
  return WF_GATE.replace(from, `    permissions:\n      contents: read\n      actions: read\n${extra}    steps:\n`);
};

describe.concurrent("gate-check.sh judging this PR's gate.yml against main at 2ba244c (task 4cb AC4)", () => {
  it("AC4: main's gate.yml at 2ba244c, this PR's gate.yml (gate-run, actions: read) at the head -> no 'FAIL  merge-gate spoofing: .github/workflows/gate.yml' line, PASS, under both scripts", { timeout: TIMEOUT }, async () => {
    const r = repo4cb({ [GATE]: WF_GATE });
    expect(at4cb(GATE)).toMatch(/^ {2}merge-gate:$/m);
    expect(r.git(["rev-parse", `HEAD:${GATE}`])).not.toBe(r.git(["rev-parse", `main:${GATE}`]));
    for (const [n, script] of BOTH_4CB()) {
      const res = await r.run(r.labelNow(), undefined, script);
      expectNoLine(res, spoofFail(GATE));
      expectNoSpoof(res);
      expectLine(res, LABEL_PASS);
      expect(lastLine(res), `${n}\n${res.out}`).toBe("gate-check: PASS");
      expect(res.code, n).toBe(0);
    }
  });

  it.each([
    ["pull_request", "  pull_request:\n"],
    ["push", "  push:\n"],
    ["workflow_dispatch", "  workflow_dispatch:\n"],
  ])("AC4: this PR's gate.yml with a %s trigger added -> the 4c AC15 FAIL line (not exempt), under both scripts", { timeout: TIMEOUT }, async (_n, insert) => {
    const r = repo4cb({ [GATE]: withTrigger(WF_GATE, insert) });
    for (const [n, script] of BOTH_4CB()) {
      const res = await r.run(r.labelNow(), undefined, script);
      expect(spoofLines(res, GATE).some((l) => l.includes(NOT_EXEMPT)), `${n}\n${res.out}`).toBe(true);
      expectNoLine(res, SPOOF_PASS);
      expectFail(res);
    }
  });

  it("AC4: this PR's gate.yml with actions: write on the report job -> B2 FAIL naming gate.yml, under both scripts", { timeout: TIMEOUT }, async () => {
    const r = repo4cb({ [GATE]: reportPerms("      actions: write\n") });
    for (const [n, script] of BOTH_4CB()) {
      const res = await r.run(r.labelNow(), undefined, script);
      expect(spoofLines(res, GATE).some((l) => l.includes(B2)), `${n}\n${res.out}`).toBe(true);
      expectFail(res);
    }
  });

  it("AC4: this PR's gate.yml with write-all as the report job's permissions -> B2 FAIL naming gate.yml, under both scripts", { timeout: TIMEOUT }, async () => {
    const from = "    permissions:\n      contents: read\n      actions: read\n    steps:\n";
    const r = repo4cb({ [GATE]: WF_GATE.replace(from, "    permissions: write-all\n    steps:\n") });
    for (const [n, script] of BOTH_4CB()) {
      const res = await r.run(r.labelNow(), undefined, script);
      expect(spoofLines(res, GATE).some((l) => l.includes(B2)), `${n}\n${res.out}`).toBe(true);
      expectFail(res);
    }
  });

  it("AC4: another workflow with job id merge-gate, job id gate, or a job named Gate -> the S14-A FAIL line as before, under both scripts", { timeout: TIMEOUT }, async () => {
    const a = ".github/workflows/x1.yml";
    const b = ".github/workflows/x2.yml";
    const c = ".github/workflows/x3.yml";
    const r = repo4cb({ [GATE]: WF_GATE, [a]: JOB_MG, [b]: wf(job("gate")), [c]: wf(job("build", "    name: Gate\n")) });
    for (const [, script] of BOTH_4CB()) {
      const res = await r.run(r.labelNow(), undefined, script);
      expectSpoof(res, a, "job id 'merge-gate' is a reserved check name");
      expectSpoof(res, b, "job id 'gate' is a reserved check name");
      expectSpoof(res, c, "job 'build' is named 'gate', a reserved check name");
      expectNoLine(res, spoofFail(GATE));
    }
  });

  it("AC4 (F8): another workflow with a job id gate-run or a job named gate-run -> no FAIL (gate-run is not reserved), under both scripts", { timeout: TIMEOUT }, async () => {
    const r = repo4cb({ [GATE]: WF_GATE, ".github/workflows/x1.yml": wf(job("gate-run")), ".github/workflows/x2.yml": wf(job("build", "    name: gate-run\n")) });
    for (const [n, script] of BOTH_4CB()) {
      const res = await r.run(r.labelNow(), undefined, script);
      expectNoSpoof(res);
      expect(lastLine(res), `${n}\n${res.out}`).toBe("gate-check: PASS");
    }
  });
});

// AC15: changed non-exempt workflow files that name the App's variable/secret, use its token action, or declare an
// environment that is or may be merge-gate. Each file is otherwise clean (permissions: {}, no reserved job), so its

// =====================================================================================================
// From gate-app.test.ts (task 4cb, compared with main at 2ba244c)
// =====================================================================================================
const GATE_YML = readFileSync(join(ROOT, ".github", "workflows", "gate.yml"), "utf8").replace(/\r\n/g, "\n");
const JOBS = jobsOf(GATE_YML);
const jobText = (j: string) => (JOBS[j] ?? []).join("\n");
const REPORT_SH = readFileSync(join(ROOT, "scripts", "gate-report.sh"), "utf8").replace(/\r\n/g, "\n");
const CHECK_SH = readFileSync(join(ROOT, "scripts", "gate-check.sh"), "utf8").replace(/\r\n/g, "\n");

describe("pilot history: gate.yml and the gate scripts against main at 2ba244c (task 4cb AC1-AC3, AC13, AC17-AC19)", () => {
  const OLD = at4cb(".github/workflows/gate.yml");
  const OLD_JOBS = jobsOf(OLD);
  const code = (lines: string[]) => lines.map(stripComment).map((l) => l.replace(/\s+$/, ""));
  // Task 4ic (threat model T8, AC-E2/E4/E5) changed exactly these gate.yml lines: the fetch step's token env and PR
  // check, the fetch command (credential helper), the new post-fetch config check step, and the two "step P3" texts.
  // undo4ic maps today's code lines back to their 2ba244c form, so everything else is still compared line for line.
  const FETCH_4IC = [
    "          if ! [[ \"$PR\" =~ ^[1-9][0-9]*$ ]]; then echo \"::error::PR number is not a positive integer\"; exit 1; fi",
    "          git -c credential.helper= \\",
    "            -c \"credential.$GITHUB_SERVER_URL.helper=!f() { test \\\"\\$1\\\" = get || exit 0; echo username=x-access-token; echo \\\"password=\\$FETCH_TOKEN\\\"; }; f\" \\",
    "            fetch --no-tags --no-recurse-submodules origin \"+refs/pull/${PR}/head:refs/pr/head\" \\",
    "            || { echo \"::error::could not fetch the PR head (refs/pull/$PR/head); the gate fails closed, re-run the job\"; exit 1; }",
  ];
  const undo4ic = (lines: string[]) => {
    let out = code(lines).filter((l) => l !== "");
    const i = out.indexOf(FETCH_4IC[0]);
    // only the exact 4ic form is mapped back; anything else is compared as it is (and fails)
    if (i >= 0 && FETCH_4IC.every((l, k) => out[i + k] === l))
      out = [...out.slice(0, i), '          git fetch --no-tags origin "+refs/pull/${PR}/head:refs/pr/head"', ...out.slice(i + FETCH_4IC.length)]
        .filter((l) => l !== "          FETCH_TOKEN: ${{ github.token }}" && l !== '          GIT_TERMINAL_PROMPT: "0"');
    const s0 = out.indexOf("      - name: No credential in the git config (after the fetch)");
    const s1 = out.findIndex((l, k) => k > s0 && /^ {6}- /.test(l));
    if (s0 >= 0 && s1 > s0) out.splice(s0, s1 - s0);
    return out.map((l) => l.replace("in the merge-gate environment, README, Phase 0 checklist step 5)", "in the merge-gate environment, step P3)"));
  };
  const old = (lines: string[]) => code(lines).filter((l) => l !== "");

  it("AC1 (F8): nothing 4cb adds to gate.yml or the scripts describes the gate-run check as approval", () => {
    const d = spawnSync("git", ["diff", "-U0", BASE_4CB, "--", ".github/workflows/gate.yml", "scripts/gate-report.sh", "scripts/gate-check.sh", "scripts/bootstrap-check.sh"], { cwd: ROOT, encoding: "utf8" });
    expect(d.status, d.stderr).toBe(0);
    const added = d.stdout
      .split("\n")
      .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
      .map((l) => l.slice(1).replace(/^\s*#\s?/, ""))
      .join(" ")
      .replace(/\s+/g, " ");
    const sentences = added.split(/(?<=[.;:])\s+/).filter((x) => /gate-run/.test(x) && /approv/i.test(x));
    for (const x of sentences) expect(x, x).toMatch(/not an\s+approval|never .*approval|nothing may read it as one/i);
  });

  it("TM2 AC1/AC2: compared with 2ba244c, the workflow head (trigger, six types, permissions, concurrency) and gate-open are unchanged", () => {
    const head = (t: string) => code(t.slice(0, t.indexOf("\njobs:\n")).split("\n")).filter((l) => l.trim() !== "");
    expect(head(GATE_YML)).toEqual(head(OLD));
    expect(head(GATE_YML).join("\n")).toContain("types: [opened, synchronize, reopened, labeled, unlabeled, edited]");
    expect(undo4ic(JOBS["gate-open"] ?? [])).toEqual(old(OLD_JOBS["gate-open"] ?? []));
  });

  it("TM2 AC1: gate-run is the 2ba244c judge job merge-gate, line for line, except the read step's header parsing (AC16)", () => {
    const cut = (lines: string[]) => {
      const c = lines;
      const i = c.findIndex((l) => /^\s+if ! base=\$\(gh api --method GET --include "repos\/\$REPO\/pulls\/\$PR"/.test(l));
      const fi = c.findIndex((l, k) => k > i && /^\s+fi$/.test(l));
      const j = c.findIndex((l) => /^\s+if \[ -z "\$base" \] \|\| ! \[\[ "\$read_time" =~/.test(l));
      expect(i > 0 && fi > i && j > fi).toBe(true);
      return [...c.slice(0, fi + 1), "<header parsing>", ...c.slice(j)];
    };
    expect(OLD_JOBS["merge-gate"]).toBeDefined();
    expect(cut(undo4ic(JOBS["gate-run"] ?? []))).toEqual(cut(old(OLD_JOBS["merge-gate"] ?? [])));
  });

  it("TM2 AC2/AC13: gate-report is the 2ba244c job except actions: read, needs.gate-run and the RUNS_READ_TOKEN env line (App check, environment, token action and SHA unchanged)", () => {
    const now = undo4ic(JOBS["gate-report"] ?? [])
      .filter((l) => l !== "      actions: read" && l !== "          RUNS_READ_TOKEN: ${{ github.token }}")
      .map((l) => l.replace(/gate-run/g, "merge-gate"));
    expect(now).toEqual(old(OLD_JOBS["gate-report"] ?? []));
    expect(jobText("gate-report")).toMatch(/^ {4}environment: merge-gate\s*$/m);
    expect(jobText("gate-report")).toContain(`uses: ${TOKEN_ACTION}@${PINNED_ACTION_COMMIT} `);
    expect(REPORT_SH).toMatch(/^CHECK_NAME="merge-gate"$/m);
  });

  it("TM3 AC3: ci.yml and drift.yml are byte-identical to 2ba244c", () => {
    for (const f of [".github/workflows/ci.yml", ".github/workflows/drift.yml"]) {
      const base = spawnSync("git", ["rev-parse", `${BASE_4CB}:${f}`], { cwd: ROOT, encoding: "utf8" });
      const work = spawnSync("git", ["hash-object", f], { cwd: ROOT, encoding: "utf8" });
      expect(base.status, base.stderr).toBe(0);
      expect(work.stdout.trim(), f).toBe(base.stdout.trim());
      expect(readFileSync(join(ROOT, f), "utf8").replace(/\r\n/g, "\n"), f).toBe(at4cb(f));
    }
  });

  it("AC13/AC19: gate-check.sh's code (every non-comment line) is unchanged from 2ba244c: B2 still bans write only, no B4 code change, S14-A unchanged", () => {
    const strip = (t: string) => t.split("\n").filter((l) => !/^\s*#/.test(l));
    // Task 4ie (AC-F5) added one protected path, .claude-plugin; that line is put back before the comparison.
    const undo4ie = (lines: string[]) =>
      lines.map((l) => l.replace(/^( {16}package\.json package-lock\.json supabase\/config\.toml) \.claude-plugin\)$/, "$1)"));
    // Task 6a-2 (workspace mode) only adds lines: one block from "# >>> 6a-2 workspace mode" to "# <<< 6a-2 workspace
    // mode", and single lines ending in "# 6a-2 workspace mode" (an optional "(...)" note after it). undo6a2 removes
    // exactly those; every single-repo line is still compared as it is.
    const undo6a2 = (text: string) => {
      const lines = text.split("\n");
      const open = lines.flatMap((l, i) => (/^# >>> 6a-2 workspace mode/.test(l) ? [i] : []));
      const close = lines.flatMap((l, i) => (/^# <<< 6a-2 workspace mode$/.test(l) ? [i] : []));
      expect(open.length).toBe(1);
      expect(close.length).toBe(1);
      expect(close[0]).toBeGreaterThan(open[0]);
      const kept = [...lines.slice(0, open[0]), ...lines.slice(close[0] + 1)];
      const marked = kept.filter((l) => / # 6a-2 workspace mode( \(.*\))?$/.test(l));
      // Round 3: the marked lines are pinned by their text, in order (a new one fails here until it is reviewed).
      expect(marked).toEqual([
        "if [ \"$WS_MODE\" = 0 ]; then  # 6a-2 workspace mode (single-repo mode below, unchanged and not indented, up to its \"fi\")",
        "fi  # 6a-2 workspace mode (end of single-repo mode)",
        "  [ \"$WS_MODE\" = 1 ] && is_gate=0  # 6a-2 workspace mode (W2.8: no exempt file)",
        "  if [ \"$WS_MODE\" = 1 ] && [ -n \"$w\" ]; then  # 6a-2 workspace mode (W2.8: no drift.yml exception, a B2 grant FAILs)",
        "    r=$(printf '%s\\n' \"$w\" | sed -n 1p); sfail \"$p\" \"grants write access to checks, statuses, issues, pull-requests, actions or security-events (line ${r%%$TB*})\"; w=\"\"  # 6a-2 workspace mode",
        "  fi  # 6a-2 workspace mode",
        "[ \"$WS_MODE\" = 1 ] && trap 'rm -f \"$SPOOF_TMP\"; rm -rf -- \"$WS_T\"' EXIT  # 6a-2 workspace mode",
        "    [ \"$WS_MODE\" = 1 ] && changed=1  # 6a-2 workspace mode (W2.8: every app workflow gets every check)",
        "[ \"$WS_MODE\" = 1 ] && ws_recheck  # 6a-2 workspace mode (W2.2: last, after every other check)",
      ]);
      return kept.filter((l) => !marked.includes(l)).join("\n");
    };
    expect(undo4ie(strip(undo6a2(CHECK_SH)))).toEqual(strip(at4cb("scripts/gate-check.sh")));
  });


  it("TM33 AC17 (G2): the no-server-time warning is the one gate-report.sh had at 2ba244c", () => {
    const warn = "::warning::gate-report: no GitHub server time available; this failure gets the lowest order key";
    expect(REPORT_SH).toContain(warn.replace("::warning::gate-report: ", ""));
    expect(at4cb("scripts/gate-report.sh")).toContain(warn.replace("::warning::gate-report: ", ""));
  });

  it.each(["gate output missing", "gate did not run (judge job: cancelled)", "gate-check: FAIL", "gate failed before its verdict"])(
    "TM34 AC18: the 4ca title %s is in gate-report.sh at 2ba244c",
    (title) => {
      expect(at4cb("scripts/gate-report.sh")).toContain(`"${title}"`.replace(/"gate did not run \(judge job: cancelled\)"/, "gate did not run (judge job: $RESULT)"));
    },
  );
});
