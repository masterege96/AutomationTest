// Shared fixture for scripts/bootstrap-check.sh tests (task 4ia: moved out of verify-fixes.test.ts unchanged, so the
// framework tests and the pilot-only history tests use one fixture). Not a test file: it registers no test.
//
// Every run happens in a temporary git repo outside the worktree ("fixture repo") and a fake `gh` on PATH with canned
// JSON. No real network or GitHub call. Windows: Git Bash is called explicitly (a plain `bash` may be WSL).
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, type ExpectStatic } from "vitest";

export const ROOT = process.cwd();
export const BASH =
  process.platform === "win32" ? join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe") : "bash";
export const posix = (p: string) => p.split("\\").join("/");
export const BOOTSTRAP = posix(join(ROOT, "scripts", "bootstrap-check.sh"));
export const RUN_TIMEOUT = 170_000;
export const TEST_TIMEOUT = 180_000;

// ---------- temp dirs ----------
export const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
export function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}
export function writeFiles(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}
export function writeExecutable(path: string, content: string) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

// ---------- env ----------
export const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
export const SHELL_SECRET_VARS = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "STRIPE_SECRET_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "DATABASE_URL",
] as const;

/** process.env without anything that changes verify.sh's behaviour, plus a per-run TEMP and an optional PATH. */
export function cleanEnv(tmp: string, path: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    const u = k.toUpperCase();
    if (["CI", "GITHUB_HEAD_REF", "GITHUB_ACTIONS", "DESTRUCTIVE_APPROVED", ...SHELL_SECRET_VARS].includes(u)) delete env[k];
    if (u.startsWith("DB_LOCK_")) delete env[k]; // tasks/4g: never the caller's lock token; fixtures take their own lock
    if (u === "TEMP" || u === "TMP" || u === "TMPDIR") delete env[k];
  }
  env[PATH_KEY] = path;
  env.TEMP = tmp;
  env.TMP = tmp;
  env.TMPDIR = posix(tmp);
  return { ...env, ...extra };
}

export type Run = { code: number | null; stdout: string; stderr: string };

export function runBash(script: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(BASH, [script, ...args], { cwd, env });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    const timer = setTimeout(() => child.kill(), RUN_TIMEOUT);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: stdout.replace(/\r\n/g, "\n"), stderr: stderr.replace(/\r\n/g, "\n") });
    });
  });
}

export function git(cwd: string, ...args: string[]) {
  const r = spawnSync(
    "git",
    ["-c", "user.name=qa-test", "-c", "user.email=qa-test@example.invalid", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}

/** A git repo with `committed` on main, then a task branch, then `files` written uncommitted. */
export function makeRepo(committed: Record<string, string>, files: Record<string, string> = {}): string {
  const dir = tempDir("qa4d-repo-");
  writeFiles(dir, committed);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", "test/qa4d-fixture");
  writeFiles(dir, files);
  return dir;
}

// ---------- output helpers ----------
export const outLines = (s: string) => s.split("\n");
export const RESULT_RE = /^ {2}(PASS|FAIL|SKIP|RISK) {2}/;
export const resultLines = (s: string) => outLines(s).filter((l) => RESULT_RE.test(l));
export const summary = (s: string) => outLines(s).filter((l) => l.trim() !== "").pop() ?? "";
/** Indented detail lines printed under a result line (8 spaces), without the indent. */
export function detailOf(s: string, line: string): string[] {
  const ls = outLines(s);
  const i = ls.indexOf(line);
  if (i < 0) return [];
  const out: string[] = [];
  for (let k = i + 1; k < ls.length && ls[k].startsWith("        "); k++) out.push(ls[k].slice(8));
  return out;
}
/** Result lines of one `[section]`. */
export function section(s: string, name: string): string[] {
  const ls = outLines(s);
  const i = ls.indexOf(`[${name}]`);
  if (i < 0) return [];
  const out: string[] = [];
  for (let k = i + 1; k < ls.length && !/^\[.*\]$/.test(ls[k]) && ls[k] !== ""; k++) out.push(ls[k]);
  return out;
}

// ---------- fake values (generated at run time, never committed) ----------
export type Expect = ExpectStatic;

// ---------- bootstrap-check fixture (task 4d S19, 4ca merge-gate, 4ia settings) ----------
export type GhAnswer = unknown; // object -> JSON; string -> raw stdout; { err } -> stderr + exit 1
export interface GhScenario {
  authRc?: number;
  protection?: GhAnswer;
  env?: GhAnswer;
  policies?: GhAnswer;
  secrets?: GhAnswer;
  /** Task 4ca: GET .../branches/main/protection/required_status_checks (the merge-gate pin). */
  checks?: GhAnswer;
  /** Task 4ca: GET .../environments/merge-gate, its deployment-branch-policies, its variable GATE_APP_ID. */
  mgEnv?: GhAnswer;
  mgPolicies?: GhAnswer;
  mgVar?: GhAnswer;
  /** Task 4ia (AC-A8): GET .../actions/permissions/workflow, .../actions/organization-secrets, repos/{owner}/{repo}. */
  wfPerms?: GhAnswer;
  orgSecrets?: GhAnswer;
  repo?: GhAnswer;
  pretty?: boolean;
}
export const err = (msg: string) => ({ err: msg });
// Task 4ia (AC-A8): protection as the README checklist sets it: admins included, no force pushes or deletion,
// verify/db-check/secrets from GitHub Actions (15368).
export const PROTECTION = {
  url: "x",
  required_status_checks: {
    strict: true,
    contexts: ["verify", "db-check", "secrets"],
    checks: [
      { context: "verify", app_id: 15368 },
      { context: "db-check", app_id: 15368 },
      { context: "secrets", app_id: 15368 },
    ],
  },
  required_pull_request_reviews: { required_approving_review_count: 0 },
  enforce_admins: { url: "x", enabled: true },
  allow_force_pushes: { enabled: false },
  allow_deletions: { enabled: false },
};
export const ENV_CUSTOM = { id: 1, name: "production", protection_rules: [], deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };
export const policies = (...p: { name: string; type?: string }[]) => ({
  total_count: p.length,
  branch_policies: p.map((x, i) => ({ id: i + 1, node_id: `MDE2${i}`, ...x })),
});
export const secretsPage = (...names: string[]) => ({
  total_count: names.length,
  secrets: names.map((name) => ({ name, created_at: "2026-11-25T00:00:00Z", updated_at: "2026-11-25T00:00:00Z" })),
});
// Task 4ca: the merge-gate App pin and environment as they are after the person's steps P3 and P5 (App id 123456).
export const APP_ID = 123456;
export const requiredChecks = (mergeGateAppId: number | null | undefined) => ({
  url: "x",
  strict: true,
  contexts: ["verify", "db-check", "secrets", "merge-gate"],
  checks: [
    { context: "verify", app_id: 15368 },
    { context: "db-check", app_id: 15368 },
    { context: "secrets", app_id: 15368 },
    mergeGateAppId === undefined ? { context: "merge-gate" } : { context: "merge-gate", app_id: mergeGateAppId },
  ],
});
export const MG_ENV = { id: 2, name: "merge-gate", protection_rules: [], deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };
export const mgVar = (value: string) => ({ name: "GATE_APP_ID", value, created_at: "2026-12-03T00:00:00Z", updated_at: "2026-12-03T00:00:00Z" });
export const GOOD: GhScenario = {
  protection: PROTECTION,
  env: ENV_CUSTOM,
  policies: policies({ name: "main", type: "branch" }),
  secrets: secretsPage("OTHER_TOKEN"),
  checks: requiredChecks(APP_ID),
  mgEnv: MG_ENV,
  mgPolicies: policies({ name: "main", type: "branch" }),
  mgVar: mgVar(String(APP_ID)),
  wfPerms: { default_workflow_permissions: "read", can_approve_pull_request_reviews: false },
  orgSecrets: secretsPage(),
  repo: { id: 1, name: "fixture", owner: { login: "qa-owner", id: 7, type: "User", site_admin: false } },
};

export function bootstrapRepo(extra: Record<string, string> = {}): string {
  const node = process.versions.node;
  const repo = makeRepo({
    ".gitignore": ".env*\n!.env.example\nnode_modules/\n",
    ".gitattributes": "* text=auto eol=lf\n",
    ".github/pull_request_template.md": "## What\n",
    ".github/workflows/ci.yml":
      "on:\n  pull_request:\njobs:\n  verify:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: bash scripts/verify.sh\n      - run: gitleaks detect\n",
    ".nvmrc": `${node}\n`,
    "package.json":
      JSON.stringify(
        {
          name: "qa4d-bootstrap",
          private: true,
          engines: { node },
          packageManager: "npm@11.6.1",
          scripts: { typecheck: "node -v", lint: "node -v", test: "node -v", build: "node -v" },
        },
        null,
        2,
      ) + "\n",
    "package-lock.json": '{\n  "name": "qa4d-bootstrap",\n  "lockfileVersion": 3,\n  "packages": {}\n}\n',
    "PROJECT_CONTEXT.md": "# Project context\n\n- **Hosting type:** Supabase-hosted (cloud)\n",
    "scripts/verify.sh": "#!/usr/bin/env bash\n",
  });
  git(repo, "remote", "add", "origin", "https://example.invalid/qa/fixture.git");
  writeFiles(repo, extra);
  return repo;
}

/** PATH without any gh. Windows: drop dirs holding gh.exe. Elsewhere such a dir is replaced by a symlink farm without gh. */
export function pathWithoutGh(): string {
  return (process.env[PATH_KEY] ?? "")
    .split(delimiter)
    .filter(Boolean)
    .flatMap((d) => {
      if (!["gh", "gh.exe", "gh.cmd"].some((n) => existsSync(join(d, n)))) return [d];
      if (process.platform === "win32") return [];
      const farm = tempDir("qa4d-nogh-");
      for (const n of readdirSync(d)) {
        if (n === "gh") continue;
        try {
          symlinkSync(join(d, n), join(farm, n));
        } catch {
          /* unreadable entry: skip */
        }
      }
      return [farm];
    })
    .join(delimiter);
}

export async function bootstrap(sc: GhScenario | "no-gh", args: string[] = [], files: Record<string, string> = {}, script = BOOTSTRAP) {
  const repo = bootstrapRepo(files);
  const tmp = tempDir("qa4d-tmp-");
  const stub = join(tempDir("qa4d-gh-"), "bin");
  mkdirSync(stub);
  let path: string;
  if (sc === "no-gh") {
    path = pathWithoutGh();
  } else {
    writeExecutable(
      join(stub, "gh"),
      [
        "#!/usr/bin/env bash",
        'D="$(cd "$(dirname "$0")" && pwd)"',
        'printf \'%s\\n\' "$*" >> "$D/calls.log"',
        'if [ "$1" = auth ]; then exit "$(cat "$D/auth.rc" 2>/dev/null || echo 0)"; fi',
        '[ "$1" = api ] || { echo "gh stub: unexpected call" >&2; exit 98; }',
        'case "$*" in',
        // Task 4ca paths first: the merge-gate environment's paths also contain deployment-branch-policies.
        "  *environments/merge-gate/deployment-branch-policies*) k=mgPolicies ;;",
        "  *environments/merge-gate/variables/GATE_APP_ID*) k=mgVar ;;",
        "  *environments/merge-gate*) k=mgEnv ;;",
        "  *branches/main/protection/required_status_checks*) k=checks ;;",
        // Task 4ia: Actions settings, organization secrets, the repository itself (exact path).
        "  *actions/permissions/workflow*) k=wfPerms ;;",
        "  *actions/organization-secrets*) k=orgSecrets ;;",
        "  *' repos/{owner}/{repo}') k=repo ;;",
        "  *deployment-branch-policies*) k=policies ;;",
        "  *environments/production*) k=env ;;",
        "  *actions/secrets*) k=secrets ;;",
        "  *branches/main/protection*) k=protection ;;",
        '  *) echo "gh stub: unexpected api path" >&2; exit 98 ;;',
        "esac",
        'if [ -f "$D/$k.err" ]; then cat "$D/$k.err" >&2; exit 1; fi',
        '[ -f "$D/$k.out" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }',
        'cat "$D/$k.out"',
        "",
      ].join("\n"),
    );
    if (sc.authRc !== undefined) writeFileSync(join(stub, "auth.rc"), String(sc.authRc));
    for (const k of ["protection", "env", "policies", "secrets", "checks", "mgEnv", "mgPolicies", "mgVar", "wfPerms", "orgSecrets", "repo"] as const) {
      const a = sc[k];
      if (a === undefined) continue;
      if (typeof a === "object" && a !== null && "err" in a) writeFileSync(join(stub, `${k}.err`), (a as { err: string }).err + "\n");
      else writeFileSync(join(stub, `${k}.out`), typeof a === "string" ? a : JSON.stringify(a, null, sc.pretty ? 2 : 0) + "\n");
    }
    path = stub + delimiter + (process.env[PATH_KEY] ?? "");
  }
  const r = await runBash(script, args, repo, cleanEnv(tmp, path));
  const calls = join(stub, "calls.log");
  return { ...r, repo, calls: existsSync(calls) ? readFileSync(calls, "utf8").split(/\r?\n/).filter(Boolean) : [] };
}

export const ENV_PASS = "  PASS  GitHub Environment production exists";
export const ENV_FAIL = "  FAIL  GitHub Environment production exists";
export const POL_PASS = "  PASS  production deploys only from main (deployment branch policy)";
export const POL_FAIL = "  FAIL  production deploys only from main (deployment branch policy)";
export const SEC_PASS = "  PASS  no repository-level SUPABASE_* secrets";
export const SEC_FAIL = "  FAIL  no repository-level SUPABASE_* secrets";
export const BP_GH_FAIL = "  FAIL  branch protection on main (gh CLI missing or not signed in, so it can't be verified)";
export const S19_GH_FAIL =
  "  FAIL  production environment and repo secrets (gh CLI missing or not signed in, so they can't be verified)";
// Task 4ca (AC18/AC19): the [merge-gate] section.
export const MG_PASS = "  PASS  required check merge-gate comes from a GitHub App";
export const MG_FAIL = "  FAIL  required check merge-gate comes from a GitHub App";
export const MG_SKIP = "  SKIP  required check merge-gate source (can't read branch protection)";
export const MGE_PASS = "  PASS  GitHub Environment merge-gate exists, deploys only from main";
export const MGE_FAIL = "  FAIL  GitHub Environment merge-gate exists, deploys only from main";
export const MG_OFFLINE = ["  SKIP  required check merge-gate source (offline mode)", "  SKIP  GitHub Environment merge-gate (offline mode)"];
export const fixOf = (s: string, line: string) => detailOf(s, line).filter((l) => l.startsWith("fix: "));
export const BOOT_FAIL_RE = /^bootstrap-check: FAIL (\d+) of \d+ checks failed \(\d+ skipped\)\. Phase 0 is not complete: /;
export function expectBootFail(expect: Expect, r: Run, failCount: number) {
  expect(r.code, r.stdout).toBe(1);
  expect(BOOT_FAIL_RE.exec(summary(r.stdout))?.[1], r.stdout).toBe(String(failCount));
}
/** S19 calls are read-only: --method GET, never another method or a request body. */
export function expectReadOnly(expect: Expect, calls: string[]) {
  for (const c of calls.filter((c) => c.startsWith("api ") && !c.includes("branches/main/protection"))) {
    expect(c).toMatch(/^api --method GET /);
  }
  for (const c of calls) expect(c).not.toMatch(/--method (POST|PUT|PATCH|DELETE)|(^| )-X |(^| )-[fF] |--field|--raw-field|--input/);
}

/** AC27 cases a-e (also reused by AC35 with the decision open). */
export const AC27: [string, GhScenario][] = [
  ["(a) deployment_branch_policy null (all branches)", { ...GOOD, env: { ...ENV_CUSTOM, deployment_branch_policy: null } }],
  ["(a) no deployment_branch_policy key", { ...GOOD, env: { id: 1, name: "production" } }],
  ["(b) protected_branches: true", { ...GOOD, env: { ...ENV_CUSTOM, deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } } }],
  ["(c) custom policies main plus another", { ...GOOD, policies: policies({ name: "main", type: "branch" }, { name: "release", type: "branch" }) }],
  ["(d) single pattern *", { ...GOOD, policies: policies({ name: "*", type: "branch" }) }],
  ["(d) single pattern ma*", { ...GOOD, policies: policies({ name: "ma*", type: "branch" }) }],
  ["(e) single policy of type tag named main", { ...GOOD, policies: policies({ name: "main", type: "tag" }) }],
  ["(e) policy without an explicit type", { ...GOOD, policies: policies({ name: "main" }) }],
  ["no policies at all", { ...GOOD, policies: policies() }],
];

// The decision file's text is an inline copy of the pilot's own decision (task 4ia AC-A5: framework tests need no
// pilot file); it carries its backticked mention of the close line, which must not close it. The pilot-only file
// pilot-history-bootstrap.test.ts checks that the pilot's real file gives the same result. Closing files are written
// into the fixture repo's tasks/decisions/.
export const DEC_NAME = "2026-11-25-4d-supabase-secrets-accepted-until-step4.md";
export const DEC_PATH = `tasks/decisions/${DEC_NAME}`;
export const DEC_TEXT = [
  "# Decision: SUPABASE_* secrets stay repository-level until step 4 ends (accepted risk)",
  "",
  "- **Date:** 2026-11-25 (20:50 UTC)",
  "- **Task:** 4d (bootstrap-check S19 finding)",
  "- **Who:** the person, in their own words (project thread, 20:50:41 UTC): \"We can do that after we are done\"",
  "- **Source:** the project thread (the person's message above; the conditions below were relayed by the coordinator)",
  "- **Status:** open until a later decision file contains the line `Closes decision: 2026-11-25-4d-supabase-secrets-accepted-until-step4.md`; at the latest before task 4i (template packaging) starts",
  "",
  "## Decision",
  "",
  "The production secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_ID` stay as",
  "**repository** secrets, and the `production` environment keeps no deployment-branch policy, until step 4 is done.",
  "This is an accepted risk: any workflow on a branch pushed to this repo could read them.",
  "",
  "## Conditions while it is open",
  "",
  "1. No PR may add or change a workflow step that reads any `SUPABASE_*` secret outside `.github/workflows/drift.yml`.",
  "   The security gate checks this on every step-4 PR.",
  "2. `scripts/bootstrap-check.sh` reports the S19 findings as `ACCEPTED RISK` pointing to this file instead of FAIL,",
  "   only while this file exists and no other file in `tasks/decisions/` contains its `Closes decision:` line.",
  "3. Before 4i starts, the orchestrator asks the person to move the secrets into the `production` environment with a",
  "   main-only branch policy and delete the repository secrets (steps in `tasks/4d/lessons.md` L4d.1), then records a",
  "   new decision file with the `Closes decision:` line (this file is never edited after merge); bootstrap-check FAILs",
  "   again if the secrets are still repository-level.",
].join("\n") + "\n";
export const DEC_FILE = { [DEC_PATH]: DEC_TEXT };
export const CLOSE_LINE = `Closes decision: ${DEC_NAME}`;
export const closing = (body: string) => ({ "tasks/decisions/2026-12-01-4i-supabase-secrets-moved.md": body });
export const RISK_SUFFIX = ` (ACCEPTED RISK until step 4 ends, see ${DEC_PATH})`;
export const POL_RISK = `  RISK  production deploys only from main (deployment branch policy)${RISK_SUFFIX}`;
export const SEC_FOUND = "no repository-level SUPABASE_* secrets (found: SUPABASE_ACCESS_TOKEN)";
export const SEC_RISK = `  RISK  ${SEC_FOUND}${RISK_SUFFIX}`;
export const SEC_FOUND_FAIL = `  FAIL  ${SEC_FOUND}`;
export const POL_FIX =
  "fix: Settings > Environments > production > Deployment branches: 'Selected branches and tags' with exactly one branch rule: main (not 'Protected branches only') (README, Phase 0 checklist step 6)";
export const SEC_FIX =
  "fix: move it to the production Environment (Settings > Environments > production > Environment secrets) and delete the repository secret (README, Phase 0 checklist step 6)";
/** AC35's gh answers: production with no branch policy (all branches) and a repository secret SUPABASE_ACCESS_TOKEN. */
export const FINDINGS: GhScenario = {
  ...GOOD,
  env: { ...ENV_CUSTOM, deployment_branch_policy: null },
  secrets: secretsPage("SUPABASE_ACCESS_TOKEN", "OTHER_TOKEN"),
};
export const countOf = (s: string, kind: string) => resultLines(s).filter((l) => l.startsWith(`  ${kind}  `)).length;
export const PHASE0 = "Phase 0 is not complete: only git-release and devops-cicd may work.";
export const riskNote = (n: number) => (n === 0 ? "" : n === 1 ? "1 accepted risk, " : `${n} accepted risks, `);

/** Exit 0 with `PASS <p>/<t> (<risk note><s> skipped)`, where p and t match the printed lines. */
export function expectBootPassWithRisk(expect: Expect, r: Run, risks: number) {
  expect(r.code, r.stdout).toBe(0);
  const p = countOf(r.stdout, "PASS");
  expect(countOf(r.stdout, "RISK")).toBe(risks);
  expect(countOf(r.stdout, "FAIL")).toBe(0);
  expect(summary(r.stdout)).toBe(`bootstrap-check: PASS ${p}/${p + risks} (${riskNote(risks)}${countOf(r.stdout, "SKIP")} skipped)`);
}
/** Exit 1 with `FAIL <f> of <t> checks failed (<risk note><s> skipped). Phase 0 ...`. */
export function expectBootFailWithRisk(expect: Expect, r: Run, fails: number, risks: number) {
  expect(r.code, r.stdout).toBe(1);
  const t = countOf(r.stdout, "PASS") + countOf(r.stdout, "FAIL") + countOf(r.stdout, "RISK");
  expect(countOf(r.stdout, "FAIL")).toBe(fails);
  expect(countOf(r.stdout, "RISK")).toBe(risks);
  expect(summary(r.stdout)).toBe(
    `bootstrap-check: FAIL ${fails} of ${t} checks failed (${riskNote(risks)}${countOf(r.stdout, "SKIP")} skipped). ${PHASE0}`,
  );
}
export const noRiskText = (s: string) => !/RISK|accepted risk/i.test(s);

// Stub answers: GOOD pins merge-gate to App id 123456, GATE_APP_ID is "123456", the environment merge-gate deploys
// only from the branch main. Each case changes one answer.
// Task 4ia (AC-A3): fix lines name "your merge-gate App" and the README's Phase 0 checklist step, no App name or id.
export const P5_FIX_RE = /^fix: Settings > Branches > main > .*source your merge-gate App by name, never 'Any source' \(README, Phase 0 checklist step 7\)/;
export const MGE_FIX = "Settings > Environments > merge-gate > Deployment branches: 'Selected branches and tags', one rule: main (README, Phase 0 checklist step 5)";
export const E403 = err("gh: Resource not accessible by integration (HTTP 403)");
export const E404 = err("gh: Not Found (HTTP 404)");
/** The [merge-gate] section's result lines (PASS/FAIL/SKIP), without fix lines. */
export const mgSection = (r: Run) => section(r.stdout, "merge-gate").filter((l) => RESULT_RE.test(l));
export function expectBootPass(expect: Expect, r: Run) {
  expect(r.code, r.stdout).toBe(0);
  expect(countOf(r.stdout, "FAIL"), r.stdout).toBe(0);
  expect(summary(r.stdout)).toMatch(/^bootstrap-check: PASS (\d+)\/\1 \(\d+ skipped\)$/);
}
/** Every gh call of the merge-gate section is a read-only GET of one of the four documented paths. */
export function expectMgCalls(expect: Expect, calls: string[]) {
  const mg = calls.filter((c) => /required_status_checks|environments\/merge-gate/.test(c));
  for (const c of mg) {
    expect(c).toMatch(
      /^api --method GET repos\/\{owner\}\/\{repo\}\/(branches\/main\/protection\/required_status_checks|environments\/merge-gate|environments\/merge-gate\/deployment-branch-policies\?per_page=100|environments\/merge-gate\/variables\/GATE_APP_ID)$/,
    );
  }
  expectReadOnly(expect, calls);
}
