import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// ---------- local test lock guard (task 4g, AC22) ----------
// Playwright runs only inside a job that holds the repository's local test lock (scripts/db-lock.sh): DB_LOCK_TOKEN's
// SHA-256 must equal token_sha256 in <git common dir>/local-test-lock/holder. The record is read as text, never run.
// The git common dir is found from the working directory by reading .git (and a worktree's commondir file), the way
// git does without GIT_DIR / GIT_COMMON_DIR, so no git variable can move the lock (AC31). No env var except
// DB_LOCK_TOKEN is read, and nothing switches the guard off (CI holds the lock through verify.sh). It runs before
// the env-var check below, so a run without the lock fails before building or starting the web server.
const LOCK_NOT_HELD =
  "local test lock not held: run it as  bash scripts/db-lock.sh run -- npx playwright test <files>";
const RECORD_KEYS = ["token_sha256", "pid", "host", "os", "kernel", "worktree", "started", "command", "log_dir"];

function gitCommonDir(start: string): string | null {
  let dir = realpathSync(start);
  for (;;) {
    const dotGit = join(dir, ".git");
    let st;
    try {
      st = statSync(dotGit);
    } catch {
      st = undefined;
    }
    if (st?.isDirectory()) return realpathSync(dotGit);
    if (st?.isFile()) {
      const m = /^gitdir:[ \t]*(.+?)[ \t\r]*$/m.exec(readFileSync(dotGit, "utf8"));
      if (!m) return null;
      const gitDir = resolve(dir, m[1]);
      try {
        return realpathSync(resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim()));
      } catch {
        return realpathSync(gitDir);
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** token_sha256 of a well-formed holder record (one line per known key, each once), else null. */
function recordHash(lockDir: string): string | null {
  const holder = join(lockDir, "holder");
  if (!lstatSync(lockDir).isDirectory() || !lstatSync(holder).isFile()) return null; // symlinks are not followed
  const fields = new Map<string, string>();
  for (const line of readFileSync(holder, "utf8").replace(/\n+$/, "").split("\n")) {
    const eq = line.indexOf("=");
    if (eq < 0) return null;
    const key = line.slice(0, eq);
    if (!RECORD_KEYS.includes(key) || fields.has(key)) return null;
    fields.set(key, line.slice(eq + 1));
  }
  if (RECORD_KEYS.some((k) => !fields.has(k))) return null;
  if (!/^[1-9][0-9]{0,9}$/.test(fields.get("pid") ?? "")) return null;
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/.test(fields.get("started") ?? "")) return null;
  const hash = fields.get("token_sha256") ?? "";
  return /^[0-9a-f]{64}$/.test(hash) ? hash : null;
}

function localTestLockHeld(): boolean {
  const token = process.env.DB_LOCK_TOKEN ?? "";
  if (!/^[0-9a-f]{32,128}$/.test(token)) return false;
  try {
    const common = gitCommonDir(process.cwd());
    if (!common) return false;
    const hash = recordHash(join(common, "local-test-lock"));
    return hash !== null && createHash("sha256").update(token).digest("hex") === hash;
  } catch {
    return false;
  }
}

if (!localTestLockHeld()) throw new Error(LOCK_NOT_HELD);

// End-to-end tests live in tests/e2e/** (Vitest excludes them). verify.sh runs `npm run test:e2e` before
// `npm run build`, so the web server below builds and starts the app itself.
//
// If your e2e tests need the local Supabase stack, list the variable names they read here and check them before
// the run, e.g. NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (values come from
// `npx supabase status -o env` at run time, never from a file).

// Fixed port: supabase/config.toml site_url is http://127.0.0.1:3000.
const PORT = 3000;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  // One worker, no parallel files: every test shares the local Supabase stack.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // No HTML report, traces or videos: they would record cookies and request headers (baseline row 13).
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "off",
    video: "off",
    screenshot: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm start -- --hostname 127.0.0.1 --port ${PORT}`,
    url: BASE_URL,
    // Always a fresh production build: a running `next dev` must never be tested by mistake.
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
