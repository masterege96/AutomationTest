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
// Task 4cb AC13: the fake workflow token (the report job's GITHUB_TOKEN, passed as RUNS_READ_TOKEN), random at run time.
const FAKE_RUNS_TOKEN = `gh${"s_"}${randomBytes(18).toString("hex")}`;

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const PASS_OUT = "gate-check for task 9x (ci/9x-demo)\n  PASS  specs/9x/security-gate.md: PASS\n  PASS  specs/9x/review.md: APPROVE\ngate-check: PASS\n";
const FAIL_OUT = "gate-check for task 9x (ci/9x-demo)\n  FAIL  specs/9x/review.md was not committed on this branch\ngate-check: FAIL\n";

type Answer = string | { err: string; rc?: number };
interface Fixture {
  env?: Record<string, string | undefined>;
  open?: Answer; // GET check-runs/<id>: "<app>\t<name>\t<head>\t<external_id>"
  post?: Answer; // POST check-runs: the new id
  rate?: Answer; // GET --include rate_limit: header block
  list?: Answer; // GET commits/<head>/check-runs: "<id>\t<app>\t<name>\t<head_sha>\t<status>\t<external_id>" lines (task 4cb AC9)
  patch?: Answer;
  /** Task 4cb: answers by stub key and id, e.g. "runs-7001" (GET actions/runs/7001), "patch-9001" (PATCH of check 9001). */
  byId?: Record<string, Answer>;
}
/** Task 4cb AC13: which token a call carried (GH_TOKEN at call time, compared with the two fake values). */
type Tok = "app" | "runs" | "none" | "other";
interface Call {
  args: string[];
  text?: string;
  token?: Tok;
  /** RUNS_READ_TOKEN was in gh's environment for this call. */
  runsVarInEnv?: boolean;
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

// Task 4cb: the stub also records the token each call carried (GH_TOKEN at call time, mapped to "app" / "runs" by the
// test) and whether RUNS_READ_TOKEN reached gh's environment; GET repos/<repo>/actions/runs/<id> is a real route
// (answers runs-<id>.out / runs-<id>.err [+ runs-<id>.rc]; none -> exit 97, read by the script as a failed lookup);
// a per-id answer (<key>-<id>.out / .err) wins over the key's answer, e.g. patch-9001.err fails only that PATCH.
const STUB = `#!/usr/bin/env bash
D="$(cd "$(dirname "$0")" && pwd)"
n=$(( $(ls "$D/calls" | wc -l) + 1 )); f="$D/calls/$(printf '%04d' "$n")"
printf '%s\\0' "$@" > "$f.args"
printf '%s' "\${GH_TOKEN-}" > "$f.tok"
[ -n "\${RUNS_READ_TOKEN+x}" ] && : > "$f.rrt"
[ "$1" = api ] || { echo "gh stub: unexpected call" >&2; exit 98; }
m=""; prev=""; p=""
for a in "$@"; do
  [ "$prev" = --method ] && m="$a"
  case "$a" in
    "output[text]=@"*) cp "\${a#"output[text]=@"}" "$f.text" ;;
    repos/*) [ -z "$p" ] && p="$a" ;;
  esac
  prev="$a"
done
case "$m $*" in
  PATCH*) k=patch ;;
  POST*) k=post ;;
  *rate_limit*) k=rate ;;
  *"/actions/runs/"*) k=runs ;;
  *"/commits/"*"/check-runs"*) k=list ;;
  *"/check-runs/"*) k=open ;;
  *) echo "gh stub: unexpected api call" >&2; exit 98 ;;
esac
id="\${p##*/}"
for x in "$k-$id" "$k"; do
  if [ -f "$D/$x.err" ]; then
    cat "$D/$x.err" >&2; rc=1; [ -f "$D/$x.rc" ] && rc=$(cat "$D/$x.rc"); exit "$rc"
  fi
  if [ -f "$D/$x.out" ]; then cat "$D/$x.out"; exit 0; fi
done
[ "$k" = runs ] && { echo "gh stub: no answer for run $id" >&2; exit 97; }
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
    ...fx.byId,
  };
  for (const [k, a] of Object.entries(answers)) {
    if (a === undefined) continue;
    if (typeof a === "string") writeFileSync(join(bin, `${k}.out`), a);
    else {
      writeFileSync(join(bin, `${k}.err`), `${a.err}\n`);
      if (a.rc !== undefined) writeFileSync(join(bin, `${k}.rc`), String(a.rc));
    }
  }
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(GH_|GITHUB_|GATE_|JUDGE_|PR_|OPEN_CHECK|RUNS_)/i.test(k)) env[k] = v;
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
      const tv = readFileSync(join(callDir, f.replace(/\.args$/, ".tok")), "utf8");
      const token: Tok = tv === "" ? "none" : tv === FAKE_TOKEN ? "app" : tv === FAKE_RUNS_TOKEN ? "runs" : "other";
      const runsVarInEnv = existsSync(join(callDir, f.replace(/\.args$/, ".rrt")));
      return { args, text: existsSync(t) ? readFileSync(t, "utf8") : undefined, token, runsVarInEnv };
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
  for (const s of [FAKE_TOKEN, FAKE_RUNS_TOKEN, PEM_LINE, "PRIVATE KEY"]) expect(all.includes(s), `leaked ${s.slice(0, 12)}...`).toBe(false);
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

// =====================================================================================================
// D. Task 4cb: the rename (static), R4 in gate-report.sh (own leftover, ignored pending checks), nits AC16-AC18
// =====================================================================================================
// Brief: tasks/4cb/TASK_BRIEF.md (Definitions, AC1-AC19; devops-cicd "contract for qa-test" Handoff entry). Threat
// model: specs/4cb/threat-model.md section 6 (fixtures 1-35) and section 10 (G1-G6). A test that covers a section-6
// fixture starts its name with "TM<n>". The stub (above) records method, path and the token of every call; every
// gate-report.sh fixture here ends with expect4cb (AC12/F5: no write on another run's check; AC13/F3: the workflow
// token only on the runs lookup; AC13c/TM31: nothing raw in the log).

const BASE_4CB = "2ba244c";
function at4cb(path: string): string {
  const r = spawnSync("git", ["show", `${BASE_4CB}:${path}`], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git show ${BASE_4CB}:${path} failed (needs the full history): ${r.stderr}`);
  return r.stdout.replace(/\r\n/g, "\n");
}
const REPORT_SH = readFileSync(join(ROOT, "scripts", "gate-report.sh"), "utf8").replace(/\r\n/g, "\n");
const CHECK_SH = readFileSync(join(ROOT, "scripts", "gate-check.sh"), "utf8").replace(/\r\n/g, "\n");
/** A script's comment header (the leading # lines), one line of text, whitespace collapsed. */
const headerOf = (text: string) => {
  const out: string[] = [];
  for (const l of text.split("\n").slice(1)) {
    if (!l.startsWith("#")) break;
    out.push(l.replace(/^#\s?/, ""));
  }
  return out.join(" ").replace(/\s+/g, " ");
};
/** Non-comment lines with backslash continuations joined (G3). */
const logicalLines = (text: string) =>
  text
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n")
    .replace(/\\\n\s*/g, " ")
    .split("\n");
/** Every `gh api` call of gate-report.sh: from "gh api" to the end of its logical line. */
const ghApiCalls = () => logicalLines(REPORT_SH).flatMap((l) => (l.includes("gh api") ? [l.slice(l.indexOf("gh api"))] : []));

describe("gate.yml after the rename (task 4cb AC1-AC3, AC7, AC13, AC13d; TM1-TM3, TM29)", () => {
  const OLD = at4cb(".github/workflows/gate.yml");
  const OLD_JOBS = jobsOf(OLD);
  const code = (lines: string[]) => lines.map(stripComment).map((l) => l.replace(/\s+$/, ""));

  it("TM1 AC1/AC3: the judge job is gate-run with no name:; no job id or job name: in any workflow file is merge-gate or gate (case-insensitive)", () => {
    expect(Object.keys(JOBS)).toEqual(["gate-run", "gate-open", "gate-report"]);
    expect(jobHead(JOBS["gate-run"] ?? [])).not.toMatch(/^ {4}name:/m);
    const dir = join(ROOT, ".github", "workflows");
    const files = readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f));
    expect(files.sort()).toEqual(["ci.yml", "drift.yml", "gate.yml"]);
    for (const f of files) {
      const text = readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n");
      const jobs = jobsOf(text);
      expect(Object.keys(jobs).length, f).toBeGreaterThan(0);
      for (const [id, lines] of Object.entries(jobs)) {
        expect(id.replace(/^["']|["']$/g, "").toLowerCase(), `${f}: job id ${id}`).not.toMatch(/^(merge-gate|gate)$/);
        const name = jobHead(lines).match(/^ {4}["']?name["']?\s*:\s*(.*)$/m)?.[1];
        if (name !== undefined) expect(stripComment(name).trim().replace(/^["']|["']$/g, "").toLowerCase(), `${f}: job ${id} name`).not.toMatch(/^(merge-gate|gate)$/);
      }
    }
  });

  it("TM1 AC1: gate-report needs [gate-open, gate-run] and reads needs.gate-run.result and needs.gate-run.outputs.*; needs.merge-gate appears nowhere", () => {
    expect(jobHead(JOBS["gate-report"] ?? [])).toMatch(/^ {4}needs: \[gate-open, gate-run\]\s*$/m);
    expect(GATE_YML).not.toContain("needs.merge-gate");
    const needs = [...GATE_YML.matchAll(/needs\.([A-Za-z0-9_-]+)\.(result|outputs\.[a-z0-9_]+)/g)].map((m) => `${m[1]}.${m[2]}`);
    expect(needs).toEqual(["gate-open.outputs.check_id", "gate-run.result", "gate-run.outputs.result_attempt", "gate-run.outputs.read_time", "gate-run.outputs.gate_output_b64"]);
  });

  it("TM1 AC1 (F8): gate-run has no environment:, no job-level permissions:, no secrets.* and no vars.GATE_APP_*", () => {
    const head = jobHead(JOBS["gate-run"] ?? []);
    expect(head).not.toMatch(/^ {4}(environment|permissions)\s*:/m);
    const judge = jobCode("gate-run");
    expect(judge).not.toMatch(/secrets\./);
    expect(judge).not.toMatch(/vars\.GATE_APP_/i);
    expect(judge).not.toMatch(/\bactions:\s*(read|write)/);
  });

  it("TM1 AC1 (F8): gate-run is not one of S14-A's reserved names in gate-check.sh (still exactly merge-gate and gate)", () => {
    const begin = CHECK_SH.split("\n").filter((l) => /\bR\["[^"]+"\] = 1/.test(l));
    expect(begin).toHaveLength(1);
    expect([...begin[0].matchAll(/\bR\["([^"]+)"\] = 1/g)].map((m) => m[1])).toEqual(["merge-gate", "gate"]);
    expect(logicalLines(CHECK_SH).join("\n")).not.toContain("gate-run");
  });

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
    expect(code(JOBS["gate-open"] ?? [])).toEqual(code(OLD_JOBS["gate-open"] ?? []));
  });

  it("TM2 AC1: gate-run is the 2ba244c judge job merge-gate, line for line, except the read step's header parsing (AC16)", () => {
    const cut = (lines: string[]) => {
      const c = code(lines);
      const i = c.findIndex((l) => /^\s+if ! base=\$\(gh api --method GET --include "repos\/\$REPO\/pulls\/\$PR"/.test(l));
      const fi = c.findIndex((l, k) => k > i && /^\s+fi$/.test(l));
      const j = c.findIndex((l) => /^\s+if \[ -z "\$base" \] \|\| ! \[\[ "\$read_time" =~/.test(l));
      expect(i > 0 && fi > i && j > fi).toBe(true);
      return [...c.slice(0, fi + 1), "<header parsing>", ...c.slice(j)];
    };
    expect(OLD_JOBS["merge-gate"]).toBeDefined();
    expect(cut(JOBS["gate-run"] ?? [])).toEqual(cut(OLD_JOBS["merge-gate"] ?? []));
  });

  it("TM2 AC2/AC13: gate-report is the 2ba244c job except actions: read, needs.gate-run and the RUNS_READ_TOKEN env line (App check, environment, token action and SHA unchanged)", () => {
    const now = code(JOBS["gate-report"] ?? [])
      .filter((l) => l !== "      actions: read" && l !== "          RUNS_READ_TOKEN: ${{ github.token }}")
      .map((l) => l.replace(/gate-run/g, "merge-gate"));
    expect(now).toEqual(code(OLD_JOBS["gate-report"] ?? []));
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

  it("AC7: gate.yml's comments no longer call the judge job merge-gate or say it still produces the GitHub Actions merge-gate check", () => {
    expect(GATE_YML).not.toMatch(/still produces the GitHub Actions merge-gate check/);
    expect(GATE_YML).not.toMatch(/merge-gate \(the judge/);
    expect(GATE_YML).not.toMatch(/judge job,? merge-gate|the merge-gate job/i);
  });

  it("TM29 AC13/AC13d: gate-report permissions exactly contents: read + actions: read; gate-open {}; gate-run none; workflow level unchanged; no actions: write or write-all anywhere", () => {
    const perms = (j: string) => {
      const lines = (JOBS[j] ?? []).map(stripComment);
      const i = lines.findIndex((l) => /^ {4}permissions:/.test(l));
      if (i < 0) return null;
      const inline = lines[i].replace(/^ {4}permissions:\s*/, "").trim();
      if (inline) return [inline];
      const out: string[] = [];
      for (const l of lines.slice(i + 1)) {
        if (!/^ {6}/.test(l)) break;
        if (l.trim()) out.push(l.trim());
      }
      return out;
    };
    expect(perms("gate-report")).toEqual(["contents: read", "actions: read"]);
    expect(perms("gate-open")).toEqual(["{}"]);
    expect(perms("gate-run")).toBeNull();
    const wfPerms = GATE_YML.match(/^permissions:\n((?: {2}.*\n)+)/m)?.[1] ?? "";
    expect(wfPerms.split("\n").map(stripComment).map((l) => l.trim()).filter(Boolean)).toEqual(["contents: read", "pull-requests: read"]);
    const lines = GATE_YML.split("\n").map(stripComment);
    expect(lines.filter((l) => /actions\s*:\s*write|write-all/i.test(l))).toEqual([]);
    expect(lines.filter((l) => /^\s+actions\s*:/.test(l))).toEqual(["      actions: read"]);
  });

  it("TM29 AC13/AC13a: the workflow token reaches only the report step, in env: as RUNS_READ_TOKEN (never GH_TOKEN / GITHUB_TOKEN / GH_ENTERPRISE_TOKEN / GITHUB_ENTERPRISE_TOKEN)", () => {
    const tokLines: string[] = [];
    for (const [j, lines] of Object.entries(JOBS)) {
      for (const s of stepsOf(lines)) {
        for (const l of s.text.split("\n").map(stripComment)) if (/github\.token|secrets\.GITHUB_TOKEN/.test(l)) tokLines.push(`${j}/${s.name}: ${l.trim()}`);
      }
    }
    expect(tokLines).toEqual([
      "gate-run/Read label time and push times (GitHub API, read only): GH_TOKEN: ${{ github.token }}",
      "gate-report/Report the verdict on the App check: RUNS_READ_TOKEN: ${{ github.token }}",
    ]);
    expect(GATE_YML).not.toMatch(/^\s+(GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN)\s*:/m);
    expect(GATE_YML.split("\n").map(stripComment).filter((l) => /RUNS_READ_TOKEN/.test(l)).map((l) => l.trim())).toEqual(["RUNS_READ_TOKEN: ${{ github.token }}"]);
    // The App token request is unchanged (only permission-checks: write); covered line by line in TM2 and AC4 (b) above.
    for (const j of APP_JOBS) for (const b of runBlocks(JOBS[j] ?? [])) expect(b).not.toContain("${{");
  });
});

describe("gate-report.sh and gate-check.sh headers, gate-report.sh static calls (task 4cb AC7, AC12, AC13a, AC15, AC19; TM6, TM30)", () => {
  const h = headerOf(CHECK_SH).replace(/[`"]/g, "'");
  const r4 = h.slice(h.indexOf("R4 "), h.indexOf("R5 "));

  it("TM6 AC15: gate-check.sh R4 has causes (a)-(c), adds cause (d), says 4cb cures (b) and (c) through a Sibling and what stays residual", () => {
    expect(r4.length).toBeGreaterThan(200);
    for (const s of ["(a)", "(b)", "(c)", "(d)"]) expect(r4, s).toContain(s);
    expect(r4).toMatch(/an\s+older run cancelled before its read whose report job starts late gets a failure key later than a newer run's read, so the newer PASS reports 'superseded by a newer run'/);
    expect(r4).toMatch(/task 4cb cures: causes \(b\) and \(c\)/i);
    expect(r4).toContain("Sibling");
    expect(r4).toMatch(/for \(c\):? the other run's report also completed a second check/);
    const residual = r4.slice(r4.search(/Still residual/i));
    expect(residual).toMatch(/Still residual/i);
    expect(residual).toMatch(/cause \(a\)/);
    expect(residual).toMatch(/never completed any App check/);
    expect(residual).toMatch(/still running or can't be looked up/);
    expect(residual).toMatch(/cause \(d\)/);
    expect(residual).toMatch(/next event, or a new push/);
    expect(residual).toMatch(/empty commit[^.]*needs no re-label/);
    // The old R4 sentence ("A run whose report job never completes its check ... until a new push") is replaced.
    expect(h).not.toContain("A run whose report job never completes its check (e.g. the report job can't mint a token) leaves");
  });

  it("TM6 AC19: gate-check.sh R2 says B4 reads only this repository's .github/workflows/, so a remote reusable workflow with environment: merge-gate is not seen; the control is the environment's branch rule", () => {
    const r2 = h.slice(h.indexOf("R2 "), h.indexOf("R3 "));
    expect(r2).toMatch(/B4 reads only files under \.github\/workflows\/ of this repository/);
    expect(r2).toContain("uses: owner/repo/.github/workflows/x.yml@ref");
    expect(r2).toMatch(/environment: merge-gate is not seen by B4/);
    expect(r2).toMatch(/main-only branch rule \(4ca AC34/);
    expect(r2).toMatch(/gate and the label for any change on main/);
  });

  it("TM6 AC7: gate-check.sh says a rollback to GitHub Actions no longer restores the 4c state and points to P6b", () => {
    expect(h).not.toMatch(/and after a rollback to GitHub Actions \(P6\), they stay open/);
    expect(h).toMatch(/Since task 4cb no GitHub Actions job posts a check named merge-gate/);
    expect(h).toMatch(/re-pinning merge-gate to GitHub Actions locks main/);
    expect(h).toContain("step P6b of tasks/4cb/TASK_BRIEF.md");
  });

  it("AC13/AC19: gate-check.sh's code (every non-comment line) is unchanged from 2ba244c: B2 still bans write only, no B4 code change, S14-A unchanged", () => {
    const strip = (t: string) => t.split("\n").filter((l) => !/^\s*#/.test(l));
    expect(strip(CHECK_SH)).toEqual(strip(at4cb("scripts/gate-check.sh")));
  });

  it("TM6 AC15: gate-report.sh's header lists the runs GET (workflow token) and the leftover PATCH (AC9) among its API calls", () => {
    const rh = headerOf(REPORT_SH);
    const calls = rh.slice(rh.indexOf("API calls"));
    expect(calls).toMatch(/GET repos\/<repo>\/actions\/runs\/<run id> with GH_TOKEN=RUNS_READ_TOKEN/);
    expect(calls).toMatch(/PATCH repos\/<repo>\/check-runs\/<leftover id>/);
    expect(calls).toMatch(/conclusion=failure, external_id=<own prefix><order key time>/);
  });

  it("TM30 AC12 (F5/G3): exactly two gh api PATCH calls and one POST; actions/ only as GET repos/$REPO/actions/runs/<id>; no rerun/cancel/approve/pending_deployments/dispatches; every call has --method", () => {
    const calls = ghApiCalls();
    expect(calls.length).toBe(7);
    for (const c of calls) expect(c, c).toMatch(/^gh api --method (GET|POST|PATCH) /);
    expect(calls.filter((c) => /--method PATCH/.test(c))).toHaveLength(2);
    expect(calls.filter((c) => /--method POST/.test(c))).toHaveLength(1);
    expect(calls.filter((c) => /--method (PUT|DELETE)/.test(c))).toEqual([]);
    const actions = calls.filter((c) => /actions\//.test(c));
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatch(/^gh api --method GET "repos\/\$REPO\/actions\/runs\/\$id" /);
    for (const c of calls) expect(c, c).not.toMatch(/rerun|cancel|approve|pending_deployments|dispatches/);
    // Both PATCHes target check-runs; the POST only creates this run's check.
    for (const c of calls.filter((x) => /--method PATCH/.test(x))) expect(c).toMatch(/^gh api --method PATCH "repos\/\$REPO\/check-runs\/\$(MY_ID|lid)" /);
    expect(calls.find((c) => /--method POST/.test(c))).toMatch(/^gh api --method POST "repos\/\$REPO\/check-runs" /);
  });

  it("TM30 AC12/AC11b: the run id of the lookup comes only from the strict candidate regex (run id ^[1-9][0-9]{0,19}$, attempt ^[1-9][0-9]{0,8}$)", () => {
    const code = logicalLines(REPORT_SH).join("\n");
    const callers = code.match(/lookup_run "[^"]*"/g) ?? [];
    expect(callers).toEqual(['lookup_run "$c_run"']);
    const assigns = code.match(/c_run=[^;\n]*/g) ?? [];
    expect(assigns).toEqual(['c_run="${BASH_REMATCH[1]}"']);
    const strict = '=~ ^([1-9][0-9]{0,19})\\.([1-9][0-9]{0,8})\\.pending$ ]]; then';
    const k = code.indexOf(strict);
    const a = code.indexOf('c_run="${BASH_REMATCH[1]}"');
    expect(k).toBeGreaterThan(0);
    expect(a).toBeGreaterThan(k);
    expect(code.slice(k + strict.length, a).trim()).toBe("");
  });

  it("AC13a/AC13b (static): the workflow token is used only as a per-call GH_TOKEN prefix on the runs lookup, never exported or printed; the lookup has no --paginate, the listing keeps it (G5)", () => {
    const code = logicalLines(REPORT_SH).join("\n");
    // The value comes from RUNS_READ_TOKEN only (directly or through one copy assigned from it).
    const copies = [...code.matchAll(/^\s*([A-Z_]+)="\$\{RUNS_READ_TOKEN(:-)?\}"\s*$/gm)].map((m) => m[1]);
    const names = ["RUNS_READ_TOKEN", ...copies];
    expect(code).not.toMatch(/\bexport\b[^\n]*(RUNS_READ_TOKEN|RUNS_TOKEN)/);
    expect(code).not.toMatch(/^\s*(declare -x|typeset -x)/m);
    const prefixed = code.match(/GH_TOKEN="\$[A-Z_]+" gh api [^\n]*/g) ?? [];
    expect(prefixed).toHaveLength(1);
    const call = prefixed[0] ?? "";
    expect(names.map((n) => `GH_TOKEN="$${n}"`)).toContain(call.slice(0, call.indexOf(" gh api")));
    expect(call).toMatch(/gh api --method GET "repos\/\$REPO\/actions\/runs\/\$id"\s+--jq/);
    expect(call).not.toContain("--paginate");
    for (const n of names) {
      const uses = code.split("\n").filter((l) => new RegExp(`\\$\\{?${n}\\b`).test(l));
      for (const l of uses) expect(l, l).not.toMatch(/\b(echo|printf)\b|>>?\s*"?\$|tee\b/);
    }
    expect(code).not.toMatch(/^\s*GH_TOKEN=/m); // never reassigned for the rest of the script
    const list = ghApiCalls().find((c) => /\/commits\//.test(c)) ?? "";
    expect(list).toContain("--paginate");
  });

  it("AC9 (G1): the listing keeps its URL and --paginate; its --jq is the 6-field @tsv of the brief", () => {
    const list = ghApiCalls().find((c) => /\/commits\//.test(c)) ?? "";
    expect(list).toContain('"repos/$REPO/commits/$HEAD_SHA/check-runs?check_name=$CHECK_NAME&filter=all&per_page=100"');
    expect(list).toContain(`--jq '.check_runs[] | [(.id|tostring), ((.app.id // "")|tostring), (.name // ""), (.head_sha // ""), (.status // ""), (.external_id // "")] | @tsv'`);
  });
});

/** An HTTP response head of at least 64 KiB: 60+ KiB of other headers, then the Date line (if any), then more headers. */
function bigHeaders(date: string | null): string {
  const pad = Array.from({ length: 600 }, (_, i) => `X-Pad-${String(i).padStart(4, "0")}: ${"a".repeat(90)}\r\n`).join("");
  const after = Array.from({ length: 40 }, (_, i) => `X-After-${String(i).padStart(2, "0")}: ${"b".repeat(90)}\r\n`).join("");
  return `HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n${pad}${date === null ? "" : `Date: ${date}\r\n`}${after}\r\n`;
}

// ---------- gate-report.sh fixtures (task 4cb AC8-AC13, AC17, AC18; TM7-TM28, TM31, TM33, TM34) ----------

interface RowOpt {
  app?: string;
  name?: string;
  head?: string;
  status?: string;
}
/** One listing line in the 6-field format of AC9 (G1): id, app.id, name, head_sha, status, external_id. */
const row = (id: string, ext: string, o: RowOpt = {}) =>
  [id, o.app ?? APP, o.name ?? "merge-gate", o.head ?? HEAD, o.status ?? (ext.endsWith(".pending") ? "in_progress" : "completed"), ext].join("\t");
const rowsOf = (...ls: string[]) => (ls.length ? `${ls.join("\n")}\n` : "");
const OWN_KEY = `${RUN}.1.pending`;
const OWN_ROW = row(OPEN_ID, OWN_KEY);
const GATE_WF = ".github/workflows/gate.yml";
/** A runs-lookup answer as the contract's --jq prints it: id, path, event, status, run_attempt (@tsv). */
const runAns = (id: string, o: { path?: string; event?: string; status?: string; attempt?: string } = {}) =>
  `${id}\t${o.path ?? GATE_WF}\t${o.event ?? "pull_request_target"}\t${o.status ?? "completed"}\t${o.attempt ?? "1"}\n`;
const RUNS_JQ = "[(.id|tostring), .path, .event, .status, (.run_attempt|tostring)] | @tsv";

/** report() with the workflow token (RUNS_READ_TOKEN) set, unless the fixture overrides it. */
const report4 = (fx: Fixture = {}) => report({ ...fx, env: { RUNS_READ_TOKEN: FAKE_RUNS_TOKEN, ...fx.env } });
const idOf = (c: Call) => pathOf(c).split("/").pop() ?? "";
const lookups = (r: Report) => r.calls.filter((c) => /\/actions\//.test(pathOf(c)));
const lookupIds = (r: Report) => lookups(r).map(idOf);
const callsOn = (r: Report, id: string) => r.calls.filter((c) => pathOf(c).endsWith(`/check-runs/${id}`));
const logOf = (r: Report) => `${r.stdout}\n${r.stderr}`;

/** This run's own check `id` was completed exactly once with this conclusion and title; the script exited `code`. */
function ownVerdict(r: Report, id: string, conclusion: "success" | "failure", title: string, code: number): Record<string, string> {
  const p = patches(r).filter((c) => idOf(c) === id);
  expect(p, logOf(r)).toHaveLength(1);
  const f = fields(p[0]);
  expect(f.conclusion, logOf(r)).toBe(conclusion);
  expect(f["output[title]"], logOf(r)).toBe(title);
  expect(r.code, logOf(r)).toBe(code);
  return f;
}

/**
 * Checks for every 4cb fixture. AC12/F5: no POST except creating this run's check, no PATCH except on `ownIds` and the
 * AC9 `leftovers`, never `success` on a leftover. AC13/F3 (TM27): the workflow token only on GET actions/runs/<id>
 * (no --paginate), the App token on every other call, RUNS_READ_TOKEN never in gh's environment. AC13b: one lookup per
 * run id, at most 10. AC13c (TM31): lookups logged as numbers and fixed words, no raw `raw` value, no token.
 */
function expect4cb(r: Report, ownIds: string[], leftovers: string[] = [], raw: string[] = []): void {
  expectClean(r);
  for (const c of r.calls) {
    const m = methodOf(c);
    const p = pathOf(c);
    if (m === "POST") expect(p).toBe("repos/owner/repo/check-runs");
    if (m === "PATCH") {
      expect(p).toMatch(/^repos\/owner\/repo\/check-runs\/[0-9]+$/);
      expect([...ownIds, ...leftovers], `PATCH of ${p}`).toContain(idOf(c));
      if (!ownIds.includes(idOf(c))) expect(fields(c).conclusion).toBe("failure");
    }
    if (/\/actions\//.test(p)) {
      expect(m, p).toBe("GET");
      expect(p).toMatch(/^repos\/owner\/repo\/actions\/runs\/[1-9][0-9]{0,19}$/);
      expect(c.token, p).toBe("runs");
      expect(c.args).not.toContain("--paginate");
      expect(c.args[c.args.indexOf("--jq") + 1]).toBe(RUNS_JQ);
    } else {
      expect(c.token, `${m} ${p}`).toBe("app");
    }
    expect(c.runsVarInEnv, `RUNS_READ_TOKEN in gh's environment (${m} ${p})`).toBe(false);
  }
  const ids = lookupIds(r);
  expect(new Set(ids).size, ids.join(",")).toBe(ids.length);
  expect(ids.length).toBeLessThanOrEqual(10);
  for (const l of r.stdout.split("\n").filter((x) => x.includes("pending App check of run"))) {
    expect(l).toMatch(/^gate-report: pending App check of run [1-9][0-9]* attempt [1-9][0-9]*: (finished \(ignored, never changed\)|not finished: [a-z' _]+)$/);
  }
  for (const l of r.stdout.split("\n").filter((x) => x.startsWith("::"))) expect(l).toMatch(/^::(error|warning)::gate-report: /);
  for (const s of raw) expect(logOf(r), `raw value in the log: ${s}`).not.toContain(s);
}

const LEFTOVER_BODY = (mine: string, key = `${RUN}.1.${RT}`) => ({
  conclusion: "failure",
  external_id: key,
  "output[title]": `replaced by check ${mine}`,
  "output[summary]": `This run attempt's verdict is on App check ${mine}. Run: ${RUN_URL}`,
});

describe("gate-report.sh: this run attempt's own leftover check (task 4cb AC8, AC9; TM7-TM15)", () => {
  it("TM7 AC8/AC9: open-check GET fails, own <prefix>pending listed, PASS -> the new check success; the leftover PATCHed failure 'replaced by check <new>', key <prefix><read time>, after the own PATCH", () => {
    const r = report4({ open: { err: "gh: HTTP 502" }, list: rowsOf(OWN_ROW, row(NEW_ID, OWN_KEY)) });
    expect(posts(r)).toHaveLength(1);
    ownVerdict(r, NEW_ID, "success", "gate-check: PASS", 0);
    const p = patches(r);
    expect(p.map(idOf)).toEqual([NEW_ID, OPEN_ID]);
    // Only these four fields (no status, name, head_sha, details_url, output[text]).
    expect(fields(p[1])).toEqual(LEFTOVER_BODY(NEW_ID));
    expect(lookups(r)).toEqual([]);
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it.each([
    ["with a Sibling, run still in_progress (attempt 1)", true],
    ["without a Sibling", false],
  ] as [string, boolean][])("TM8 AC8: TM7 plus another run's pending check (%s, not finished) -> failure 'another run is still open', exit 0; the leftover still PATCHed failure", (_n, sib) => {
    const r = report4({
      open: { err: "gh: HTTP 502" },
      list: rowsOf(OWN_ROW, row(NEW_ID, OWN_KEY), row("9100", "7001.1.pending"), ...(sib ? [row("9101", "7001.1.2026-12-03T09:00:00Z")] : [])),
      byId: { "runs-7001": runAns("7001", { status: "in_progress" }) },
    });
    ownVerdict(r, NEW_ID, "failure", "another run is still open", 0);
    expect(patches(r).map(idOf)).toEqual([NEW_ID, OPEN_ID]);
    expect(fields(patches(r)[1])).toEqual(LEFTOVER_BODY(NEW_ID));
    expect(callsOn(r, "9100")).toEqual([]);
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
  ] as [string, string | undefined][])("TM9 AC8/AC9: OPEN_CHECK_ID %s (instead of a failing GET) -> same as TM7", (_n, v) => {
    const r = report4({ env: { OPEN_CHECK_ID: v }, list: rowsOf(OWN_ROW, row(NEW_ID, OWN_KEY)) });
    expect(posts(r)).toHaveLength(1);
    ownVerdict(r, NEW_ID, "success", "gate-check: PASS", 0);
    expect(patches(r).map(idOf)).toEqual([NEW_ID, OPEN_ID]);
    expect(fields(patches(r)[1])).toEqual(LEFTOVER_BODY(NEW_ID));
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it("TM10 AC9/AC13b: verdict 'gate-check: FAIL' with an own leftover -> own check failure, leftover PATCHed failure (listed on the failure path too); no runs lookup", () => {
    const r = report4({
      env: { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(FAIL_OUT) },
      open: { err: "gh: HTTP 502" },
      list: rowsOf(OWN_ROW, row(NEW_ID, OWN_KEY), row("9100", "7001.1.pending"), row("9101", "7001.1.2026-12-03T09:00:00Z")),
      byId: { "runs-7001": runAns("7001") },
    });
    ownVerdict(r, NEW_ID, "failure", "gate-check: FAIL", 0);
    expect(r.calls.some((c) => /\/commits\//.test(pathOf(c)))).toBe(true);
    expect(patches(r).map(idOf)).toEqual([NEW_ID, OPEN_ID]);
    expect(fields(patches(r)[1])).toEqual(LEFTOVER_BODY(NEW_ID));
    expect(lookups(r)).toEqual([]);
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it("TM10 AC9: a stale-attempt failure (exit 1) also marks its own leftover; the leftover's key is this run's order key", () => {
    const r = report4({
      env: { GITHUB_RUN_ATTEMPT: "2", JUDGE_ATTEMPT: "1" },
      open: { err: "gh: HTTP 502" },
      list: rowsOf(row(OPEN_ID, `${RUN}.2.pending`), row(NEW_ID, `${RUN}.2.pending`)),
    });
    ownVerdict(r, NEW_ID, "failure", "stale attempt: re-run all jobs", 1);
    expect(fields(patches(r)[1])).toEqual(LEFTOVER_BODY(NEW_ID, `${RUN}.2.${RT}`));
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it.each([
    ["'gate-check: FAIL' (exit 0)", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "gate-check: FAIL", 0],
    ["judge failure without output (exit 1)", { JUDGE_RESULT: "failure", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "gate output missing (judge job: failure, see the gate-run log)", 1],
  ] as [string, Record<string, string>, string, number][])("TM11 AC9: the listing fails on a non-success verdict %s -> a ::warning:: line, own check still completed with its verdict and exit code, nothing else PATCHed", (_n, env, title, code) => {
    const r = report4({ env, list: { err: "gh: HTTP 502" } });
    ownVerdict(r, OPEN_ID, "failure", title, code);
    expect(r.stdout).toMatch(/^::warning::gate-report: .*could not list the head's App checks/m);
    expect(r.stdout).not.toMatch(/^::error::/m);
    expect(patches(r)).toHaveLength(1);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM11 AC9: the listing fails on a success verdict -> 'could not list the head's App checks', exit 1 (4ca, unchanged); no leftover PATCH, no lookup", () => {
    const r = report4({ open: { err: "gh: HTTP 502" }, list: { err: "gh: HTTP 502" } });
    ownVerdict(r, NEW_ID, "failure", "could not list the head's App checks", 1);
    expect(patches(r)).toHaveLength(1);
    expect(lookups(r)).toEqual([]);
    expect4cb(r, [NEW_ID]);
  });

  it.each([
    ["success (exit 0)", {}, "success", "gate-check: PASS", 0],
    ["'gate-check: FAIL' (exit 0)", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "failure", "gate-check: FAIL", 0],
    ["gate output missing (exit 1)", { JUDGE_OUTPUT_B64: "" }, "failure", "gate output missing", 1],
  ] as [string, Record<string, string>, "success" | "failure", string, number][])("TM12 AC9: the leftover PATCH fails, verdict %s -> ::warning::, own check and exit code unchanged", (_n, env, concl, title, code) => {
    const r = report4({ env, open: { err: "gh: HTTP 502" }, list: rowsOf(OWN_ROW, row(NEW_ID, OWN_KEY)), byId: { [`patch-${OPEN_ID}`]: { err: "gh: HTTP 502" } } });
    ownVerdict(r, NEW_ID, concl, title, code);
    expect(patches(r).map(idOf)).toEqual([NEW_ID, OPEN_ID]);
    expect(r.stdout).toMatch(new RegExp(`^::warning::gate-report: .*${OPEN_ID}`, "m"));
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it("AC9: seven own leftovers listed -> at most 5 PATCHed, in listing order", () => {
    const ids = ["9201", "9202", "9203", "9204", "9205", "9206", "9207"];
    const r = report4({ open: { err: "gh: HTTP 502" }, list: rowsOf(...ids.map((i) => row(i, OWN_KEY)), row(NEW_ID, OWN_KEY)) });
    ownVerdict(r, NEW_ID, "success", "gate-check: PASS", 0);
    expect(patches(r).map(idOf)).toEqual([NEW_ID, ...ids.slice(0, 5)]);
    expect4cb(r, [NEW_ID], ids.slice(0, 5));
  });

  it.each([
    ["another App's check (TM14)", row("9200", OWN_KEY, { app: "654321" })],
    ["GitHub Actions' check (15368)", row("9200", OWN_KEY, { app: "15368" })],
    ["a check with no app id", row("9200", OWN_KEY, { app: "" })],
    ["a check with another name", row("9200", OWN_KEY, { name: "merge-gate-x" })],
    ["a check on another head", row("9200", OWN_KEY, { head: OTHER_HEAD })],
    ["a non-numeric id", row("x9200", OWN_KEY)],
    ["an id with a path ('9200/../1')", row("9200/../1", OWN_KEY)],
  ])("TM14 AC9: own-prefix pending key on %s -> never PATCHed; the verdict stays success", (_n, line) => {
    const r = report4({ list: rowsOf(OWN_ROW, line) });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(patches(r)).toHaveLength(1);
    expect4cb(r, [OPEN_ID]);
  });

  // TM13: the brief's own prefix 123.1. (GITHUB_RUN_ID 123). Full-string compare, not a prefix strip (F4).
  const P = "123";
  const env123 = { GITHUB_RUN_ID: P };
  it.each([
    ["123.10.pending (attempt 10)", `${P}.10.pending`, "another run is still open"],
    ["1123.1.pending (run id 1123)", `1${P}.1.pending`, "another run is still open"],
    ["123.1.pendingx", `${P}.1.pendingx`, "another App check can't be ordered"],
    ["123.1. (nothing after the prefix)", `${P}.1.`, "another App check can't be ordered"],
    ["123.1.PENDING (upper case)", `${P}.1.PENDING`, "another App check can't be ordered"],
    ["123.1.pending  (trailing space)", `${P}.1.pending `, "another App check can't be ordered"],
  ])("TM13 AC8: own prefix 123.1., another check keyed %s -> not own: %s, exit 0; not PATCHed", (_n, key, title) => {
    const r = report4({ env: env123, open: ownOpen(`${P}.1.pending`), list: rowsOf(row(OPEN_ID, `${P}.1.pending`), row("9200", key)) });
    ownVerdict(r, OPEN_ID, "failure", title, 0);
    expect(callsOn(r, "9200")).toEqual([]);
    expect(lookups(r)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["newer than this run's read", `${P}.1.2026-12-03T10:00:01Z`, "failure", "superseded by a newer run"],
    ["equal to this run's read", `${P}.1.${RT}`, "failure", "superseded by a newer run"],
    ["older than this run's read", `${P}.1.2026-12-03T09:59:59Z`, "success", "gate-check: PASS"],
  ] as [string, string, "success" | "failure", string][])("TM15 AC8: own prefix with a time key (%s), not this run's check -> ordered normally, not PATCHed", (_n, key, concl, title) => {
    const r = report4({ env: env123, open: ownOpen(`${P}.1.pending`), list: rowsOf(row(OPEN_ID, `${P}.1.pending`), row("9200", key)) });
    ownVerdict(r, OPEN_ID, concl, title, 0);
    expect(callsOn(r, "9200")).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["5 fields", `9200\t${APP}\tmerge-gate\t${HEAD}\t${RUN}.1.pending`, "another App check can't be ordered"],
    ["7 fields (an own leftover plus one)", `${row("9200", OWN_KEY)}\textra`, "another App check can't be ordered"],
    ["one field", "9200", "another App check can't be ordered"],
  ])("AC9 (G1): a listing line with %s -> malformed (success verdict: %s), never a leftover", (_n, line, title) => {
    const r = report4({ list: rowsOf(OWN_ROW, line) });
    ownVerdict(r, OPEN_ID, "failure", title, 0);
    expect(callsOn(r, "9200")).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it("AC9 (G1): empty lines in the listing are skipped (not malformed)", () => {
    const r = report4({ list: `\n${OWN_ROW}\n\n${row("9100", "4999.1.2026-12-03T09:00:00Z")}\n\n` });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect4cb(r, [OPEN_ID]);
  });
});

// The live case of 4ca AC33 (AC10, F1): run 47185444352's stuck pending check and its Sibling.
const LIVE_RUN = "47185444352";
const LIVE_PENDING = "144536096001";
const LIVE_SIBLING = "144536399386";
const LIVE_RT = "2026-12-05T10:00:00Z";
const liveRows = (...extra: string[]) =>
  rowsOf(
    OWN_ROW,
    row(LIVE_PENDING, `${LIVE_RUN}.1.pending`),
    row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`),
    row("144536667417", "47185471156.1.2026-12-03T19:29:43Z"),
    row("144538584496", "47186139298.1.2026-12-03T19:35:02Z"),
    ...extra,
  );
const LIVE_FINISHED = runAns(LIVE_RUN, { status: "completed", attempt: "1" });
const live = (fx: Fixture = {}) =>
  report4({ ...fx, env: { JUDGE_READ_TIME: LIVE_RT, ...fx.env }, list: fx.list ?? liveRows(), byId: { [`runs-${LIVE_RUN}`]: LIVE_FINISHED, ...fx.byId } });
const LIVE_KEY = `${RUN}.1.${LIVE_RT}`;

describe("gate-report.sh: a pending check of a finished run is ignored (task 4cb AC10, AC11, AC11a, AC11c, AC12; TM16-TM20, TM23, TM24)", () => {
  it("TM16 AC10: the live case (stuck 144536096001 + Sibling 144536399386 + two later failures; run completed/cancelled, attempt 1) -> success 'gate-check: PASS'; no call of any kind on 144536096001; the lookup carried the workflow token", () => {
    const r = live();
    const f = ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(f.external_id).toBe(LIVE_KEY);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect(r.calls.filter((c) => c.args.some((a) => a.includes(LIVE_PENDING)))).toEqual([]);
    expect(lookupIds(r)).toEqual([LIVE_RUN]);
    const lk = lookups(r)[0];
    expect(lk.token).toBe("runs");
    expect(lk.args.slice(0, 4)).toEqual(["api", "--method", "GET", `repos/owner/repo/actions/runs/${LIVE_RUN}`]);
    expect(patches(r).map(idOf)).toEqual([OPEN_ID]);
    // Sequence: open GET, listing, lookup, own PATCH; App token on every check-runs call.
    expect(r.calls.map((c) => `${methodOf(c)} ${pathOf(c).replace(/\?.*$/, "")} ${c.token}`)).toEqual([
      `GET repos/owner/repo/check-runs/${OPEN_ID} app`,
      `GET repos/owner/repo/commits/${HEAD}/check-runs app`,
      `GET repos/owner/repo/actions/runs/${LIVE_RUN} runs`,
      `PATCH repos/owner/repo/check-runs/${OPEN_ID} app`,
    ]);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM17 AC11a: the live case without the Sibling (cause (a)) -> 'another run is still open', exit 0, whatever the lookup says", () => {
    const r = live({
      list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.1.pending`), row("144536667417", "47185471156.1.2026-12-03T19:29:43Z"), row("144538584496", "47186139298.1.2026-12-03T19:35:02Z")),
    });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["of another attempt (<id>.2.<time> for <id>.1.pending)", row(LIVE_SIBLING, `${LIVE_RUN}.2.2026-12-03T19:29:26Z`)],
    ["of another App (654321)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { app: "654321" })],
    ["of GitHub Actions (15368)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { app: "15368" })],
    ["not completed (in_progress)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { status: "in_progress" })],
    ["not completed (queued)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { status: "queued" })],
    ["with an empty status", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { status: "" })],
    ["with a malformed time (G6: <id>.1.2026-12-03T19:29Z)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29Z`)],
    ["with a time plus a suffix (<id>.1.<time>x)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Zx`)],
    ["on another head (G1)", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { head: OTHER_HEAD })],
    ["with another name", row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`, { name: "merge-gate-x" })],
    ["of another run id with the same digits prefix (1<id>.1.<time>)", row(LIVE_SIBLING, `1${LIVE_RUN}.1.2026-12-03T19:29:26Z`)],
    ["of a malformed line (7 fields)", `${row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`)}\tx`],
  ])("TM18 AC11a: the only would-be Sibling is %s -> not a Sibling: 'another run is still open', exit 0", (_n, sib) => {
    const r = live({ list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.1.pending`), sib) });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect(callsOn(r, LIVE_SIBLING)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["newer than this run's read", "2026-12-05T10:00:01Z"],
    ["equal to this run's read", LIVE_RT],
  ])("TM19 AC11a: a Sibling %s -> 'superseded by a newer run' (the Sibling is ordered normally)", (_n, t) => {
    const r = live({ list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.1.pending`), row(LIVE_SIBLING, `${LIVE_RUN}.1.${t}`)) });
    ownVerdict(r, OPEN_ID, "failure", "superseded by a newer run", 0);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM20 AC11: superseded attempt (status in_progress, run_attempt 2, key attempt 1) with a Sibling <id>.1.<time> -> ignored: success", () => {
    const r = live({ byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { status: "in_progress", attempt: "2" }) } });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM20 AC11a: superseded attempt without a Sibling <id>.1.<time> -> 'another run is still open'", () => {
    const r = live({
      list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.1.pending`), row("9300", `${LIVE_RUN}.2.2026-12-03T19:40:00Z`)),
      byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { status: "in_progress", attempt: "2" }) },
    });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["newer", "2026-12-05T10:00:01Z"],
    ["equal", LIVE_RT],
  ])("TM23 AC11: an ignored check plus another App check with a %s key -> still 'superseded by a newer run'", (_n, t) => {
    const r = live({ list: liveRows(row("9300", `47190000000.1.${t}`)) });
    ownVerdict(r, OPEN_ID, "failure", "superseded by a newer run", 0);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM23 AC11: an ignored check plus a malformed key -> 'another App check can't be ordered' (the ignore rule never hides a malformed key)", () => {
    const r = live({ list: liveRows(row("9300", "hello")) });
    ownVerdict(r, OPEN_ID, "failure", "another App check can't be ordered", 0);
    expect4cb(r, [OPEN_ID]);
  });

  const two = (second: string) =>
    rowsOf(OWN_ROW, row("9101", "7001.1.pending"), row("9102", "7001.1.2026-12-03T09:00:00Z"), row("9103", "7002.3.pending"), row("9104", "7002.3.2026-12-03T09:10:00Z"), ...(second ? [second] : []));
  it("TM24 AC11c: two ignorable checks of different runs, both with Siblings and finished -> success, one lookup each", () => {
    const r = report4({ list: two(""), byId: { "runs-7001": runAns("7001"), "runs-7002": runAns("7002", { status: "in_progress", attempt: "4" }) } });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(lookupIds(r)).toEqual(["7001", "7002"]);
    expect(callsOn(r, "9101")).toEqual([]);
    expect(callsOn(r, "9103")).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["the second run still open", { "runs-7001": runAns("7001"), "runs-7002": runAns("7002", { status: "in_progress", attempt: "3" }) }],
    ["the first run still open", { "runs-7001": runAns("7001", { status: "queued" }), "runs-7002": runAns("7002", { attempt: "3" }) }],
    ["the second lookup failing", { "runs-7001": runAns("7001"), "runs-7002": { err: "gh: HTTP 500" } }],
  ] as [string, Record<string, Answer>][])("TM24 AC11c: two candidates, one finished and %s -> 'another run is still open'", (_n, byId) => {
    const r = report4({ list: two(""), byId });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect4cb(r, [OPEN_ID]);
  });
});

describe("gate-report.sh: the runs lookup fails closed (task 4cb AC11, AC11b, AC13c; TM21, TM22, TM31)", () => {
  // Every case: the live list (Sibling present), so only the lookup decides. [name, answer, raw values never logged]
  const RAW = "raw-answer-marker-5b2e";
  const ANSWERS: [string, Answer, string[]][] = [
    ["404", { err: `gh: Not Found (HTTP 404) ::error::${RAW}` }, [RAW]],
    ["403", { err: `gh: Resource not accessible by integration (HTTP 403) ${RAW}` }, [RAW]],
    ["500", { err: `gh: HTTP 500 ${RAW}` }, [RAW]],
    ["network error (exit 1)", { err: `error connecting to api.github.com ${RAW}` }, [RAW]],
    ["gh exits 4", { err: `gh: auth required ${RAW}`, rc: 4 }, [RAW]],
    ["empty output", "", []],
    ["a blank line only", "\n", []],
    ["non-JSON body (gh --jq fails)", { err: `failed to parse jq expression: invalid character '<' ${RAW}` }, [RAW]],
    ["path .github/workflows/gate2.yml", runAns(LIVE_RUN, { path: `.github/workflows/gate2-${RAW}.yml` }), [RAW]],
    ["path missing (empty field)", runAns(LIVE_RUN, { path: "" }), []],
    ["path 'null'", runAns(LIVE_RUN, { path: "null" }), []],
    ["path ./.github/workflows/gate.yml", runAns(LIVE_RUN, { path: "./.github/workflows/gate.yml" }), []],
    ["path .github/workflows/Gate.yml", runAns(LIVE_RUN, { path: ".github/workflows/Gate.yml" }), []],
    ["path with a trailing CR", runAns(LIVE_RUN, { path: `${GATE_WF}\r` }), []],
    ["event pull_request", runAns(LIVE_RUN, { event: "pull_request" }), []],
    ["event workflow_dispatch", runAns(LIVE_RUN, { event: "workflow_dispatch" }), []],
    ["event missing (empty field)", runAns(LIVE_RUN, { event: "" }), []],
    ["event 'null'", runAns(LIVE_RUN, { event: "null" }), []],
    ["status in_progress, run_attempt equal to the key's (1)", runAns(LIVE_RUN, { status: "in_progress" }), []],
    ["status queued", runAns(LIVE_RUN, { status: "queued" }), []],
    ["status waiting", runAns(LIVE_RUN, { status: "waiting" }), []],
    ["status requested", runAns(LIVE_RUN, { status: "requested" }), []],
    ["status pending", runAns(LIVE_RUN, { status: "pending" }), []],
    ["status missing (empty field)", runAns(LIVE_RUN, { status: "" }), []],
    ["status 'null'", runAns(LIVE_RUN, { status: "null" }), []],
    ["status Completed (case)", runAns(LIVE_RUN, { status: "Completed" }), []],
    ["status 'completed ' (trailing space)", runAns(LIVE_RUN, { status: "completed " }), []],
    ["status foo, run_attempt 2, key attempt 1 (G2)", runAns(LIVE_RUN, { status: "foo", attempt: "2" }), []],
    ["status '' with run_attempt 2 (G2)", runAns(LIVE_RUN, { status: "", attempt: "2" }), []],
    ["run_attempt non-numeric (abc), in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "abc" }), []],
    ["run_attempt missing ('null'), in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "null" }), []],
    ["run_attempt missing (empty), in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "" }), []],
    ["run_attempt 0, in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "0" }), []],
    ["run_attempt 010, in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "010" }), []],
    ["run_attempt 10 digits, in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "1234567890" }), []],
    ["run_attempt -2, in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "-2" }), []],
    ["run_attempt '2.0', in_progress", runAns(LIVE_RUN, { status: "in_progress", attempt: "2.0" }), []],
    ["run_attempt missing ('null'), completed (Definitions: run_attempt must be valid in every case)", runAns(LIVE_RUN, { attempt: "null" }), []],
    ["run_attempt 0, completed", runAns(LIVE_RUN, { attempt: "0" }), []],
    ["answer .id another run", runAns("47185444353"), []],
    ["answer .id with a leading zero", runAns(`0${LIVE_RUN}`), []],
    ["answer .id 'null'", runAns("null"), []],
    ["4 fields", `${LIVE_RUN}\t${GATE_WF}\tpull_request_target\tcompleted\n`, []],
    ["6 fields", `${LIVE_RUN}\t${GATE_WF}\tpull_request_target\tcompleted\t1\tx\n`, []],
    ["a raw tab inside the path field", runAns(LIVE_RUN, { path: `${GATE_WF}\tx` }), []],
    ["an escaped tab (\\t, as @tsv prints it) inside the path field", runAns(LIVE_RUN, { path: `${GATE_WF}\\tx` }), []],
    ["a newline inside a field (two lines)", `${LIVE_RUN}\t${GATE_WF}\npull_request_target\tcompleted\t1\n`, []],
    ["an escaped newline (\\n) inside the status field", runAns(LIVE_RUN, { status: "completed\\n" }), []],
    ["the answer twice (two lines)", `${LIVE_FINISHED}${LIVE_FINISHED}`, []],
  ];
  it.each(ANSWERS)("TM21 AC11/AC11b: runs lookup answers %s -> stays pending: 'another run is still open', exit 0, no call on the pending check, nothing raw logged", (_n, answer, raw) => {
    const r = live({ byId: { [`runs-${LIVE_RUN}`]: answer } });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(lookupIds(r)).toEqual([LIVE_RUN]);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect4cb(r, [OPEN_ID], [], raw);
  });

  it("TM21 AC11b (G4): status completed, run_attempt 1 for a key of attempt 2 (Sibling <id>.2.<time> present) -> 'another run is still open'", () => {
    const r = live({
      list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.2.pending`), row(LIVE_SIBLING, `${LIVE_RUN}.2.2026-12-03T19:29:26Z`)),
      byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { status: "completed", attempt: "1" }) },
    });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(lookupIds(r)).toEqual([LIVE_RUN]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["completed, run_attempt equal", "completed", "1"],
    ["completed, run_attempt higher", "completed", "3"],
    ["in_progress, run_attempt higher", "in_progress", "2"],
    ["queued, run_attempt higher", "queued", "2"],
    ["waiting, run_attempt higher", "waiting", "2"],
    ["requested, run_attempt higher", "requested", "2"],
    ["pending, run_attempt higher", "pending", "2"],
    ["completed, run_attempt with 9 digits", "completed", "123456789"],
  ])("AC11 (Finished run): a valid answer (%s) with a Sibling -> ignored: success", (_n, status, attempt) => {
    const r = live({ byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { status, attempt }) } });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(callsOn(r, LIVE_PENDING)).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it("AC11 (Finished run): attempts compared base-10 (key attempt 9, run_attempt 10, in_progress) -> ignored; (key attempt 10, run_attempt 9, completed) -> not finished", () => {
    const up = live({
      list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.9.pending`), row(LIVE_SIBLING, `${LIVE_RUN}.9.2026-12-03T19:29:26Z`)),
      byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { status: "in_progress", attempt: "10" }) },
    });
    ownVerdict(up, OPEN_ID, "success", "gate-check: PASS", 0);
    expect4cb(up, [OPEN_ID]);
    const down = live({
      list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.10.pending`), row(LIVE_SIBLING, `${LIVE_RUN}.10.2026-12-03T19:29:26Z`)),
      byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { status: "completed", attempt: "9" }) },
    });
    ownVerdict(down, OPEN_ID, "failure", "another run is still open", 0);
    expect4cb(down, [OPEN_ID]);
  });

  // TM22: keys outside the strict candidate regex are malformed; no lookup is made, even with a same-prefix
  // "Sibling" and a finished answer ready in the stub.
  const t = "2026-12-03T09:00:00Z";
  it.each([
    ["0.1.pending", "0", "1"],
    ["01.1.pending", "01", "1"],
    ["a 21-digit run id", "123456789012345678901", "1"],
    ["5.0.pending", "5", "0"],
    ["5.01.pending", "5", "01"],
    ["5.1234567890.pending", "5", "1234567890"],
  ])("TM22 AC11b: key %s -> 'another App check can't be ordered', no lookup made", (_n, run, att) => {
    const r = report4({
      list: rowsOf(OWN_ROW, row("9100", `${run}.${att}.pending`), row("9101", `${run}.${att}.${t}`)),
      byId: { [`runs-${run}`]: runAns(run, { attempt: String(Number(att) || 1) }) },
    });
    ownVerdict(r, OPEN_ID, "failure", "another App check can't be ordered", 0);
    expect(lookups(r)).toEqual([]);
    expect(callsOn(r, "9100")).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["a 20-digit run id", "99999999999999999999", "1"],
    ["a 9-digit attempt", "5", "123456789"],
  ])("TM22 AC11b: boundary key with %s is a candidate: Sibling + finished lookup -> success", (_n, run, att) => {
    const r = report4({ list: rowsOf(OWN_ROW, row("9100", `${run}.${att}.pending`), row("9101", `${run}.${att}.${t}`)), byId: { [`runs-${run}`]: runAns(run, { attempt: att }) } });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(lookupIds(r)).toEqual([run]);
    expect4cb(r, [OPEN_ID]);
  });
});

describe("gate-report.sh: lookup limits and tokens (task 4cb AC13, AC13a, AC13b; TM25-TM28)", () => {
  it("TM25 AC13b: the same run id in two pending checks (attempts 1 and 2, both with Siblings) -> one lookup only; finished for both -> success", () => {
    const r = report4({
      list: rowsOf(OWN_ROW, row("9101", "7001.1.pending"), row("9102", "7001.1.2026-12-03T09:00:00Z"), row("9103", "7001.2.pending"), row("9104", "7001.2.2026-12-03T09:05:00Z")),
      byId: { "runs-7001": runAns("7001", { status: "completed", attempt: "2" }) },
    });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(lookupIds(r)).toEqual(["7001"]);
    expect4cb(r, [OPEN_ID]);
  });

  const many = (n: number) => {
    const ids = Array.from({ length: n }, (_, i) => String(7001 + i));
    const list = rowsOf(OWN_ROW, ...ids.flatMap((id, i) => [row(String(9101 + 2 * i), `${id}.1.pending`), row(String(9102 + 2 * i), `${id}.1.2026-12-03T09:00:00Z`)]));
    const byId = Object.fromEntries(ids.map((id) => [`runs-${id}`, runAns(id)]));
    return { ids, list, byId };
  };
  it("TM25 AC13b: 11 distinct candidate run ids, all finished with Siblings -> 10 lookups (listing order), the rest pending -> 'another run is still open'", () => {
    const { ids, list, byId } = many(11);
    const r = report4({ list, byId });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(lookupIds(r)).toEqual(ids.slice(0, 10));
    expect4cb(r, [OPEN_ID]);
  });

  it("TM25 AC13b: exactly 10 distinct candidate run ids, all finished -> 10 lookups, success", () => {
    const { ids, list, byId } = many(10);
    const r = report4({ list, byId });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect(lookupIds(r)).toEqual(ids);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM25 AC13b: a failed lookup is not retried (one call per run id even when it fails)", () => {
    const r = live({
      list: rowsOf(OWN_ROW, row(LIVE_PENDING, `${LIVE_RUN}.1.pending`), row(LIVE_SIBLING, `${LIVE_RUN}.1.2026-12-03T19:29:26Z`), row("9300", `${LIVE_RUN}.2.pending`), row("9301", `${LIVE_RUN}.2.2026-12-03T19:30:00Z`)),
      byId: { [`runs-${LIVE_RUN}`]: { err: "gh: HTTP 502" } },
    });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(lookupIds(r)).toEqual([LIVE_RUN]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["'gate-check: FAIL'", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "gate-check: FAIL", 0],
    ["success without PASS", { JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "gate output does not end with gate-check: PASS", 1],
    ["stale attempt", { JUDGE_ATTEMPT: "2" }, "stale attempt: re-run all jobs", 1],
    ["judge cancelled", { JUDGE_RESULT: "cancelled" }, "gate did not run (judge job: cancelled)", 1],
  ] as [string, Record<string, string>, string, number][])("TM26 AC13b: verdict %s with another run's pending check (Sibling, finished) -> no runs lookup at all, the workflow token never used", (_n, env, title, code) => {
    const r = live({ env });
    ownVerdict(r, OPEN_ID, "failure", title, code);
    expect(lookups(r)).toEqual([]);
    expect(r.calls.filter((c) => c.token === "runs")).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM27 AC13: every check-runs call (GET, POST, listing, own PATCH, leftover PATCH) carried the App token; the runs lookup the workflow token and --method GET", () => {
    const r = live({ open: { err: "gh: HTTP 502" }, list: liveRows(row(NEW_ID, OWN_KEY)) });
    ownVerdict(r, NEW_ID, "success", "gate-check: PASS", 0);
    expect(r.calls.map((c) => `${methodOf(c)} ${pathOf(c).replace(/\?.*$/, "")} ${c.token}`)).toEqual([
      `GET repos/owner/repo/check-runs/${OPEN_ID} app`,
      "POST repos/owner/repo/check-runs app",
      `GET repos/owner/repo/commits/${HEAD}/check-runs app`,
      `GET repos/owner/repo/actions/runs/${LIVE_RUN} runs`,
      `PATCH repos/owner/repo/check-runs/${NEW_ID} app`,
      `PATCH repos/owner/repo/check-runs/${OPEN_ID} app`,
    ]);
    expect(fields(patches(r)[1])).toEqual(LEFTOVER_BODY(NEW_ID, `${RUN}.1.${LIVE_RT}`));
    expect4cb(r, [NEW_ID], [OPEN_ID]);
  });

  it("TM27 AC13: the rate_limit fallback (no read time) carries the App token; the workflow token is not used", () => {
    const r = live({ env: { JUDGE_RESULT: "cancelled", JUDGE_READ_TIME: "" } });
    ownVerdict(r, OPEN_ID, "failure", "gate output missing (judge job: cancelled, see the gate-run log)", 1);
    const rate = r.calls.filter((c) => c.args.includes("rate_limit"));
    expect(rate).toHaveLength(1);
    expect(rate[0].token).toBe("app");
    expect(r.calls.filter((c) => c.token === "runs")).toEqual([]);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["empty", ""],
    ["unset", undefined],
  ] as [string, string | undefined][])("TM28 AC13a: RUNS_READ_TOKEN %s -> no lookup, the candidate stays pending ('another run is still open'), exit 0 (not 1)", (_n, v) => {
    const r = live({ env: { RUNS_READ_TOKEN: v } });
    ownVerdict(r, OPEN_ID, "failure", "another run is still open", 0);
    expect(lookups(r)).toEqual([]);
    expect(r.stdout).not.toMatch(/^::error::/m);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM28 AC13a: RUNS_READ_TOKEN empty and no candidate -> success, exit 0", () => {
    const r = report4({ env: { RUNS_READ_TOKEN: "" }, list: rowsOf(OWN_ROW, row("9100", "4999.1.2026-12-03T09:00:00Z")) });
    ownVerdict(r, OPEN_ID, "success", "gate-check: PASS", 0);
    expect4cb(r, [OPEN_ID]);
  });

  it("TM31 AC13c: across the live fixtures neither fake token appears in the log, a call's arguments or the check text", () => {
    for (const r of [live(), live({ byId: { [`runs-${LIVE_RUN}`]: runAns(LIVE_RUN, { path: ".github/workflows/evil.yml" }) } })]) {
      const all = [r.stdout, r.stderr, ...r.calls.flatMap((c) => [...c.args, c.text ?? ""])].join("\n");
      expect(all.includes(FAKE_RUNS_TOKEN)).toBe(false);
      expect(all.includes(FAKE_TOKEN)).toBe(false);
      expect(logOf(r)).not.toContain("evil.yml");
    }
  });
});

describe("gate-report.sh: fallback server time and titles (task 4cb AC17, AC18; TM33, TM34)", () => {
  it("TM33 AC17: fallback read with 64 KiB of headers (Date after 60 KiB) -> the order key is that Date", () => {
    const r = report4({ env: { JUDGE_RESULT: "cancelled", JUDGE_READ_TIME: "" }, rate: `${bigHeaders("Fri, 04 Dec 2026 08:00:07 GMT")}5000\n` });
    const f = ownVerdict(r, OPEN_ID, "failure", "gate output missing (judge job: cancelled, see the gate-run log)", 1);
    expect(f.external_id).toBe(`${RUN}.1.2026-12-04T08:00:07Z`);
    expect(r.stdout).not.toContain("::warning::gate-report: no GitHub server time");
  });

  it("TM33 AC17: no Date in 64 KiB of headers -> the existing warning and the 1970 fallback, unchanged (G2)", () => {
    const r = report4({ env: { JUDGE_RESULT: "cancelled", JUDGE_READ_TIME: "" }, rate: `${bigHeaders(null)}5000\n` });
    const f = ownVerdict(r, OPEN_ID, "failure", "gate output missing (judge job: cancelled, see the gate-run log)", 1);
    expect(f.external_id).toBe(`${RUN}.1.1970-01-01T00:00:00Z`);
    const warn = "::warning::gate-report: no GitHub server time available; this failure gets the lowest order key";
    expect(r.stdout).toContain(warn);
    expect(at4cb("scripts/gate-report.sh")).toContain(warn.replace("::warning::gate-report: ", ""));
  });

  const HINT = "The judge job gave no valid output: the reason is in the gate-run job's log of the linked run.";
  it.each([
    ["failure (e.g. it failed at 'Only PRs into main can pass')", { JUDGE_RESULT: "failure", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "failure"],
    ["cancelled", { JUDGE_RESULT: "cancelled", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "cancelled"],
    ["skipped", { JUDGE_RESULT: "skipped", JUDGE_ATTEMPT: "", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: "" }, "skipped"],
    ["failure with output but no read time (output not valid)", { JUDGE_RESULT: "failure", JUDGE_READ_TIME: "", JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "failure"],
    ["failure with output not base64", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: "!!!!" }, "failure"],
  ] as [string, Record<string, string>, string][])("TM34 AC18: judge %s without valid output -> title 'gate output missing (judge job: <result>, see the gate-run log)'; the Summary points to the gate-run job's log", (_n, env, result) => {
    const r = report4({ env });
    const f = ownVerdict(r, OPEN_ID, "failure", `gate output missing (judge job: ${result}, see the gate-run log)`, 1);
    expect(f["output[summary]"]).toMatch(/the reason is in the gate-run job's log of the linked run/);
    expect(f["output[summary]"]).toContain(HINT);
    expect4cb(r, [OPEN_ID]);
  });

  it.each([
    ["success without output", { JUDGE_OUTPUT_B64: "" }, "gate output missing"],
    ["cancelled with a valid output", { JUDGE_RESULT: "cancelled" }, "gate did not run (judge job: cancelled)"],
    ["failure with a real FAIL", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64(FAIL_OUT) }, "gate-check: FAIL"],
    ["failure with output but no verdict line", { JUDGE_RESULT: "failure", JUDGE_OUTPUT_B64: b64("x\nfatal\n") }, "gate failed before its verdict"],
  ] as [string, Record<string, string>, string][])("TM34 AC18: the other 4ca titles are unchanged (%s) and carry no gate-run hint", (_n, env, title) => {
    const r = report4({ env });
    const f = ownVerdict(r, OPEN_ID, "failure", title, title === "gate-check: FAIL" ? 0 : 1);
    expect(f["output[summary]"]).not.toContain("gate-run");
    expect(at4cb("scripts/gate-report.sh")).toContain(`"${title}"`.replace(/"gate did not run \(judge job: cancelled\)"/, 'gate did not run (judge job: $RESULT)'));
  });
});

describe("gate.yml read step under bash -e -o pipefail (task 4cb AC16; TM32)", () => {
  const read = stepsOf(JOBS[JUDGE_JOB] ?? []).find((s) => /^\s+id: read\s*$/m.test(s.text))?.text ?? "";
  const BASE_READ = snippet(read, /^\s+if ! base=\$\(gh api --method GET --include/, /echo "read_time=\$read_time" >> "\$GITHUB_OUTPUT"/);
  /** The read step's base read, run as the runner does (bash -e -o pipefail). `broken`: a tool on PATH that fails. */
  function readE(ghOut: string, broken?: "awk" | "tr") {
    const d = tempDir("gate-app-read4cb-");
    const bin = join(d, "bin");
    mkdirSync(bin);
    writeFileSync(join(d, "answer"), ghOut);
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\ncat "${posix(join(d, "answer"))}"\n`);
    chmodSync(join(bin, "gh"), 0o755);
    if (broken) {
      writeFileSync(join(bin, broken), "#!/usr/bin/env bash\ncat > /dev/null\nexit 2\n");
      chmodSync(join(bin, broken), 0o755);
    }
    writeFileSync(join(d, "read.sh"), BASE_READ);
    const r = spawnSync(BASH, ["-e", "-o", "pipefail", posix(join(d, "read.sh"))], {
      env: { ...process.env, [PATH_KEY]: bin + delimiter + (process.env[PATH_KEY] ?? ""), RUNNER_TEMP: posix(d), GITHUB_OUTPUT: posix(join(d, "out")), REPO: "owner/repo", PR: "7" },
      encoding: "utf8",
    });
    return {
      code: r.status,
      stdout: r.stdout,
      outputs: existsSync(join(d, "out")) ? parseOutputs(readFileSync(join(d, "out"), "utf8")) : {},
      base: existsSync(join(d, "base")) ? readFileSync(join(d, "base"), "utf8") : "",
    };
  }
  const ERR = "::error::could not read the PR's current base branch or GitHub's server time (GitHub API); the gate fails closed, re-run the job";

  it("TM32 AC16: 64 KiB of response headers with the Date line after 60 KiB -> the correct read_time, base main, exit 0", () => {
    const h = bigHeaders("Thu, 03 Dec 2026 10:00:07 GMT");
    expect(h.length).toBeGreaterThanOrEqual(64 * 1024);
    expect(h.indexOf("\r\nDate: ")).toBeGreaterThan(60 * 1024);
    const r = readE(`${h}main\n`);
    expect(r.code, r.stdout).toBe(0);
    expect(r.outputs).toEqual({ read_time: "2026-12-03T10:00:07Z" });
    expect(r.base).toBe("main\n");
  });

  it.each([
    ["no Date header", bigHeaders(null)],
    ["an unparsable Date", bigHeaders("not a date at all")],
    ["no Date, small headers", "HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n"],
    ["an unparsable Date, small headers", "HTTP/2.0 200 OK\r\nDate: 99 Foo 2026 xx:yy GMT\r\n\r\n"],
  ])("TM32 AC16: %s -> the existing ::error:: line, exit 1, no read_time", (_n, h) => {
    const r = readE(`${h}main\n`);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(ERR);
    expect(r.outputs.read_time).toBeUndefined();
  });

  it.each([["awk"], ["tr"]] as ["awk" | "tr"][])("TM32 AC16: the header pipeline itself fails (%s exits 2) -> an ::error:: line before the step exits (never silent)", (tool) => {
    const r = readE(`${bigHeaders("Thu, 03 Dec 2026 10:00:07 GMT")}main\n`, tool);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toMatch(/^::error::/m);
    expect(r.outputs.read_time).toBeUndefined();
  });
});
