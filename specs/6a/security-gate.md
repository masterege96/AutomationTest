Result: PASS

# Security gate, task 6a slice 6a-1 (PR 51), round 3

## Round 3a: head `39c80cd`

The current head is `39c80cd`. Round 3 below gated `4e6a63a`. Between them:

- `3e52db2` and `6e98025` add only the gate files, the threat model edit and brief text. `scripts/` and
  `templates/` are unchanged from `4e6a63a` to `39c80cd`.
- `6e98025..39c80cd` changes only `tests/integration/leak-check.test.ts`. It appends the comment
  `// a frozen archive name, as a leak case` to three lines (902, 934, 940), so that task-scripts' AC13 static grep
  stops flagging them. No fixture value, expected string or assertion changes.

There is no behaviour, control or threat-model change. `leak-check.test.ts` at `39c80cd`, run through
`db-lock.sh`: 35/35 pass. The round 3 result stands for `39c80cd`.

Head gated: `4e6a63a` (branch `feat/6a-workspace`). Round 1 (`3249500`) FAILed on finding 1 (High). Round 2
(`9d86273`) FAILed on findings A and B (Medium), which came from the switch to content-based names. This round
reviews `9d86273..4e6a63a` and the code it touches. Everything earlier rounds checked is unchanged unless listed
below. Reviewer: security, 2026-12-07. Rows: `specs/6a/threat-model.md` W1 (leak-check and new-workspace parts),
W3.*, W5 for leak-check. Nothing committed, pushed or commented.

In this round security also edited threat model rows W3.3 and W3.13 to the content-based name rule (orchestrator
decision 2026-12-07, signed off here), and aligned the leak-check part of W4.4 with them. W4.4's scope-check part is
unchanged and is for 6a-2.

## Evidence run

- `bash scripts/db-lock.sh run -- npx vitest run <file>`, one file at a time:
  - `tests/integration/leak-check.test.ts`: 35/35 pass;
  - `tests/integration/new-workspace.test.ts`: 30/30 pass;
  - `tests/integration/export-template.test.ts`: 253/253 pass.
- `node scripts/export-template.mjs 4e6a63a <tmp>`: PASS, tree `c9b135bd6ebbf7ceaabd1c11fcf986409163ebf1`. It is
  byte-identical to an export of `origin/main` (`607ef24`), except the `source-commit` line.
- `gitleaks git --log-opts=origin/main..HEAD` (8.30.1): 14 commits, no leaks.
- `npm audit`, Supabase advisors and RLS: N/A (no dependency, DB, route or env change). `shellcheck` is not installed
  here, so CI must run it.

## Round 2 findings, re-checked (reproduced by hand on 4e6a63a)

| # | Round 2 | Fix at 4e6a63a | Verdict |
|---|---------|----------------|---------|
| A | Medium: `schema.md`, `test-plan.md`, `live-checks.md` and `tasks/6a/notes.md` PASSed | `WS_NAMES` adds the three names and `decisions.md`. `WS_NOTE_DIRS` covers `decisions/*.md` and `incidents/*.md`. Anything in `tasks/<id>/` or `specs/<id>/` FAILs when `<id>` (folded) matches `TASK_ID` (leak-check.mjs `isWsPath`). My PoC FAILs on all four paths, and on `specs/6A/x.txt`, `tasks/decisions.md` and `tasks/incidents/x.md`. `tasks/queue.py` and `specs/api.yaml` PASS. Test: "workspace notes: specs/6a/schema.md, test-plan.md, live-checks.md and tasks/6a/notes.md FAIL; task folders FAIL; an app's own tasks/ and specs/ files PASS". | Fixed |
| B | Medium: an edited copy of our script at its own path PASSed | `fwLines` holds our file's lines, keyed by folded path, for each `SAME_PATH` file. A file at that path FAILs when it holds at least 50%, and at least 3, of our non-trivial lines (trimmed, 8+ characters, not only brackets), compared as a set. Reproduced: `scripts/verify.sh` with a line changed FAILs, and so does `Scripts/Verify.sh` with CRLF and a line changed. A customer's own 5-line `scripts/verify.sh` PASSes. Test: the "edited copy of the framework file at this path" cases (leak-check.test.ts around line 963). | Fixed |

Other changes in this round:
- **Role phrase:** now only our roles' `# Role: <name>` line; front matter alone no longer matches. Our role text in
  a customer's `.claude/agents/` file with the `# Role:` line removed still FAILs in my test, because the role body
  holds other framework phrases. Test: "W3.13: '# Role: web server' ... and a customer's own .claude/agents file
  PASS; our role header FAILs". OK.
- **new-workspace:** symlinks are now checked from the current folder to the target. Each component is tested as
  given, `..` included. I checked these:

  | Target | Result |
  |--------|--------|
  | `link/sub/ws` | refused |
  | `./link/sub/ws` | refused |
  | `real/../link/sub/ws` | refused |
  | `../nwlink/real/sub/ws2` | refused |
  | an absolute target through a symlinked folder | refused |
  | `real/sub/ws3`, run from a symlinked current folder | made (as intended) |

  On macOS an absolute target under `/tmp` is refused, which fails closed. OK.

## Rows

All rows' controls and named tests are present and pass. Summary of the rows that changed over the three rounds:

| Row | Control | Abuse test | Result |
|-----|---------|------------|--------|
| W1.5 | raw commit object, encoding allow-list | "W1.5: ... a commit whose encoding isn't ASCII-compatible ..." | pass |
| W1.8 | GitHub name rules; no symlink from here to the target; `GIT_*` cleared; toplevel check | new-workspace.test.ts (30) | pass |
| W3.2, W3.4, W3.7 | content checks on every blob, whatever its mode; `LFS_PREFIXES` | "W3.2/W3.4/W3.7: the same framework blob as symlink `a` ..." | pass |
| W3.3 (as edited) | by name: `roles/`, `rules/`, `.claude-plugin/`, `ORCHESTRATOR.md`, our note names, task folders. By content: hash, phrase, edited copy at our path | "W3.3: Roles/, Rules /, Specs/../Review.md, ...", "workspace notes: ...", "content-based names: ... FAIL", edited-copy cases | pass |
| W3.9, W3.10 | a non-UTF-8 path FAILs, unprinted | "W3.9/W3.10: a path that isn't valid UTF-8 ..." | pass |
| W3.13 (as edited) | generic names by content only; `GENERIC` and the `next dev` block left out; narrowed role phrase | "W3.13: a clean app ...", "W3.13: '# Role: web server' ...", "content-based names: ... PASS" | pass |
| W1.1-W1.4, W1.6, W1.7, W1.9, W1.10, W3.1, W3.5, W3.6, W3.8, W3.11, W3.12, W3.14, W5 | unchanged since round 1 | as in round 1 | pass |

## Findings

None blocking.

### Low (known limit, accepted in W3.13): partial copies below the line share, and edited copies at another path

- The first 40% of our `scripts/verify.sh`, committed at `scripts/verify.sh`, PASSes: the share is below 50%.
- Our `scripts/verify.sh` with one line changed, committed at `scripts/ci/verify.sh`, PASSes: the line check runs
  only at our exact path, and the hash misses an edited file.

Both are the "edited copy" limit of W3.4, which the edited W3.3/W3.13 now states. A cheap tightening for a later
task: also FAIL any file under `scripts/`, `templates/` or `.claude/` that shares at least 20 of our non-trivial
lines with any one of our files, whatever its path.

## Notes (no change required in 6a-1)

1. **6a-2 must:**
   - always pass `--workspace-deny <workspace>/deny.txt` (W3.12);
   - run leak-check with a timeout and treat a timeout as a FAIL (round 1, finding 5).
2. False FAILs that fail closed and are accepted:
   - a customer's own `specs/2024/...` or `tasks/12/...` is treated as a task folder;
   - an absolute new-workspace target under a symlinked `/tmp` is refused.
3. Earlier notes stand:
   - a malformed `checks.txt` line prints its first word;
   - an empty range PASSes with "0 commits";
   - paraphrase, base64, archives and UTF-16 re-encoded copies without a phrase are not caught.
4. The threat model's header still names `scripts/leak-check.sh`, but the code is `scripts/leak-check.mjs`. It is
   the same control.
