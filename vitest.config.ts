import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

// ---------- local test lock guard (task 4g, AC23) ----------
// Vitest runs only inside a job that holds the repository's local test lock (scripts/db-lock.sh): DB_LOCK_TOKEN's
// SHA-256 must equal token_sha256 in <git common dir>/local-test-lock/holder. The record is read as text, never run.
// The git common dir is found from the working directory by reading .git (and a worktree's commondir file), the way
// git does without GIT_DIR / GIT_COMMON_DIR, so no git variable can move the lock (AC31). No env var except
// DB_LOCK_TOKEN is read, and nothing switches the guard off (CI holds the lock through verify.sh).
const LOCK_NOT_HELD =
  "local test lock not held: run it as  bash scripts/db-lock.sh run -- npx vitest run <files>";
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

// `npm test` (Vitest) runs tests/integration/** and tests/abuse/**. Playwright owns tests/e2e/**
// (`npm run test:e2e`), so Vitest must not load those files.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "tests/e2e/**", ".next/**", "playwright-report/**", "test-results/**"],
  },
});
