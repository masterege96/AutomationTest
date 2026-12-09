#!/bin/sh
# gate-engine: the entrypoint of the runner's engine image (task 6c; threat model specs/6c C2, E1). The Claude token
# is read from the read-only secret file into the engine's own environment, never passed with `docker run -e` (that
# would show in `docker inspect`) or on argv. The prompt comes from /in/prompt.md (read-only), never from argv.
set -eu
[ -r /run/secrets/claude ] || { echo "gate-engine: no token file mounted" >&2; exit 3; }
[ -r /in/prompt.md ] || { echo "gate-engine: no prompt" >&2; exit 3; }
CLAUDE_CODE_OAUTH_TOKEN=$(tr -d '\r\n' < /run/secrets/claude)
export CLAUDE_CODE_OAUTH_TOKEN
exec claude "$@" < /in/prompt.md
