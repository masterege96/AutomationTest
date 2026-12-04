// Task 4ca: the merge-gate check posted by the person's GitHub App. Static checks on .github/workflows/gate.yml (AC1-AC7,
// AC9 messages) and fixture tests for scripts/gate-report.sh (AC5, AC7-AC13). Brief: tasks/4ca/TASK_BRIEF.md
// (Definitions, ACs; the devops-cicd Handoff entry "contract for qa-test" gives the gate-report.sh interface).
//
// Fixtures: gate-report.sh runs with a stub `gh` first on PATH (a bash script in the OS temp dir). The stub records
// every call (arguments NUL-separated, and a copy of the `-F output[text]=@<file>` file) and answers from files in
// its directory, already in the shape the script's `--jq` filter would print (the contract: TSV lines, an id, a
// header block). No network, no real token: GH_TOKEN and a PEM-shaped key are random values made at run time, and
// the tests check that neither reaches a call, the check text or the script's output.
// Parts of gate.yml's own run: blocks (the judge's output writing and read-time parsing) are run in bash the same way.
// On Windows, Git Bash is called explicitly (%ProgramFiles%\Git\bin\bash.exe); elsewhere `bash`.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { APP_JOBS, commands, isTokenStep, JUDGE_JOB, jobHead, jobsOf, runBlocks, type Step, stepsOf, stripComment, TOKEN_ACTION, PINNED_ACTION_COMMIT } from "./gate-yml";

const ROOT = process.cwd();
const posix = (p: string) => p.split("\\").join("/");
const BASH =
  process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";
const REPORT = posix(join(ROOT, "scripts", "gate-report.sh"));
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";

const GATE_YML = readFileSync(join(ROOT, ".github", "workflows", "gate.yml"), "utf8").replace(/\r\n/g, "\n");
const JOBS = jobsOf(GATE_YML);
const steps = (j: string): Step[] => stepsOf(JOBS[j] ?? []);
const jobText = (j: string) => (JOBS[j] ?? []).join("\n");
const jobCode = (j: string) => (JOBS[j] ?? []).map(stripComment).join("\n");
const stepNamed = (j: string, re: RegExp) => steps(j).find((s) => re.test(s.name));

const temps: string[] = [];
afterAll(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

// =====================================================================================================
// A. gate.yml static checks (AC1-AC7, AC9)
// =====================================================================================================

describe("gate.yml: the App jobs (task 4ca AC1-AC7, AC9 static)", () => {
  it("AC1: one workflow, pull_request_target only (six types), workflow permissions contents/pull-requests read, concurrency unchanged", () => {
    expect(GATE_YML).toMatch(/^on:\n {2}pull_request_target:\n(?: {4}#.*\n)* {4}types: \[opened, synchronize, reopened, labeled, unlabeled, edited\]\npermissions:\n/m);
    expect(GATE_YML).not.toMatch(/^\s+(pull_request|push|workflow_run|workflow_dispatch|schedule|workflow_call):/m);
    const perms = GATE_YML.match(/^permissions:\n((?: {2}.*\n)+)/m)?.[1] ?? "";
    expect(perms.split("\n").map(stripComment).map((l) => l.trim()).filter(Boolean)).toEqual(["contents: read", "pull-requests: read"]);
    expect(GATE_YML).toMatch(/^concurrency:\n {2}group: merge-gate-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true\n/m);
  });

  it("AC2/AC3 (4cb AC1): exactly three jobs; the judge (gate-run) has no environment, needs, secret or App variable", () => {
    expect(Object.keys(JOBS)).toEqual([JUDGE_JOB, ...APP_JOBS]);
    const judge = jobCode(JUDGE_JOB);
    expect(judge).not.toMatch(/^ {4}(environment|needs|if):/m);
    expect(judge).not.toMatch(/secrets\.|vars\.GATE_APP_|GATE_APP_|create-github-app-token/i);
    // No other job id or name contains merge-gate (Definitions, Gate jobs).
    for (const j of APP_JOBS) {
      expect(j).not.toMatch(/merge-gate|^gate$/);
      expect(jobHead(JOBS[j] ?? [])).not.toMatch(/^ {4}name:/m);
    }
  });

  it("AC3: exactly gate-open and gate-report declare environment: merge-gate; no other environment: in the file", () => {
    for (const j of APP_JOBS) expect(jobHead(JOBS[j] ?? []), j).toMatch(/^ {4}environment: merge-gate\s*$/m);
    const envLines = GATE_YML.split("\n").map(stripComment).filter((l) => /^\s*environment:/.test(l));
    expect(envLines).toEqual(["    environment: merge-gate", "    environment: merge-gate"]);
  });

  // (Error texts may name GATE_APP_PRIVATE_KEY; only its value, secrets.GATE_APP_PRIVATE_KEY, is restricted.)
  it("AC3: GATE_APP_PRIVATE_KEY only as the token step's private-key input; GATE_APP_ID only in the App jobs' token, id-check and report steps", () => {
    const keyLines: string[] = [];
    const idSteps: string[] = [];
    for (const [j, lines] of Object.entries(JOBS)) {
      for (const s of stepsOf(lines)) {
        for (const l of s.text.split("\n").map(stripComment)) {
          if (/secrets\.|\$\{\{[^}]*GATE_APP_PRIVATE_KEY/.test(l)) {
            expect(isTokenStep(s), `${j}/${s.name}`).toBe(true);
            keyLines.push(l.trim());
          }
        }
        if (/vars\.GATE_APP_ID|\$GATE_APP_ID/.test(s.text)) idSteps.push(`${j}/${s.name}`);
      }
      expect(jobHead(lines)).not.toMatch(/GATE_APP_/);
    }
    expect(keyLines).toEqual(["private-key: ${{ secrets.GATE_APP_PRIVATE_KEY }}", "private-key: ${{ secrets.GATE_APP_PRIVATE_KEY }}"]);
    // Deviation (1) of the devops-cicd Handoff: the public App id also reaches the "App id is set" steps (AC9 names a
    // missing id) and the report step (AC10/AC12 compare app.id). Nothing else.
    expect(idSteps).toEqual([
      "gate-open/App id is set",
      "gate-open/App token (checks write, this repository only)",
      "gate-report/App id is set",
      "gate-report/App token (checks write, this repository only)",
      "gate-report/Report the verdict on the App check",
    ]);
    for (const j of APP_JOBS) {
      for (const s of steps(j).filter((st) => /GATE_APP_ID/.test(st.text))) {
        for (const l of s.text.split("\n").filter((x) => /GATE_APP_ID/.test(x) && /\$\{\{/.test(x))) {
          expect(l.trim()).toMatch(/^(GATE_APP_ID|app-id): \$\{\{ vars\.GATE_APP_ID \}\}$/);
        }
      }
    }
  });

  it("AC3 (F1): no ${{ }} expression inside any run: block of gate-open or gate-report", () => {
    for (const j of APP_JOBS) {
      const blocks = runBlocks(JOBS[j] ?? []);
      expect(blocks.length, j).toBeGreaterThan(0);
      for (const b of blocks) expect(b, `${j} run block`).not.toContain("${{");
    }
    // The reader finds every run: line of the jobs (no run: hidden from runBlocks).
    for (const j of APP_JOBS) {
      expect(runBlocks(JOBS[j] ?? []).length).toBe((jobText(j).match(/^\s*(?:- )?run:/gm) ?? []).length);
    }
  });

  it("AC3 (F1): the App jobs never reference the head ref, head repo, title, body or labels, nor github.sha", () => {
    for (const j of APP_JOBS) {
      const t = jobCode(j);
      expect(t, j).not.toMatch(/head\.ref|head_ref|head\.repo|pull_request\.title|pull_request\.body|\.labels|github\.sha\b|github\.event\.pull_request\.user/);
      expect(t, j).not.toMatch(/github\.event\.(issue|comment|review|head_commit|commits)/);
    }
  });

  it("AC3: the App jobs never check out, fetch or run the PR; gate-report checks out main (no ref, pinned, no credentials)", () => {
    for (const j of APP_JOBS) {
      for (const s of steps(j)) {
        for (const c of commands(s.text)) {
          expect(c, `${j}/${s.name}`).not.toMatch(/\bgit\b|refs\/pull|refs\/pr\b|\bcurl\b|\bwget\b|\b(npm|npx|node|yarn|pnpm|python3?|eval|source)\b/);
        }
      }
    }
    expect(steps("gate-open").some((s) => /actions\/checkout/.test(s.text))).toBe(false);
    const co = steps("gate-report").filter((s) => /uses:\s*actions\/checkout@/.test(s.text));
    expect(co).toHaveLength(1);
    expect(steps("gate-report")[0]).toEqual(co[0]);
    expect(co[0].text).toMatch(/uses: actions\/checkout@[0-9a-f]{40} #/);
    expect(co[0].text).not.toMatch(/^\s+ref:|^\s+repository:|^\s+path:/m);
    expect(co[0].text).toMatch(/^\s+persist-credentials: false\s*$/m);
    // Same pinned checkout as the judge's.
    const pin = (t: string) => t.match(/actions\/checkout@([0-9a-f]{40})/)?.[1];
    expect(pin(co[0].text)).toBe(pin(jobText(JUDGE_JOB)));
    const report = stepNamed("gate-report", /Report the verdict/);
    expect(report?.text).toMatch(/^\s+run: bash scripts\/gate-report\.sh\s*$/m);
  });

  it("AC4 (b): each token step: the pinned action, owner and repositories set, only permission-checks: write, no skip-token-revoke", () => {
    for (const j of APP_JOBS) {
      const tok = steps(j).filter(isTokenStep);
      expect(tok, j).toHaveLength(1);
      const t = tok[0].text;
      expect(t).toMatch(new RegExp(`uses: ${TOKEN_ACTION.replace("/", "\\/")}@${PINNED_ACTION_COMMIT} # v\\d+\\.\\d+\\.\\d+\\s*$`, "m"));
      expect(t).toMatch(/^\s+id: token\s*$/m);
      const w = t.split("\n");
      const i = w.findIndex((l) => /^\s+with:\s*$/.test(l));
      expect(i).toBeGreaterThan(0);
      const inputs = w
        .slice(i + 1)
        .map(stripComment)
        .filter((l) => l.trim() !== "")
        .map((l) => l.trim());
      expect(inputs).toEqual([
        "app-id: ${{ vars.GATE_APP_ID }}",
        "private-key: ${{ secrets.GATE_APP_PRIVATE_KEY }}",
        "owner: ${{ github.repository_owner }}",
        "repositories: ${{ github.event.repository.name }}",
        "permission-checks: write",
      ]);
      expect(t).not.toMatch(/skip-token-revoke|continue-on-error|^\s+if:/m);
    }
  });

  it("AC4 (c): the App jobs use no cache or artifact; only actions/checkout (gate-report) and the token action", () => {
    for (const j of APP_JOBS) {
      const t = jobCode(j);
      expect(t).not.toMatch(/actions\/cache|^\s+cache:|upload-artifact|download-artifact|GITHUB_STEP_SUMMARY|GITHUB_ENV|GITHUB_PATH/m);
      const actions = [...t.matchAll(/uses:\s*([^@\s]+)@/g)].map((m) => m[1]);
      expect(actions).toEqual(j === "gate-report" ? ["actions/checkout", TOKEN_ACTION] : [TOKEN_ACTION]);
    }
    expect(GATE_YML).not.toMatch(/actions\/cache|upload-artifact|download-artifact/);
  });

  // Task 4cb AC13: gate-report also gets actions: read (the runs lookup), nothing else.
  it("AC4 (4cb AC13): job permissions: gate-open {} and gate-report exactly contents: read, actions: read; no write scope for GITHUB_TOKEN anywhere", () => {
    expect(jobHead(JOBS["gate-open"] ?? [])).toMatch(/^ {4}permissions: \{\}\s*$/m);
    expect(jobText("gate-report")).toMatch(/^ {4}permissions:\n {6}contents: read\n {6}actions: read\n {4}\S/m);
    for (const j of APP_JOBS) expect(jobHead(JOBS[j] ?? [])).not.toMatch(/write/);
  });

  it("AC4: the token is never echoed, written to a file, a job output or a summary: only GH_TOKEN env of the step that calls gh", () => {
    const uses = GATE_YML.split("\n").filter((l) => /steps\.token\.outputs/.test(l));
    expect(uses.map((l) => l.trim())).toEqual(["GH_TOKEN: ${{ steps.token.outputs.token }}", "GH_TOKEN: ${{ steps.token.outputs.token }}"]);
    for (const j of APP_JOBS) {
      for (const b of runBlocks(JOBS[j] ?? [])) expect(b).not.toMatch(/GH_TOKEN|token\b.*>>|GITHUB_OUTPUT.*token/i);
      const outputs = jobHead(JOBS[j] ?? []).match(/^ {4}outputs:\n((?: {6}.*\n?)*)/m)?.[1] ?? "";
      expect(outputs).not.toMatch(/token/i);
    }
    expect(jobHead(JOBS["gate-open"] ?? [])).toMatch(/^ {4}outputs:\n {6}check_id: \$\{\{ steps\.open\.outputs\.check_id \}\}\s*$/m);
    expect(jobHead(JOBS["gate-report"] ?? [])).not.toMatch(/^ {4}outputs:/m);
  });

  it("AC5/AC6: gate-open starts at once (no needs) and creates the check on the PR head (not github.sha), in_progress, order key <run>.<attempt>.pending", () => {
    const head = jobHead(JOBS["gate-open"] ?? []);
    expect(head).not.toMatch(/^ {4}(needs|if):/m);
    const open = stepNamed("gate-open", /Open the App check/);
    expect(open?.text).toMatch(/^\s+HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\s*$/m);
    const post = commands(open?.text ?? "").find((c) => /gh api --method POST/.test(c)) ?? "";
    expect(post).toMatch(/"repos\/\$GITHUB_REPOSITORY\/check-runs"/);
    for (const f of [
      "-f name=merge-gate",
      '-f head_sha="$HEAD_SHA"',
      "-f status=in_progress",
      '-f external_id="$GITHUB_RUN_ID.$GITHUB_RUN_ATTEMPT.pending"',
      '-f details_url="$run_url"',
    ]) {
      expect(post, f).toContain(f);
    }
    expect(post).not.toMatch(/--input|conclusion=/);
    expect(open?.text).toContain('run_url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"');
    expect(open?.text).toMatch(/\[\[ "\$HEAD_SHA" =~ \^\[0-9a-f\]\{40\}\$ \]\]/);
    expect(open?.text).toMatch(/\[\[ "\$id" =~ \^\[0-9\]\+\$ \]\]/);
    expect(open?.text).toContain('echo "check_id=$id" >> "$GITHUB_OUTPUT"');
    // The judge doesn't wait for the open job either.
    expect(jobHead(JOBS[JUDGE_JOB] ?? [])).not.toMatch(/needs:/);
  });

  it("AC7: gate-report needs both jobs, runs always, and gets every value through env: (judge result, attempt, read time, base64 output)", () => {
    const head = jobHead(JOBS["gate-report"] ?? []);
    expect(head).toMatch(/^ {4}needs: \[gate-open, gate-run\]\s*$/m);
    expect(head).toMatch(/^ {4}if: always\(\)\s*$/m);
    const report = stepNamed("gate-report", /Report the verdict/);
    const env = (report?.text ?? "").split("\n").filter((l) => /^ {10}[A-Z0-9_]+:/.test(l)).map((l) => l.trim());
    expect(env).toEqual([
      "GH_TOKEN: ${{ steps.token.outputs.token }}",
      "GATE_APP_ID: ${{ vars.GATE_APP_ID }}",
      "PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}",
      "OPEN_CHECK_ID: ${{ needs.gate-open.outputs.check_id }}",
      "JUDGE_RESULT: ${{ needs.gate-run.result }}",
      "JUDGE_ATTEMPT: ${{ needs.gate-run.outputs.result_attempt }}",
      "JUDGE_READ_TIME: ${{ needs.gate-run.outputs.read_time }}",
      "JUDGE_OUTPUT_B64: ${{ needs.gate-run.outputs.gate_output_b64 }}",
      // Task 4cb AC13a: the workflow token for the runs lookup, under a name gh never reads by itself.
      "RUNS_READ_TOKEN: ${{ github.token }}",
    ]);
    // The judge's job outputs: exactly these three, each from a trusted step's output.
    const outs = jobText(JUDGE_JOB).match(/^ {4}outputs:\n((?: {6}.*\n)+)/m)?.[1] ?? "";
    expect(outs.split("\n").filter(Boolean).map((l) => l.trim())).toEqual([
      "read_time: ${{ steps.read.outputs.read_time }}",
      "result_attempt: ${{ steps.gate.outputs.result_attempt }}",
      "gate_output_b64: ${{ steps.gate.outputs.gate_output_b64 }}",
    ]);
    const gate = stepsOf(JOBS[JUDGE_JOB] ?? []).find((s) => /^\s+id: gate\s*$/m.test(s.text));
    expect(gate?.text).toContain('echo "gate_output_b64=$(base64 -w0 < "$out")" >> "$GITHUB_OUTPUT"');
    expect(gate?.text).toContain('echo "result_attempt=$GITHUB_RUN_ATTEMPT" >> "$GITHUB_OUTPUT"');
    // Nothing else writes the step's outputs, and no raw gate-check text goes to GITHUB_OUTPUT.
    expect((gate?.text.match(/GITHUB_OUTPUT/g) ?? []).length).toBe(2);
  });

  it("AC9: both App jobs check the App id and name a failed token step with the fixed error, never a value", () => {
    for (const j of APP_JOBS) {
      const ss = steps(j);
      const idStep = ss.findIndex((s) => s.name === "App id is set");
      const tokStep = ss.findIndex(isTokenStep);
      const errStep = ss.findIndex((s) => s.name === "Token error");
      expect(idStep, j).toBeGreaterThanOrEqual(0);
      expect(tokStep).toBe(idStep + 1);
      expect(errStep).toBe(tokStep + 1);
      const id = ss[idStep].text;
      expect(id).toMatch(/\[\[ "\$GATE_APP_ID" =~ \^\[1-9\]\[0-9\]\*\$ \]\]/);
      expect(id).toContain("::error::could not get a GitHub App token for merge-gate (GATE_APP_ID is missing or not a number");
      const err = ss[errStep].text;
      expect(err).toMatch(/^\s+if: failure\(\) && steps\.token\.outcome == 'failure'\s*$/m);
      expect(err).toContain("::error::could not get a GitHub App token for merge-gate (GATE_APP_PRIVATE_KEY is missing or not a valid private key");
      for (const s of [ss[idStep], ss[errStep]]) {
        for (const c of commands(s.text).filter((x) => /echo/.test(x))) expect(c).not.toMatch(/\$GATE_APP_ID|\$\{?GATE_APP_PRIVATE_KEY|\$GH_TOKEN/);
      }
    }
    expect(GATE_YML).not.toMatch(/continue-on-error/);
  });
});

// =====================================================================================================
// B. gate.yml's own shell, run in bash: judge output writing (AC7, F2) and the read time (Definitions)
// =====================================================================================================

/** The lines of a run: block from the first line matching `from` to the first matching `to`, de-indented. */
function snippet(text: string, from: RegExp, to: RegExp): string {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => from.test(l));
  const j = lines.findIndex((l, k) => k >= i && to.test(l));
  if (i < 0 || j < 0) throw new Error(`gate.yml snippet ${from} .. ${to} not found`);
  const part = lines.slice(i, j + 1);
  const ind = Math.min(...part.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return part.map((l) => l.slice(ind)).join("\n") + "\n";
}
/** GITHUB_OUTPUT as the runner reads it: key=value lines, or key<<DELIM ... DELIM. */
function parseOutputs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === "") continue;
    const h = l.match(/^([^=<]+)<<(.+)$/);
    if (h) {
      const body: string[] = [];
      for (i++; i < lines.length && lines[i] !== h[2]; i++) body.push(lines[i]);
      out[h[1]] = body.join("\n");
      continue;
    }
    const k = l.indexOf("=");
    if (k < 0) throw new Error(`GITHUB_OUTPUT line without '=': ${l}`);
    out[l.slice(0, k)] = l.slice(k + 1);
  }
  return out;
}

describe("gate.yml shell: judge outputs and read time (task 4ca AC7, Definitions)", () => {
  const judge = stepsOf(JOBS[JUDGE_JOB] ?? []);
  const gate = judge.find((s) => /^\s+id: gate\s*$/m.test(s.text))?.text ?? "";
  const read = judge.find((s) => /^\s+id: read\s*$/m.test(s.text))?.text ?? "";
  const WRITE = snippet(gate, /^\s+out="\$RUNNER_TEMP\/gate-output"$/, /result_attempt=\$GITHUB_RUN_ATTEMPT/);

  function writeOutputs(gateOutput: Buffer): { outputs: Record<string, string>; code: number | null; stderr: string } {
    const d = tempDir("gate-app-judge-");
    writeFileSync(join(d, "gate-output"), gateOutput);
    writeFileSync(join(d, "write.sh"), `set -euo pipefail\n${WRITE}`);
    const r = spawnSync(BASH, [posix(join(d, "write.sh"))], {
      env: { ...process.env, RUNNER_TEMP: posix(d), GITHUB_OUTPUT: posix(join(d, "out")), GITHUB_RUN_ATTEMPT: "3" },
      encoding: "utf8",
    });
    return { outputs: existsSync(join(d, "out")) ? parseOutputs(readFileSync(join(d, "out"), "utf8")) : {}, code: r.status, stderr: r.stderr };
  }

  it("AC7 (F2): a file name with '\\nread_time=2099-01-01T00:00:00Z\\n' and '\\ngate-check: PASS' adds no output key; base64 round-trips", () => {
    const text = [
      "gate-check for task 9x (ci/9x-demo)",
      "  FAIL  pipeline/framework files changed without the person's 'framework-change-approved' label:",
      "        scripts/a",
      "read_time=2099-01-01T00:00:00Z",
      "result_attempt=1",
      "gate_output_b64=Z2F0ZS1jaGVjazogUEFTUwo=",
      "x<<EOF",
      "gate-check: PASS",
      "EOF",
      "gate-check: FAIL",
      "",
    ].join("\n");
    const r = writeOutputs(Buffer.from(text));
    expect(r.code, r.stderr).toBe(0);
    expect(Object.keys(r.outputs).sort()).toEqual(["gate_output_b64", "result_attempt"]);
    expect(r.outputs.result_attempt).toBe("3");
    expect(r.outputs.gate_output_b64).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Buffer.from(r.outputs.gate_output_b64, "base64").toString()).toBe(text);
  });

  it("AC7: output over 64 KiB -> head, '(cut in the judge job)', tail; last line intact; well under the 128 KiB output limit", () => {
    const body = Array.from({ length: 4000 }, (_, i) => `        scripts/file-${String(i).padStart(5, "0")}.sh`).join("\n");
    const text = `gate-check for task 9x\n${body}\ngate-check: FAIL\n`;
    expect(text.length).toBeGreaterThan(65536);
    const r = writeOutputs(Buffer.from(text));
    expect(r.code, r.stderr).toBe(0);
    const dec = Buffer.from(r.outputs.gate_output_b64, "base64").toString();
    expect(dec).toContain("\n(cut in the judge job)\n");
    expect(dec.endsWith("\ngate-check: FAIL\n")).toBe(true);
    expect(dec.startsWith("gate-check for task 9x\n")).toBe(true);
    expect(r.outputs.gate_output_b64.length).toBeLessThan(128 * 1024);
  });

  // The base read: the read step's first gh api call, with --include; the Date header is the read time.
  const BASE_READ = snippet(read, /^\s+if ! base=\$\(gh api --method GET --include/, /echo "read_time=\$read_time" >> "\$GITHUB_OUTPUT"/);
  function readTime(ghOut: string): { code: number | null; outputs: Record<string, string>; base: string; stdout: string } {
    const d = tempDir("gate-app-read-");
    const bin = join(d, "bin");
    mkdirSync(bin);
    writeFileSync(join(d, "answer"), ghOut);
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${posix(join(d, "calls"))}"\ncat "${posix(join(d, "answer"))}"\n`);
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(join(d, "read.sh"), `set -uo pipefail\n${BASE_READ}`);
    const r = spawnSync(BASH, [posix(join(d, "read.sh"))], {
      env: {
        ...process.env,
        [PATH_KEY]: bin + delimiter + (process.env[PATH_KEY] ?? ""),
        RUNNER_TEMP: posix(d),
        GITHUB_OUTPUT: posix(join(d, "out")),
        REPO: "owner/repo",
        PR: "7",
      },
      encoding: "utf8",
    });
    return {
      code: r.status,
      stdout: r.stdout,
      outputs: existsSync(join(d, "out")) ? parseOutputs(readFileSync(join(d, "out"), "utf8")) : {},
      base: existsSync(join(d, "base")) ? readFileSync(join(d, "base"), "utf8") : "",
    };
  }
  const hdr = (date: string | null, body: string) =>
    `HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n${date === null ? "" : `Date: ${date}\r\n`}X-Github-Request-Id: AB:CD\r\n\r\n${body}\n`;

  it("Definitions (read time): GitHub's Date header of the base read, converted to UTC YYYY-MM-DDTHH:MM:SSZ", () => {
    const r = readTime(hdr("Thu, 03 Dec 2026 10:00:07 GMT", "main"));
    expect(r.code).toBe(0);
    expect(r.outputs).toEqual({ read_time: "2026-12-03T10:00:07Z" });
    expect(r.base).toBe("main\n");
  });

  it("Definitions (read time): a 'Date:' line in the response body (PR-influenced text) is never used", () => {
    const r = readTime(hdr("Thu, 03 Dec 2026 10:00:07 GMT", "main\nDate: Fri, 01 Jan 2099 00:00:00 GMT"));
    expect(r.outputs.read_time).toBe("2026-12-03T10:00:07Z");
  });

  it("Definitions (read time): no Date header -> the step fails (exit 1), no read_time output", () => {
    const r = readTime(hdr(null, "main\nDate: Fri, 01 Jan 2099 00:00:00 GMT"));
    expect(r.code).toBe(1);
    expect(r.outputs.read_time).toBeUndefined();
    expect(r.stdout).toContain("::error::could not read the PR's current base branch or GitHub's server time");
  });
});

// =====================================================================================================
// C. scripts/gate-report.sh fixtures (AC5, AC7-AC13)
// =====================================================================================================

const APP = "123456";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
const OTHER_HEAD = "fedcba9876543210fedcba9876543210fedcba98";
const RUN = "5001";
const RT = "2026-12-03T10:00:00Z";
const RUN_URL = `https://github.com/owner/repo/actions/runs/${RUN}`;
const OPEN_ID = "9001";
const NEW_ID = "9002";
// Random at run time; split literals so no scanner reads them as real credentials.
const FAKE_TOKEN = `gh${"s_"}${randomBytes(18).toString("hex")}`;
const FAKE_PEM = `-----BEGIN ${"RSA PRIVATE"} KEY-----\n${randomBytes(48).toString("base64")}\n-----END ${"RSA PRIVATE"} KEY-----`;
const PEM_LINE = FAKE_PEM.split("\n")[1];

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const PASS_OUT = "gate-check for task 9x (ci/9x-demo)\n  PASS  specs/9x/security-gate.md: PASS\n  PASS  specs/9x/review.md: APPROVE\ngate-check: PASS\n";
const FAIL_OUT = "gate-check for task 9x (ci/9x-demo)\n  FAIL  specs/9x/review.md was not committed on this branch\ngate-check: FAIL\n";

type Answer = string | { err: string };
interface Fixture {
  env?: Record<string, string | undefined>;
  open?: Answer; // GET check-runs/<id>: "<app>\t<name>\t<head>\t<external_id>"
  post?: Answer; // POST check-runs: the new id
  rate?: Answer; // GET --include rate_limit: header block
  list?: Answer; // GET commits/<head>/check-runs: "<id>\t<app>\t<name>\t<head_sha>\t<status>\t<external_id>" lines (task 4cb AC9)
  patch?: Answer;
}
interface Call {
  args: string[];
  text?: string;
}
interface Report {
  code: number | null;
  stdout: string;
  stderr: string;
  calls: Call[];
}
const ownOpen = (ext = `${RUN}.1.pending`, app = APP, name = "merge-gate", head = HEAD) => `${app}\t${name}\t${head}\t${ext}\n`;
// Task 4cb AC9: the listing's --jq has 6 fields (id, app.id, name, head_sha, status, external_id). The 4ca rows give
// id, app and external_id; name and head are this head's merge-gate, status follows the key (pending -> in_progress).
const listOf = (...rows: [string, string, string][]) =>
  rows.map(([id, app, ext]) => [id, app, "merge-gate", HEAD, ext.endsWith(".pending") ? "in_progress" : "completed", ext].join("\t")).join("\n") +
  (rows.length ? "\n" : "");
const DATE_HDR = "HTTP/2.0 200 OK\r\nDate: Thu, 03 Dec 2026 10:00:05 GMT\r\nContent-Type: application/json\r\n\r\n5000\n";

const STUB = `#!/usr/bin/env bash
D="$(cd "$(dirname "$0")" && pwd)"
n=$(( $(ls "$D/calls" | wc -l) + 1 )); f="$D/calls/$(printf '%04d' "$n")"
printf '%s\\0' "$@" > "$f.args"
[ "$1" = api ] || { echo "gh stub: unexpected call" >&2; exit 98; }
m=""; prev=""
for a in "$@"; do
  [ "$prev" = --method ] && m="$a"
  case "$a" in "output[text]=@"*) cp "\${a#"output[text]=@"}" "$f.text" ;; esac
  prev="$a"
done
case "$m $*" in
  PATCH*) k=patch ;;
  POST*) k=post ;;
  *rate_limit*) k=rate ;;
  *"/commits/"*"/check-runs"*) k=list ;;
  *"/check-runs/"*) k=open ;;
  *) echo "gh stub: unexpected api call" >&2; exit 98 ;;
esac
if [ -f "$D/$k.err" ]; then cat "$D/$k.err" >&2; exit 1; fi
[ -f "$D/$k.out" ] && cat "$D/$k.out"
exit 0
`;

function report(fx: Fixture = {}): Report {
  const d = tempDir("gate-report-");
  const bin = join(d, "bin");
  mkdirSync(join(bin, "calls"), { recursive: true });
  writeFileSync(join(bin, "gh"), STUB);
  chmodSync(join(bin, "gh"), 0o755);
  const answers: Record<string, Answer | undefined> = {
    open: fx.open ?? ownOpen(),
    post: fx.post ?? `${NEW_ID}\n`,
    rate: fx.rate ?? DATE_HDR,
    list: fx.list ?? listOf([OPEN_ID, APP, `${RUN}.1.pending`]),
    patch: fx.patch,
  };
  for (const [k, a] of Object.entries(answers)) {
    if (a === undefined) continue;
    if (typeof a === "string") writeFileSync(join(bin, `${k}.out`), a);
    else writeFileSync(join(bin, `${k}.err`), `${a.err}\n`);
  }
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(GH_|GITHUB_|GATE_|JUDGE_|PR_|OPEN_CHECK)/i.test(k)) env[k] = v;
  Object.assign(env, {
    [PATH_KEY]: bin + delimiter + (process.env[PATH_KEY] ?? ""),
    TMPDIR: posix(d),
    GH_TOKEN: FAKE_TOKEN,
    GATE_APP_PRIVATE_KEY: FAKE_PEM, // never an input of the script; proves it isn't echoed from the environment
    GATE_APP_ID: APP,
    PR_HEAD_SHA: HEAD,
    OPEN_CHECK_ID: OPEN_ID,
    JUDGE_RESULT: "success",
    JUDGE_ATTEMPT: "1",
    JUDGE_READ_TIME: RT,
    JUDGE_OUTPUT_B64: b64(PASS_OUT),
    GITHUB_REPOSITORY: "owner/repo",
    GITHUB_RUN_ID: RUN,
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_SERVER_URL: "https://github.com",
  });
  for (const [k, v] of Object.entries(fx.env ?? {})) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  const r = spawnSync(BASH, [REPORT], { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 60_000 });
  const callDir = join(bin, "calls");
  const calls = readdirSync(callDir)
    .filter((f) => f.endsWith(".args"))
    .sort()
    .map((f) => {
      const args = readFileSync(join(callDir, f), "utf8").split("\0");
      args.pop();
      const t = join(callDir, f.replace(/\.args$/, ".text"));
      return { args, text: existsSync(t) ? readFileSync(t, "utf8") : undefined };
    });
  return { code: r.status, stdout: (r.stdout ?? "").replace(/\r\n/g, "\n"), stderr: r.stderr ?? "", calls };
}

const methodOf = (c: Call) => c.args[c.args.indexOf("--method") + 1];
const pathOf = (c: Call) => c.args.find((a, i) => i > 0 && !a.startsWith("-") && !["--method", "--jq", "-f", "-F"].includes(c.args[i - 1])) ?? "";
/** The -f / -F fields of a call, in order (key -> value; -F's @file stays as given). */
function fields(c: Call): Record<string, string> {
  const out: Record<string, string> = {};
  c.args.forEach((a, i) => {
    if (i > 0 && (c.args[i - 1] === "-f" || c.args[i - 1] === "-F")) {
      const k = a.indexOf("=");
      out[a.slice(0, k)] = a.slice(k + 1);
    }
  });
  return out;
}
const patches = (r: Report) => r.calls.filter((c) => methodOf(c) === "PATCH");
const posts = (r: Report) => r.calls.filter((c) => methodOf(c) === "POST");
function completed(r: Report): { id: string; f: Record<string, string>; text: string } {
  const p = patches(r);
  expect(p, `${r.stdout}\n${r.stderr}`).toHaveLength(1);
  return { id: pathOf(p[0]).replace(/^repos\/owner\/repo\/check-runs\//, ""), f: fields(p[0]), text: p[0].text ?? "" };
}
/** The check was completed with this conclusion and title, and the script exited with `code`. */
function expectVerdict(r: Report, conclusion: "success" | "failure", title: string, code: number) {
  const c = completed(r);
  expect(c.f.conclusion, r.stdout).toBe(conclusion);
  expect(c.f["output[title]"], r.stdout).toBe(title);
  expect(r.code, `${r.stdout}\n${r.stderr}`).toBe(code);
  return c;
}
/** Nothing secret or PR-derived leaked; every call is gh api with an explicit method and -f/-F fields only. */
function expectClean(r: Report, prText: string[] = []) {
  const all = [r.stdout, r.stderr, ...r.calls.flatMap((c) => [...c.args, c.text ?? ""])].join("\n");
  for (const s of [FAKE_TOKEN, PEM_LINE, "PRIVATE KEY"]) expect(all.includes(s), `leaked ${s.slice(0, 12)}...`).toBe(false);
  for (const s of prText) expect(r.stdout + r.stderr, `PR text in the log: ${s}`).not.toContain(s);
  for (const c of r.calls) {
    expect(c.args[0]).toBe("api");
    expect(["GET", "POST", "PATCH"]).toContain(methodOf(c));
    expect(c.args).not.toContain("--input");
    expect(c.args).not.toContain("--raw-field");
    expect(c.args).not.toContain("--field");
  }
}

describe("gate-report.sh: verdict (task 4ca AC5, AC7, AC8)", () => {
  it("AC7: judge success, same attempt, last line PASS -> success with the read time as order key; check opened by this run reused", () => {
    const r = report();
    const c = expectVerdict(r, "success", "gate-check: PASS", 0);
    expect(c.id).toBe(OPEN_ID);
    expect(posts(r)).toHaveLength(0);
    expect(c.f.external_id).toBe(`${RUN}.1.${RT}`);
    expect(c.f.details_url).toBe(RUN_URL);
    for (const s of [`Run: ${RUN_URL}`, `Read time: ${RT}`, `Head: ${HEAD}`, "Verdict: success (gate-check: PASS)"]) expect(c.f["output[summary]"]).toContain(s);
    expect(c.text).toContain("  PASS  specs/9x/review.md: APPROVE\ngate-check: PASS\n");
    // The open check is read back first (AC10), then the head's App checks are listed (AC12), then the PATCH.
    expect(r.calls.map((x) => `${methodOf(x)} ${pathOf(x)}`)).toEqual([
      `GET repos/owner/repo/check-runs/${OPEN_ID}`,
      `GET repos/owner/repo/commits/${HEAD}/check-runs?check_name=merge-gate&filter=all&per_page=100`,
      `PATCH repos/owner/repo/check-runs/${OPEN_ID}`,
    ]);
    expectClean(r);
  });

  it("AC5: no check from the open job -> the report creates its own on the PR head (in_progress, <run>.<attempt>.pending, run URL), then completes it", () => {
    const r = report({ env: { OPEN_CHECK_ID: "" }, list: listOf([NEW_ID, APP, `${RUN}.1.pending`]) });
    const p = posts(r);
    expect(p).toHaveLength(1);
    expect(pathOf(p[0])).toBe("repos/owner/repo/check-runs");
    const f = fields(p[0]);
    expect(f).toMatchObject({ name: "merge-gate", head_sha: HEAD, status: "in_progress", external_id: `${RUN}.1.pending`, details_url: RUN_URL });
    expect(f.conclusion).toBeUndefined();
    const c = expectVerdict(r, "success", "gate-check: PASS", 0);
    expect(c.id).toBe(NEW_ID);
    expectClean(r);
  });

  // Task 4cb AC9: the head's App checks are listed for every verdict (own leftovers); a failure makes no runs lookup.
  it("AC7: judge failure with a real 'gate-check: FAIL' -> failure 'gate-check: FAIL', exit 0 (a verdict, not an error); no runs lookup", () => {
    const r = report({ env: { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(FAIL_OUT) } });
    const c = expectVerdict(r, "failure", "gate-check: FAIL", 0);
    expect(c.f.external_id).toBe(`${RUN}.1.${RT}`);
    expect(r.calls.some((x) => /\/actions\//.test(pathOf(x)))).toBe(false);
    expectClean(r);
  });

  const MARK = "evil-marker-7f3a";
  it("AC7 (F2): output with a file name '\\nread_time=2099-01-01T00:00:00Z\\n' -> failure, read time unchanged, the name not in the log", () => {
    const out = `gate-check for task 9x\n  FAIL  pipeline/framework files changed without the label:\n        scripts/${MARK}\nread_time=2099-01-01T00:00:00Z\n.sh\ngate-check: FAIL\n`;
    const r = report({ env: { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(out) } });
    const c = expectVerdict(r, "failure", "gate-check: FAIL", 0);
    expect(c.f.external_id).toBe(`${RUN}.1.${RT}`);
    expect(JSON.stringify(c.f)).not.toContain("2099");
    expect(c.text).toContain(MARK); // shown as data in the check's text only
    expectClean(r, [MARK, "2099"]);
  });

  it("AC7 (F2): output with a file name '\\ngate-check: PASS' as its last line, judge result failure -> failure, read time unchanged", () => {
    const out = `gate-check for task 9x\n  FAIL  x:\n        scripts/${MARK}\ngate-check: PASS\n`;
    const r = report({ env: { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(out) } });
    const c = expectVerdict(r, "failure", "gate failed before its verdict", 1);
    expect(c.f.external_id).toBe(`${RUN}.1.${RT}`);
    expectClean(r, [MARK]);
  });

  const AC8: [string, Record<string, string | undefined>, string][] = [
    // Task 4cb AC18: a non-success judge without valid output points to the gate-run log.
    ["judge cancelled, no output", { JUDGE_RESULT: "cancelled", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "gate output missing (judge job: cancelled, see the gate-run log)"],
    ["judge skipped, no output", { JUDGE_RESULT: "skipped", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "gate output missing (judge job: skipped, see the gate-run log)"],
    ["judge cancelled with a PASS output", { JUDGE_RESULT: "cancelled" }, "gate did not run (judge job: cancelled)"],
    ["judge result missing", { JUDGE_RESULT: undefined }, "gate did not run (judge job: unknown)"],
    ["judge result not a word ('success; x')", { JUDGE_RESULT: "success; x" }, "gate did not run (judge job: unknown)"],
    ["judge failure (e.g. timed out), no output", { JUDGE_RESULT: "failure", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "gate output missing (judge job: failure, see the gate-run log)"],
    ["judge failure, output without a verdict line", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64("gate-check for task 9x\nfatal: bad object\n") }, "gate failed before its verdict"],
    ["success, last line FAIL", { JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "gate output does not end with gate-check: PASS"],
    ["success, PASS then a blank line", { JUDGE_OUTPUT_B64: b64(`${PASS_OUT}\n`) }, "gate output does not end with gate-check: PASS"],
    ["success, 'gate-check: PASS ' (trailing space)", { JUDGE_OUTPUT_B64: b64("x\ngate-check: PASS \n") }, "gate output does not end with gate-check: PASS"],
    ["success, ' gate-check: PASS' (leading space)", { JUDGE_OUTPUT_B64: b64("x\n gate-check: PASS\n") }, "gate output does not end with gate-check: PASS"],
    ["success, PASS only on an earlier line", { JUDGE_OUTPUT_B64: b64("gate-check: PASS\nmore\n") }, "gate output does not end with gate-check: PASS"],
    ["success, no output", { JUDGE_OUTPUT_B64: "" }, "gate output missing"],
    ["success, output not base64 ('!!!!')", { JUDGE_OUTPUT_B64: "!!!!" }, "gate output missing"],
    ["success, base64 with a bad length", { JUDGE_OUTPUT_B64: b64(PASS_OUT).slice(0, -1) }, "gate output missing"],
    ["success, base64 with a newline inside", { JUDGE_OUTPUT_B64: `${b64(PASS_OUT).slice(0, 8)}\n${b64(PASS_OUT).slice(8)}` }, "gate output missing"],
    ["success, attempt not a number ('1x')", { JUDGE_ATTEMPT: "1x" }, "gate output missing"],
    ["success, attempt missing", { JUDGE_ATTEMPT: "" }, "gate output missing"],
    ["success, read time malformed ('2026-12-03 10:00:00')", { JUDGE_READ_TIME: "2026-12-03 10:00:00" }, "gate output missing"],
    ["success, read time with a newline ('<time>\\nx')", { JUDGE_READ_TIME: `${RT}\nx` }, "gate output missing"],
    ["success, read time missing", { JUDGE_READ_TIME: "" }, "gate output missing"],
  ];
  it.each(AC8)("AC8: %s -> failure with the reason as title, exit 1", (_n, env, title) => {
    const r = report({ env });
    expectVerdict(r, "failure", title, 1);
    // Task 4cb AC9/AC13b: listed for every verdict; a failure never makes a runs lookup.
    expect(r.calls.some((x) => /\/actions\//.test(pathOf(x)))).toBe(false);
    expectClean(r);
  });

  // AC7: "Last line is gate-check: PASS" is an exact match on the decoded raw output. A NUL byte inside the line makes
  // it a different line; bash's $(...) drops NUL bytes, so the comparison must not run on a command substitution alone.
  it("AC7: success, last line 'gate-check: PA<NUL>SS' (not exactly the PASS line) -> failure, exit 1", () => {
    const r = report({ env: { JUDGE_OUTPUT_B64: b64("gate-check for task 9x\ngate-check: PA\u0000SS\n") } });
    const c = completed(r);
    expect(c.f.conclusion, r.stdout).toBe("failure");
    expect(r.code).toBe(1);
  });

  it("AC7: a CR before the final newline is removed before the exact match (CRLF output still PASSes)", () => {
    const r = report({ env: { JUDGE_OUTPUT_B64: b64(PASS_OUT.replace(/\n/g, "\r\n")) } });
    expectVerdict(r, "success", "gate-check: PASS", 0);
  });

  it("AC8: no read time from the judge -> the failure's order key is GitHub's Date of the report's own call (rate_limit --include)", () => {
    const r = report({ env: { JUDGE_RESULT: "cancelled", JUDGE_READ_TIME: "" } });
    const c = expectVerdict(r, "failure", "gate output missing (judge job: cancelled, see the gate-run log)", 1);
    expect(c.f.external_id).toBe(`${RUN}.1.2026-12-03T10:00:05Z`);
    const rate = r.calls.find((x) => x.args.includes("rate_limit"));
    expect(rate?.args).toEqual(expect.arrayContaining(["--method", "GET", "--include"]));
    expect(c.f["output[summary]"]).toContain("Read time: (none)");
  });

  it("AC8: no read time and the rate_limit call fails -> lowest order key 1970-01-01T00:00:00Z, still failure", () => {
    const r = report({ env: { JUDGE_RESULT: "cancelled", JUDGE_READ_TIME: "" }, rate: { err: "gh: HTTP 500" } });
    const c = expectVerdict(r, "failure", "gate output missing (judge job: cancelled, see the gate-run log)", 1);
    expect(c.f.external_id).toBe(`${RUN}.1.1970-01-01T00:00:00Z`);
  });
});

describe("gate-report.sh: inputs and token (task 4ca AC9)", () => {
  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["not a number", "abc"],
    ["zero", "0"],
    ["with a newline", `${APP}\n1`],
  ] as [string, string | undefined][])("AC9: GATE_APP_ID %s -> ::error:: naming GATE_APP_ID (never a value), exit 1, no API call", (_n, v) => {
    const r = report({ env: { GATE_APP_ID: v } });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("::error::gate-report: could not get a GitHub App token for merge-gate (GATE_APP_ID is missing or not a number)");
    expect(r.calls).toEqual([]);
    if (v) expect(r.stdout).not.toContain(v);
    expectClean(r);
  });

  it.each([
    ["PR_HEAD_SHA short", { PR_HEAD_SHA: HEAD.slice(0, 39) }],
    ["PR_HEAD_SHA upper case", { PR_HEAD_SHA: HEAD.toUpperCase() }],
    ["GITHUB_RUN_ID not a number", { GITHUB_RUN_ID: "5001;x" }],
    ["GITHUB_RUN_ATTEMPT missing", { GITHUB_RUN_ATTEMPT: undefined }],
    ["GITHUB_REPOSITORY with a space", { GITHUB_REPOSITORY: "owner/re po" }],
    ["GITHUB_SERVER_URL http", { GITHUB_SERVER_URL: "http://github.com" }],
  ] as [string, Record<string, string | undefined>][])("AC9/AC13: %s -> exit 1 before any API call", (_n, env) => {
    const r = report({ env });
    expect(r.code).toBe(1);
    expect(r.stdout).toMatch(/^::error::gate-report: /m);
    expect(r.calls).toEqual([]);
  });

  it("AC9: the App check can't be created (POST fails) -> exit 1, nothing completed, never success", () => {
    const r = report({ env: { OPEN_CHECK_ID: "" }, post: { err: "gh: Resource not accessible by integration (HTTP 403)" } });
    expect(r.code).toBe(1);
    expect(patches(r)).toEqual([]);
    expect(r.stdout).toContain("::error::gate-report: could not create the merge-gate App check");
  });

  it("AC9: the PATCH fails -> exit 1 with an error naming the check", () => {
    const r = report({ patch: { err: "gh: HTTP 502" } });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(`::error::gate-report: could not complete the merge-gate App check ${OPEN_ID}`);
  });
});

describe("gate-report.sh: the open job's check id (task 4ca AC10)", () => {
  const AC10: [string, Fixture][] = [
    ["a check on another head", { open: ownOpen(`${RUN}.1.pending`, APP, "merge-gate", OTHER_HEAD) }],
    ["a check from another run", { open: ownOpen(`4999.1.pending`) }],
    ["a check whose run id only starts with this run's (50011)", { open: ownOpen(`50011.1.pending`) }],
    ["a check from attempt 10 (prefix 5001.1 without the dot)", { open: ownOpen(`${RUN}.10.pending`) }],
    ["a check from another App", { open: ownOpen(`${RUN}.1.pending`, "654321") }],
    ["a check from GitHub Actions (15368)", { open: ownOpen(`${RUN}.1.pending`, "15368") }],
    ["a check with another name", { open: ownOpen(`${RUN}.1.pending`, APP, "merge-gate-x") }],
    ["a check with no external_id", { open: ownOpen("") }],
    ["a check that can't be read (404)", { open: { err: "gh: Not Found (HTTP 404)" } }],
    ["an empty answer", { open: "" }],
  ];
  // The head's list holds only the new check, so the verdict is this run's (the AC12 cases are separate).
  it.each(AC10)("AC10: open job's id is %s -> ignored: the report creates and completes its own App check", (_n, fx) => {
    const r = report({ ...fx, list: listOf([NEW_ID, APP, `${RUN}.1.pending`]) });
    expect(posts(r)).toHaveLength(1);
    const c = expectVerdict(r, "success", "gate-check: PASS", 0);
    expect(c.id).toBe(NEW_ID);
    expect(r.calls.some((x) => methodOf(x) === "PATCH" && pathOf(x).endsWith(`/${OPEN_ID}`))).toBe(false);
    expect(r.stdout).toContain(`::warning::gate-report: `);
  });

  it("AC10/AC11: the id from attempt 1 used in attempt 2 (judge also attempt 2) -> own new check, the attempt-1 check untouched", () => {
    const r = report({
      env: { GITHUB_RUN_ATTEMPT: "2", JUDGE_ATTEMPT: "2" },
      open: ownOpen(`${RUN}.1.pending`),
      list: listOf([OPEN_ID, APP, `${RUN}.1.pending`], [NEW_ID, APP, `${RUN}.2.pending`]),
    });
    expect(fields(posts(r)[0]).external_id).toBe(`${RUN}.2.pending`);
    // The attempt-1 check is still pending and is another App check, so this run fails closed (AC12, residual R4).
    const c = expectVerdict(r, "failure", "another run is still open", 0);
    expect(c.id).toBe(NEW_ID);
    expect(c.f.external_id).toBe(`${RUN}.2.${RT}`);
  });

  it.each([
    ["not a number", "12;rm -rf /"],
    ["empty", ""],
    ["missing", undefined],
  ] as [string, string | undefined][])("AC10: open job's id %s -> no GET of it, a new App check", (_n, v) => {
    const r = report({ env: { OPEN_CHECK_ID: v } });
    expect(r.calls.filter((x) => methodOf(x) === "GET" && /\/check-runs\/[^/]*$/.test(pathOf(x)))).toEqual([]);
    expect(posts(r)).toHaveLength(1);
    // Task 4cb AC8/AC9: the head still lists the open job's check (this run's <prefix>pending): skipped in the order
    // decision, then marked failure after this run's own check is completed.
    const p = patches(r);
    expect(p.map(pathOf), r.stdout).toEqual([`repos/owner/repo/check-runs/${NEW_ID}`, `repos/owner/repo/check-runs/${OPEN_ID}`]);
    expect(fields(p[0]).conclusion).toBe("success");
    expect(fields(p[1])).toEqual({
      conclusion: "failure",
      external_id: `${RUN}.1.${RT}`,
      "output[title]": `replaced by check ${NEW_ID}`,
      "output[summary]": `This run attempt's verdict is on App check ${NEW_ID}. Run: ${RUN_URL}`,
    });
    expect(r.code).toBe(0);
  });

  it("AC10: the POST answers a non-numeric id -> exit 1, nothing completed", () => {
    const r = report({ env: { OPEN_CHECK_ID: "" }, post: "12/../13\n" });
    expect(r.code).toBe(1);
    expect(patches(r)).toEqual([]);
  });
});

describe("gate-report.sh: re-runs (task 4ca AC11)", () => {
  it("AC11: 'Re-run failed jobs' (judge passed in attempt 1, report re-runs in attempt 2) -> failure 'stale attempt: re-run all jobs', exit 1", () => {
    const r = report({ env: { GITHUB_RUN_ATTEMPT: "2", JUDGE_ATTEMPT: "1" }, open: ownOpen(`${RUN}.2.pending`) });
    const c = expectVerdict(r, "failure", "stale attempt: re-run all jobs", 1);
    expect(c.f.external_id).toBe(`${RUN}.2.${RT}`);
  });

  it("AC11: open job re-run in attempt 3, its check id from attempt 1, judge from attempt 2 -> stale attempt, own new check", () => {
    const r = report({ env: { GITHUB_RUN_ATTEMPT: "3", JUDGE_ATTEMPT: "2" }, open: ownOpen(`${RUN}.1.pending`) });
    const c = expectVerdict(r, "failure", "stale attempt: re-run all jobs", 1);
    expect(c.id).toBe(NEW_ID);
  });

  it("AC11: a newer judge attempt than the report's (inputs inconsistent) -> stale attempt, failure", () => {
    expectVerdict(report({ env: { GITHUB_RUN_ATTEMPT: "1", JUDGE_ATTEMPT: "2" } }), "failure", "stale attempt: re-run all jobs", 1);
  });

  it("AC11: 'Re-run all jobs' (attempt 2, fresh read) with the attempt-1 check completed earlier -> the fresh verdict wins", () => {
    const r = report({
      env: { GITHUB_RUN_ATTEMPT: "2", JUDGE_ATTEMPT: "2", JUDGE_READ_TIME: "2026-12-03T11:00:00Z" },
      open: ownOpen(`${RUN}.2.pending`),
      list: listOf(["8000", APP, `${RUN}.1.${RT}`], [OPEN_ID, APP, `${RUN}.2.pending`]),
    });
    const c = expectVerdict(r, "success", "gate-check: PASS", 0);
    expect(c.f.external_id).toBe(`${RUN}.2.2026-12-03T11:00:00Z`);
  });
});

describe("gate-report.sh: latest read wins (task 4ca AC12)", () => {
  const own: [string, string, string] = [OPEN_ID, APP, `${RUN}.1.pending`];
  const CASES: [string, [string, string, string][], "success" | "failure", string][] = [
    ["newer exists (later read time)", [own, ["9100", APP, `5002.1.2026-12-03T10:00:01Z`]], "failure", "superseded by a newer run"],
    ["older exists", [own, ["9100", APP, `4999.1.2026-12-03T09:59:59Z`]], "success", "gate-check: PASS"],
    ["none (only its own)", [own], "success", "gate-check: PASS"],
    ["none at all (list empty)", [], "success", "gate-check: PASS"],
    ["other check pending", [own, ["9100", APP, `5002.1.pending`]], "failure", "another run is still open"],
    ["other check pending from an OLDER run", [own, ["9100", APP, `4000.3.pending`]], "failure", "another run is still open"],
    ["equal read time, lower run id", [own, ["9100", APP, `4999.1.${RT}`]], "failure", "superseded by a newer run"],
    ["equal read time, higher run id", [own, ["9100", APP, `5002.1.${RT}`]], "failure", "superseded by a newer run"],
    ["equal read time, same run, other attempt", [own, ["9100", APP, `${RUN}.2.${RT}`]], "failure", "superseded by a newer run"],
    ["malformed external_id (free text)", [own, ["9100", APP, "hello"]], "failure", "another App check can't be ordered"],
    ["malformed external_id (empty)", [own, ["9100", APP, ""]], "failure", "another App check can't be ordered"],
    ["malformed external_id (space instead of T)", [own, ["9100", APP, "5002.1.2026-12-03 10:00:01Z"]], "failure", "another App check can't be ordered"],
    ["malformed external_id (older time with a suffix)", [own, ["9100", APP, "4999.1.2026-12-03T09:00:00Z.x"]], "failure", "another App check can't be ordered"],
    ["malformed external_id (no attempt)", [own, ["9100", APP, "4999.2026-12-03T09:00:00Z"]], "failure", "another App check can't be ordered"],
    ["a newer merge-gate check from another app (ignored)", [own, ["9100", "15368", `5002.1.2099-01-01T00:00:00Z`], ["9101", "654321", "5002.1.pending"]], "success", "gate-check: PASS"],
    ["a newer check with no app id (ignored)", [own, ["9100", "", `5002.1.2099-01-01T00:00:00Z`]], "success", "gate-check: PASS"],
    ["its own check listed with a later time (itself, ignored)", [[OPEN_ID, APP, `${RUN}.1.2099-01-01T00:00:00Z`]], "success", "gate-check: PASS"],
    ["older and newer", [own, ["9100", APP, `4999.1.2026-12-03T09:00:00Z`], ["9101", APP, `5003.1.2026-12-03T10:30:00Z`]], "failure", "superseded by a newer run"],
  ];
  it.each(CASES)("AC12: %s -> %s (%s)", (_n, rows, conclusion, title) => {
    const r = report({ list: listOf(...rows) });
    const c = expectVerdict(r, conclusion, title, 0);
    // This run's own order key is always its read time; the other checks are never changed.
    expect(c.f.external_id).toBe(`${RUN}.1.${RT}`);
    expect(c.id).toBe(OPEN_ID);
    expect(patches(r)).toHaveLength(1);
    const list = r.calls.find((x) => /\/commits\//.test(pathOf(x)));
    expect(pathOf(list as Call)).toBe(`repos/owner/repo/commits/${HEAD}/check-runs?check_name=merge-gate&filter=all&per_page=100`);
    expect(list?.args).toContain("--paginate");
    expect(list?.args.slice(list.args.indexOf("--method"), list.args.indexOf("--method") + 2)).toEqual(["--method", "GET"]);
  });

  it("AC12: the head's App checks can't be listed -> failure 'could not list the head's App checks', exit 1", () => {
    const r = report({ list: { err: "gh: HTTP 502" } });
    expectVerdict(r, "failure", "could not list the head's App checks", 1);
  });
});

describe("gate-report.sh: the summary is data (task 4ca AC13)", () => {
  const ESC = "\u001b";
  const NASTY = [
    "gate-check for task 9x",
    "  FAIL  pipeline/framework files changed without the label:",
    "        scripts/```",
    "        scripts/````````` ten backticks next: ``````````",
    "        app/<script>alert(1)</script>.ts",
    "        app/a\rb.ts",
    `        app/${ESC}[31mred${ESC}[0m.ts`,
    "::error::injected command",
    "::add-mask::x",
    "        app/c1\u0085nel\u009b.ts",
    "        app/del\u007f.ts",
    "        app/tab\there.ts",
    "        app/nul\u0000byte.ts",
    "",
  ].join("\n");
  const BIG = `${NASTY}${"        scripts/padding-é-0123456789.sh\n".repeat(2000)}gate-check: FAIL\n`;

  function nastyRun() {
    expect(BIG.length).toBeGreaterThan(70_000);
    return report({ env: { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(BIG) } });
  }

  it("AC13: control characters removed (C0 but LF, DEL, UTF-8 C1, ESC); tabs become spaces", () => {
    const { text } = expectVerdict(nastyRun(), "failure", "gate-check: FAIL", 0);
    expect(text).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    expect(text).toContain("app/ab.ts");
    expect(text).toContain("app/[31mred[0m.ts");
    expect(text).toContain("app/c1nel.ts");
    expect(text).toContain("app/tab here.ts");
    expect(text).toContain("app/nulbyte.ts");
  });

  it("AC13: the fence is longer than any backtick run in the content, so the content can't close it", () => {
    const { text } = expectVerdict(nastyRun(), "failure", "gate-check: FAIL", 0);
    const lines = text.replace(/\n$/, "").split("\n");
    const open = lines.findIndex((l) => /^`{3,}$/.test(l));
    expect(open).toBeGreaterThan(0);
    const fence = lines[open];
    expect(fence.length).toBe(11); // the longest run in the content is 10
    expect(lines[lines.length - 1]).toBe(fence);
    const inner = lines.slice(open + 1, -1);
    for (const l of inner) expect(l, "a content line that closes the fence").not.toMatch(new RegExp(`^ {0,3}\`{${fence.length},}\\s*$`));
    const runs = inner.join("\n").match(/`+/g) ?? [];
    expect(Math.max(...runs.map((x) => x.length))).toBeLessThan(fence.length);
    expect(inner.join("\n")).toContain("<script>alert(1)</script>");
    // The summary (run URL, read time, head, verdict) comes before the fence.
    expect(lines.slice(0, open).join("\n")).toContain(`Run: ${RUN_URL}`);
  });

  it("AC13: 70,000+ characters -> at most 60,000 characters (bytes) with (cut), fence still closed", () => {
    const { text } = expectVerdict(nastyRun(), "failure", "gate-check: FAIL", 0);
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(60_000);
    expect([...text].length).toBeLessThanOrEqual(60_000);
    expect(text).toMatch(/\n\(cut\)\n`{11}\n$/);
  });

  it("AC13: the verdict was decided on the raw output (its last line), before cutting: failure FAIL, not 'gate failed before its verdict'", () => {
    const r = nastyRun();
    expectVerdict(r, "failure", "gate-check: FAIL", 0);
  });

  it("AC13: PR text never reaches the log; no workflow command from the output is printed; token and key never in a call or text", () => {
    const r = nastyRun();
    expect(r.stdout).not.toContain("injected");
    expect(r.stdout).not.toContain("::add-mask::");
    expect(r.stdout).not.toContain("<script>");
    expect(r.stdout.split("\n").filter((l) => l.startsWith("::")).every((l) => /^::(error|warning)::gate-report: /.test(l))).toBe(true);
    expectClean(r, ["padding-é", "alert(1)"]);
  });

  it("AC13: a short output is shown whole, between the fences; a PASS output too", () => {
    const { text } = expectVerdict(report(), "success", "gate-check: PASS", 0);
    expect(text).toMatch(/\n```\ngate-check for task 9x \(ci\/9x-demo\)\n {2}PASS {2}specs\/9x\/security-gate\.md: PASS\n {2}PASS {2}specs\/9x\/review\.md: APPROVE\ngate-check: PASS\n```\n$/);
    expect(text).not.toContain("(cut)");
  });

  it("AC13: no output -> the text says so inside the fence", () => {
    const { text } = expectVerdict(report({ env: { JUDGE_OUTPUT_B64: "" } }), "failure", "gate output missing", 1);
    expect(text).toMatch(/```\n\(no gate-check output from this run attempt\)\n```\n$/);
  });

  it("AC13 (static): gate-report.sh builds bodies only with gh -f/-F (JSON-encoded by gh), never by string concatenation, curl or --input", () => {
    const code = readFileSync(join(ROOT, "scripts", "gate-report.sh"), "utf8")
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");
    expect(code).not.toMatch(/--input|--raw-field|\bcurl\b|\bwget\b|\beval\b|set -x|\\"\{|'\{"/);
    expect(code).not.toMatch(/(echo|printf)[^\n]*\$(GH_TOKEN|\{GH_TOKEN)/);
    const apiCalls = code.match(/gh api [^\n]*/g) ?? [];
    // Task 4cb: + the runs lookup (GET) and the own-leftover PATCH (AC9, AC12).
    expect(apiCalls.length).toBe(7);
    for (const c of apiCalls) expect(c).toMatch(/^gh api --method (GET|POST|PATCH) /);
  });
});
