# The runner's engine image (task 6c; threat model specs/6c I2, E1, E2). Built by `bash scripts/run-task.sh setup`
# and used by its image id (sha256:...) only, never by a tag. Nothing secret is baked in: no token, no SSH key, no git
# credentials. The base is pinned by digest; the Claude Code CLI by version. Change either only in a reviewed PR.
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

ARG CLAUDE_CODE_VERSION=2.1.337
RUN npm install -g --no-fund --no-audit "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force \
 && groupadd -g 10001 agent && useradd -u 10001 -g agent -d /home/agent -s /usr/sbin/nologin agent \
 && mkdir -p /home/agent /work /in /etc/claude-code && chown agent:agent /home/agent

# Managed settings apply whatever the app repo holds: no hooks, no project MCP servers, the secret file not readable
# by Claude's own tools (a second layer only: the container is the boundary).
COPY managed-settings.json /etc/claude-code/managed-settings.json
COPY entrypoint.sh /usr/local/bin/gate-engine
RUN chmod 0444 /etc/claude-code/managed-settings.json && chmod 0555 /usr/local/bin/gate-engine

ENV DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
USER 10001:10001
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/gate-engine"]
