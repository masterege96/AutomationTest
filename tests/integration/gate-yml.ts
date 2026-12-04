// Task 4ca: shared reader for the static checks on .github/workflows/gate.yml (gate-check.test.ts, gate-spoof.test.ts,
// gate-app.test.ts). Not a test file. gate.yml has three jobs since task 4ca: gate-run (the judge: the 4b/4c steps,
// unchanged; job id merge-gate until task 4cb renamed it), gate-open and gate-report (the GitHub App jobs). The 4b/4c step checks read the judge job only; the
// rules they applied to the whole file are kept for the whole file, with only the App jobs' token-step inputs allowed.

export interface Step {
  name: string;
  text: string;
}

export const JUDGE_JOB = "gate-run";
export const APP_JOBS = ["gate-open", "gate-report"] as const;
export const TOKEN_ACTION = "actions/create-github-app-token";
/** v3.4.0, provenance recorded in tasks/4ca/TASK_BRIEF.md (devops-cicd Handoff, AC4 (a)). */
export const PINNED_ACTION_COMMIT = "f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc";

export const stripComment = (l: string) => l.replace(/(^|\s)#.*$/, "");

/** Jobs of the workflow: every "  <id>:" line under "jobs:" up to the next one. Comment-only lines are dropped. */
export function jobsOf(yml: string): Record<string, string[]> {
  const lines = yml.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (start < 0) throw new Error("gate.yml: no jobs: block");
  const out: Record<string, string[]> = {};
  let cur: string | null = null;
  for (const l of lines.slice(start + 1)) {
    if (/^\S/.test(l)) {
      cur = null;
      continue;
    }
    const m = l.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (m) {
      if (m[1] in out) throw new Error(`gate.yml: duplicate job ${m[1]}`);
      cur = m[1];
      out[cur] = [];
    } else if (cur && !/^\s*#/.test(l)) out[cur].push(l);
  }
  return out;
}

function toStep(lines: string[]): Step {
  const text = lines.join("\n");
  const m = text.match(/name:\s*(.+)/);
  return { name: m ? m[1].trim() : "", text };
}

/** Steps of one job: each starts with "      - " under its "    steps:". */
export function stepsOf(job: string[]): Step[] {
  const start = job.findIndex((l) => /^ {4}steps:\s*$/.test(l));
  const out: Step[] = [];
  if (start < 0) return out;
  let cur: string[] | null = null;
  for (const l of job.slice(start + 1)) {
    if (/^ {4}\S/.test(l)) break;
    if (/^ {6}- /.test(l)) {
      if (cur) out.push(toStep(cur));
      cur = [l];
    } else if (cur) cur.push(l);
  }
  if (cur) out.push(toStep(cur));
  return out;
}

/** Shell commands of a text with backslash continuations joined, comments dropped. */
export function commands(text: string): string[] {
  return text
    .split("\n")
    .map(stripComment)
    .join("\n")
    .replace(/\\\n\s*/g, " ")
    .split("\n");
}

/** The job's own lines up to "    steps:" (job-level keys: needs, if, environment, permissions, outputs, ...). */
export function jobHead(job: string[]): string {
  const i = job.findIndex((l) => /^ {4}steps:\s*$/.test(l));
  return (i < 0 ? job : job.slice(0, i)).join("\n");
}

/** The lines of every `run:` block of a job (the `run:` line itself and its block scalar). */
export function runBlocks(job: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < job.length; i++) {
    const m = job[i].match(/^(\s*)(?:- )?run:(.*)$/);
    if (!m) continue;
    const ind = m[1].length;
    const block = [job[i]];
    if (/^\s*[|>]/.test(m[2])) {
      for (let k = i + 1; k < job.length; k++) {
        const l = job[k];
        if (l.trim() !== "" && l.length - l.trimStart().length <= ind) break;
        block.push(l);
      }
    }
    out.push(block.join("\n"));
  }
  return out;
}

/** True when the step uses the token action. */
export const isTokenStep = (s: Step) => new RegExp(`uses:\\s*${TOKEN_ACTION.replace("/", "\\/")}@`).test(s.text);
