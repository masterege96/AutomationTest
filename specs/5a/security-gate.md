Result: PASS

# Security gate, task 5a (PR 49), round 2

Head gated: `eda48f9ee77fec8b0bb9b07c30c517673c373fca` (branch `feat/5a-setup-repo`). Round 1 gated `a0aefe1`, and
the result was FAIL on findings 1 and 2, with Low findings 3-5. This round reviews the diff `a0aefe1..eda48f9` and
the code it touches. Everything round 1 checked in the full diff `origin/main...a0aefe1` is unchanged unless listed
below. Reviewer: security, 2026-12-07. Threat-model rows: A5, A6, A8, T10-T14, T20 (`specs/4i/threat-model.md`).
Nothing committed, pushed, labelled or merged.

## Evidence run

- `tests/integration/setup-repo.test.ts` through `scripts/db-lock.sh`: 19/19 pass (3 new).
- `node scripts/export-template.mjs eda48f9 /tmp/claude-0/exp5a-sec`: PASS, 91 files, tree
  `0cd292f28db2ac24de4c3b59eccfe3b964cac7c4`, no `halit`.
- `gitleaks git --log-opts=origin/main..eda48f9` (8.30.1): no leaks.
- `grep '<<<' scripts/setup-repo.sh`: the remaining here-strings carry only `REPO_JSON`, `pols`, `WF`, `POLS`/`CUR`,
  `body`, `POLICY` and `PROT`. None of these holds a secret. `CONV` and `APP_PEM` are piped every time.

## Round 1 findings, re-checked

| # | Round 1 | Fix at eda48f9 | Verdict |
|---|---|---|---|
| 1 | Medium: the App key went through here-strings, which bash can write to a temp file (A5) | `printf '%s' "$CONV" \| json ...` for id, slug, owner and pem (lines 283-290), and `APP_PEM` piped to the JWT signer. `api` now streams gh's stdout straight into the caller's `$(...)` pipe, with no local copy. A new static test fails on any `<<<` of `CONV`/`APP_PEM`. | Fixed |
| 2 | Medium: the new App's owner was not checked (T13) | `APP_OWNER` (`j.owner.login`) must equal `$ME` before `gh secret set`. Both values come from GitHub, so the comparison is exact. On a mismatch, `CONV` is cleared and the run stops, naming the App to delete. Tested: no SECRET call, no protection. | Fixed |
| 3 | Low: `cmd.exe` split the URL at `&` | `rundll32 url.dll,FileProtocolHandler "$1"`. The only inputs are URLs the script builds (`http://127.0.0.1:<port>/`, `https://github.com/apps/<slug>/...`), never a file path. | Fixed (not run on Windows here) |
| 4 | Low: no Host check (DNS rebinding) | The server answers 400 unless `Host` is exactly `127.0.0.1:$SETUP_PORT`. That matches the URL the script opens and the `redirect_url`/`setup_url` GitHub redirects to. | Fixed |
| 5 | Low: the remote URL was printed with its credential (T10) | The script prints `${REMOTE#*@}`. | Fixed (see note 1) |

## New code in this round

- **`API_ERR_FILE` + `trap ... EXIT`**: one `mktemp` file (0600) holds gh's stderr from the last call, and the EXIT
  trap deletes it. Bash also runs the trap when the script is killed by SIGINT or SIGTERM. Only error text goes
  there. A failed conversion call carries no key, and on success stderr is empty. No other process writes the file
  at the same time: the background server doesn't call `api`. `api` returns gh's exit code, because the gh call is
  its last command. OK.
- **`REPO` from `full_name`**: GitHub's spelling, taken before the org, owner and admin checks and used in API paths
  and the install-scope comparison. The value comes from GitHub, and its characters are limited to GitHub repo-name
  characters. That removes round 1's case-mismatch fail-closed note and follows renamed repos. OK.
- **Tests**: an App under another account stops before the key is stored. gh's message survives `$(...)`. There is
  a static check against here-strings. The stub returns `owner.login`.

## Findings

None.

## Notes (no change required)

1. `${REMOTE#*@}` cuts at the first `@`. A password with a raw (not `%40`-encoded) `@` in it would leave its tail
   printed. Git itself rejects most such URLs, and this path only runs for non-github.com remotes.
2. These round 1 notes still stand; the brief puts them in a follow-up:
   - `SETUP_ANSWER` and `SETUP_GITHUB_API` are test hooks left in the shipped script. Only the owner's own session
     can set them (T20).
   - `bash -x` would trace the key.
   - The manifest code and the state appear on argv for a moment, and the port is picked and then bound again
     later. Both are local only (A8).
   - The plan check lets the run continue when GitHub returns no plan.
   - Repo-level `GATE_APP_*` secrets and other Actions policies are left to bootstrap-check (T12b).
