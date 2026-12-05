// Task 4ib-3 (task 4i AC-B10, AC-B11, Q4; threat model F6, F17): static checks on .github/workflows/template.yml and
// on the template-only placeholder app and configs under templates/template-repo/. Pilot-only (P in
// scripts/template/manifest.txt): the template has neither template.yml nor templates/template-repo/.
//
// The workflow rules are one function, workflowProblems(), so each rule is proven twice: the real file has no
// problem, and a copy of it with one rule broken has exactly that problem (negative controls). Text-only: nothing is
// run, no network.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commands, jobHead, jobsOf, runBlocks, stepsOf, stripComment } from "./gate-yml";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const WF = read(".github/workflows/template.yml");
const CI = read(".github/workflows/ci.yml");
const MANIFEST = read("scripts/template/manifest.txt");
const RESERVED = ["verify", "db-check", "secrets", "merge-gate", "gate", "gate-run", "gate-open", "gate-report"];

/** Top-level block of a workflow key (`on:`, `permissions:`): its following indented, non-comment lines. */
function topBlock(yml: string, key: string): string[] | null {
  const lines = yml.split("\n");
  const i = lines.findIndex((l) => new RegExp(`^${key}:`).test(l));
  if (i < 0) return null;
  const inline = stripComment(lines[i].slice(key.length + 1)).trim();
  const out = inline ? [inline] : [];
  for (const l of lines.slice(i + 1)) {
    if (/^\S/.test(l)) break;
    if (l.trim() && !/^\s*#/.test(l)) out.push(stripComment(l).trimEnd());
  }
  return out;
}

/** Every problem of a template.yml text under the AC-B10 / contract rules; [] when it complies. */
function workflowProblems(yml: string): string[] {
  const p: string[] = [];
  const code = yml
    .split("\n")
    .map(stripComment)
    .join("\n");
  // Triggers: pull_request only.
  const on = topBlock(yml, "on");
  const triggers = (on ?? []).filter((l) => /^ {2}\S/.test(l) || !/^\s/.test(l)).map((l) => l.trim().replace(/:.*$/, ""));
  if (JSON.stringify(triggers) !== JSON.stringify(["pull_request"])) p.push(`triggers: ${triggers.join(",")}`);
  if (/pull_request_target|workflow_run|workflow_dispatch|repository_dispatch|schedule:|^\s+push:/m.test(code)) p.push("other trigger");
  // Permissions: contents: read at the workflow level, no job-level permissions.
  const perms = topBlock(yml, "permissions");
  if (JSON.stringify(perms) !== JSON.stringify(["  contents: read"])) p.push("workflow permissions");
  const jobs = jobsOf(yml);
  const ids = Object.keys(jobs);
  if (JSON.stringify(ids) !== JSON.stringify(["template-export"])) p.push(`jobs: ${ids.join(",")}`);
  for (const [id, job] of Object.entries(jobs)) {
    const head = jobHead(job);
    const name = head.match(/^ {4}name:\s*(.+)$/m)?.[1].trim() ?? "";
    if (RESERVED.includes(id) || RESERVED.includes(name)) p.push(`reserved job: ${id}/${name}`);
    if (/^ {4}permissions:/m.test(head)) p.push("job permissions");
    if (!/^ {4}timeout-minutes:\s*\d+/m.test(head)) p.push("no timeout");
    if (/^ {4}(if|continue-on-error):/m.test(head)) p.push("job condition");
    const steps = stepsOf(job);
    for (const s of steps) {
      if (/continue-on-error/.test(s.text)) p.push(`continue-on-error: ${s.name}`);
      const cond = s.text.match(/^\s+if:\s*(.+)$/m)?.[1].trim();
      if (cond !== undefined && !(cond === "always()" && /supabase stop/.test(s.text))) p.push(`step condition: ${s.name}`);
    }
    // Actions pinned by full SHA with a version comment, the same SHA as ci.yml for the same action.
    const ciPins = new Map([...CI.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@([0-9a-f]{40})/g)].map((m) => [m[1], m[2]]));
    for (const l of job.filter((x) => /^\s*(- )?uses:/.test(x))) {
      const m = l.match(/uses:\s*([\w.-]+\/[\w.-]+)@([0-9a-f]{40}) # v\d+\.\d+\.\d+\s*$/);
      if (!m) p.push(`unpinned: ${l.trim()}`);
      else if (ciPins.get(m[1]) !== m[2]) p.push(`pin differs from ci.yml: ${m[1]}`);
      if (/upload-artifact|download-artifact|actions\/cache/.test(l)) p.push(`artifact or cache: ${l.trim()}`);
    }
    // Checkout: the PR head sha, credentials not persisted.
    const co = steps.filter((s) => /uses:\s*actions\/checkout@/.test(s.text));
    if (co.length !== 1) p.push("checkout count");
    for (const s of co) {
      if (!/^\s+persist-credentials: false\s*$/m.test(s.text)) p.push("persist-credentials");
      if (!/^\s+ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\s*$/m.test(s.text)) p.push("checkout ref");
    }
    // Runs: no expression in a shell line (injection), no push, no network client, no token.
    const runs = runBlocks(job);
    for (const r of runs) if (/\$\{\{/.test(r)) p.push("expression in run:");
    const cmds = runs.flatMap((r) => commands(r));
    for (const c of cmds) {
      if (/\bgit\b.*\bpush\b|\bgh\b|\bcurl\b|\bwget\b/.test(c)) p.push(`push or network: ${c.trim()}`);
      if (/\brm\s+-[a-z]*r/.test(c) && !/rm -rf "\$RUNNER_TEMP\/[\w-]+"/.test(c)) p.push(`rm outside RUNNER_TEMP: ${c.trim()}`);
      if (/export-template\.mjs/.test(c) && !/export-template\.mjs HEAD "\$RUNNER_TEMP\/[\w-]+"/.test(c)) p.push(`export target: ${c.trim()}`);
    }
    const exports = cmds.filter((c) => /export-template\.mjs/.test(c));
    const targets = exports.map((c) => c.match(/"\$RUNNER_TEMP\/([\w-]+)"/)?.[1]);
    if (exports.length !== 2 || new Set(targets).size !== 2) p.push("export not run twice into two dirs");
    else if (!cmds.some((c) => c.trim() === `diff -r "$RUNNER_TEMP/${targets[0]}" "$RUNNER_TEMP/${targets[1]}"`)) p.push("no diff -r of the two exports");
    // Every step after the export works in the exported tree.
    const after = steps.slice(steps.findIndex((s) => /export-template\.mjs/.test(s.text)) + 1);
    for (const s of after)
      if (!/^\s+working-directory: \$\{\{ runner\.temp \}\}\/template\s*$/m.test(s.text)) p.push(`working-directory: ${s.name}`);
    // Order: export, bootstrap, verify.sh (with CI=true, a brief, on the task branch).
    const at = (re: RegExp) => steps.findIndex((s) => re.test(s.text));
    const [ex, bs, vf] = [at(/export-template\.mjs/), at(/bootstrap-new-project\.sh --non-interactive/), at(/scripts\/verify\.sh --brief/)];
    if (!(ex >= 0 && ex < bs && bs < vf)) p.push("step order");
    if (vf >= 0 && !/CI: "true"/.test(steps[vf].text)) p.push("verify.sh without CI=true");
    if (bs >= 0 && !/<\/dev\/null/.test(steps[bs].text)) p.push("bootstrap stdin");
  }
  if (/^\s+environment:/m.test(code)) p.push("environment");
  if (/secrets\.|GITHUB_TOKEN|github\.token/.test(code)) p.push("secret or token");
  return p;
}

describe("template.yml (AC-B10, F6)", () => {
  it("the real file complies with every rule", () => {
    expect(workflowProblems(WF)).toEqual([]);
  });

  const sub = (from: string | RegExp, to: string) => {
    const out = WF.replace(from, to);
    if (out === WF) throw new Error(`mutation did not apply: ${from}`);
    return out;
  };
  it.each([
    ["a push trigger", () => sub("on:\n  pull_request:", "on:\n  push:\n  pull_request:"), "triggers: push,pull_request"],
    ["pull_request_target", () => sub("on:\n  pull_request:", "on:\n  pull_request_target:"), "triggers: pull_request_target"],
    ["write permission", () => sub("  contents: read", "  contents: write"), "workflow permissions"],
    ["an extra permission", () => sub("  contents: read", "  contents: read\n  pull-requests: write"), "workflow permissions"],
    ["a job-level permissions block", () => sub("    timeout-minutes: 45", "    timeout-minutes: 45\n    permissions: write-all"), "job permissions"],
    ["a reserved job name", () => sub("    name: template-export", "    name: verify"), "reserved job: template-export/verify"],
    ["no timeout", () => sub("    timeout-minutes: 45\n", ""), "no timeout"],
    ["an environment", () => sub("    timeout-minutes: 45", "    timeout-minutes: 45\n    environment: production"), "environment"],
    ["a secret", () => sub('          CI: "true"', '          CI: "true"\n          KEY: ${{ secrets.KEY }}'), "secret or token"],
    ["the token", () => sub('          CI: "true"', '          CI: "true"\n          GH: ${{ github.token }}'), "secret or token"],
    ["an artifact upload", () => sub("      - name: supabase stop", "      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2\n      - name: supabase stop"), "artifact or cache: - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4.6.2"],
    ["an unpinned action", () => sub(/actions\/setup-node@[0-9a-f]{40} # v7\.1\.0/, "actions/setup-node@v7"), "unpinned: - uses: actions/setup-node@v7"],
    ["credentials persisted", () => sub("persist-credentials: false", "persist-credentials: true"), "persist-credentials"],
    ["the merge ref checked out", () => sub("ref: ${{ github.event.pull_request.head.sha }}", "ref: refs/pull/1/merge"), "checkout ref"],
    ["a git push", () => sub("git commit -qm \"template export\"", "git commit -qm \"template export\" && git push origin main"), "push or network: git init -q -b main && git add -A && git commit -qm \"template export\" && git push origin main"],
    ["an expression in run:", () => sub("bash scripts/board.sh", "echo ${{ github.event.pull_request.title }}; bash scripts/board.sh"), "expression in run:"],
    ["an export outside RUNNER_TEMP", () => sub('node scripts/export-template.mjs HEAD "$RUNNER_TEMP/template"\n', 'node scripts/export-template.mjs HEAD "$HOME/template"\n'), 'export target: node scripts/export-template.mjs HEAD "$HOME/template"'],
    ["one export only", () => sub(/ {10}node scripts\/export-template\.mjs HEAD "\$RUNNER_TEMP\/template-again".*\n/, ""), "export not run twice into two dirs"],
    ["no diff of the two exports", () => sub(/ {10}diff -r .*\n/, ""), "no diff -r of the two exports"],
    ["a step continuing on error", () => sub("      - name: Bootstrap dry run", "      - continue-on-error: true\n        name: Bootstrap dry run"), "continue-on-error: Bootstrap dry run (non-interactive, section C)"],
    ["verify.sh without CI=true", () => sub('          CI: "true"\n', ""), "verify.sh without CI=true"],
  ])("negative control: %s is a problem", (_n, mutate, problem) => {
    expect(workflowProblems(mutate())).toContain(problem);
  });

  it("the tasks skeleton the job expects is exactly the manifest's T outputs under tasks/", () => {
    const want = [...MANIFEST.matchAll(/^T \S+ (tasks\/\S+)$/gm)].map((m) => m[1]).sort();
    const line = WF.match(/= "(tasks\/[^"]*)"/)?.[1].trim().split(" ");
    expect(line).toEqual(want);
  });

  it("template.yml is never exported (P in the manifest)", () => {
    expect(MANIFEST).toMatch(/^P \.github\/workflows\/template\.yml$/m);
  });
});

// =====================================================================================================
const TPL = "templates/template-repo";

/** [key, value] of every `{ key: "...", value: "..." }` header object in a next.config.ts (single or multi-line). */
function headersOf(text: string): [string, string][] {
  return [...text.matchAll(/\{\s*key:\s*"([^"]+)",\s*value:\s*"([^"]*)",?\s*\}/g)].map((m) => [m[1], m[2]]);
}

describe("template next.config.ts (Q4, row 3 / baseline headers)", () => {
  const pilot = headersOf(read("next.config.ts"));
  const tpl = headersOf(read(`${TPL}/next.config.ts`));

  it("parses the pilot's five baseline headers (control for the parser)", () => {
    expect(pilot.map(([k]) => k)).toEqual([
      "X-Frame-Options",
      "Referrer-Policy",
      "X-Content-Type-Options",
      "Permissions-Policy",
      "Strict-Transport-Security",
    ]);
  });

  it("keeps every security header of the pilot's next.config.ts with the same value, on every path", () => {
    for (const h of pilot) expect(tpl, h[0]).toContainEqual(h);
    expect([...read(`${TPL}/next.config.ts`).matchAll(/source:\s*"([^"]+)"/g)].map((m) => m[1])).toEqual(["/(.*)"]);
  });

  it("adds no header that weakens them and no pilot-only setting", () => {
    const text = read(`${TPL}/next.config.ts`);
    expect(tpl.length).toBe(pilot.length);
    expect(text).not.toMatch(/Access-Control-Allow|unsafe-|poweredByHeader:\s*true|cacheComponents|specs\/|AutomationTest/i);
  });
});

describe("template placeholder app (Q4: no auth, no database, no external fetch)", () => {
  const files = ["app/layout.tsx", "app/page.tsx"];

  it("the manifest exports exactly these app files, from templates/template-repo/", () => {
    const outs = [...MANIFEST.matchAll(/^T (\S+) (app\/\S+)$/gm)].map((m) => [m[1], m[2]]);
    expect(outs).toEqual(files.map((f) => [`${TPL}/${f}`, f]));
    expect(MANIFEST).toMatch(/^P app\/\*\*$/m);
  });

  it.each(files)("%s imports only next/react types and holds no auth, DB, fetch, env, script or font", (f) => {
    const text = read(`${TPL}/${f}`);
    const imports = [...text.matchAll(/^import\s+(?:type\s+)?.*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
    for (const i of imports) expect(["next", "react"], `${f} imports ${i}`).toContain(i);
    expect(text).not.toMatch(
      /@supabase|supabase|fetch\(|cookies\(|headers\(|process\.env|"use server"|"use client"|next\/font|next\/script|<script|dangerouslySetInnerHTML|https?:\/\/|<form|action=/i,
    );
  });

  it("the page has the h1 the e2e smoke test looks for", () => {
    expect(read(`${TPL}/app/page.tsx`)).toMatch(/<h1>New project<\/h1>/);
  });
});

describe("template e2e smoke test and playwright.config.ts", () => {
  it("home-spec.ts is exported as tests/e2e/home.spec.ts and checks status, h1 and the four headers", () => {
    expect(MANIFEST).toMatch(/^T templates\/template-repo\/tests\/e2e\/home-spec\.ts tests\/e2e\/home\.spec\.ts$/m);
    const t = read(`${TPL}/tests/e2e/home-spec.ts`);
    for (const re of [
      /status\(\)\)\.toBe\(200\)/,
      /getByRole\("heading", \{ level: 1 \}\)/,
      /\["x-frame-options"\]\)\.toBe\("DENY"\)/,
      /\["x-content-type-options"\]\)\.toBe\("nosniff"\)/,
      /\["referrer-policy"\]\)\.toBe\("strict-origin-when-cross-origin"\)/,
      /\["strict-transport-security"\]\)\.toContain\("max-age="\)/,
    ])
      expect(t).toMatch(re);
  });

  it("the template's playwright.config.ts keeps the pilot's lock guard byte for byte, and requires no env var", () => {
    const pilot = read("playwright.config.ts");
    const tpl = read(`${TPL}/playwright.config.ts`);
    let n = 0;
    while (n < pilot.length && pilot[n] === tpl[n]) n++;
    n = pilot.lastIndexOf("\n", n - 1) + 1; // back to the start of the first differing line
    const shared = pilot.slice(0, n);
    expect(shared).toMatch(/if \(!localTestLockHeld\(\)\) throw new Error\(/);
    expect(shared).toMatch(/createHash\("sha256"\)\.update\(token\)/);
    expect(tpl).not.toMatch(/const REQUIRED|MAILPIT_URL|not set\. Start the local stack/);
    // the rest of the config (web server, workers, reporters) is the same once comments are dropped
    const code = (s: string) =>
      s
        .slice(n)
        .split("\n")
        .filter((l) => !/^\s*\/\//.test(l))
        .join("\n");
    const pilotRest = code(pilot).replace(/const REQUIRED[\s\S]*?\n\}\n/, "");
    expect(code(tpl).replace(/\s+/g, " ")).toBe(pilotRest.replace(/\s+/g, " "));
  });
});
