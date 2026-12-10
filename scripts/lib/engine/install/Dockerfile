# The runner's install and test image (task 6d; threat model specs/6d N1, N8, Q1, X2). Built by
# `bash scripts/run-task.sh setup` and used by its image id only. It holds node and npm from the pinned base and
# nothing else: no Claude CLI, no token logic, no git, no compiler, no Python (lifecycle scripts are off anyway, N1).
# The base is the engine image's, pinned by digest, so npm's version is pinned with it. Change it only in a reviewed PR.
# /install/node_modules is empty and mode 0777 so that Docker copies that mode into each run's new node_modules volume
# (its first mount, in the install container), whatever user the container runs as (6d Q6).
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

RUN groupadd -g 10001 agent && useradd -u 10001 -g agent -d /home/agent -s /usr/sbin/nologin agent \
 && mkdir -p /home/agent /install/node_modules /work/node_modules && chown agent:agent /home/agent \
 && chmod 0777 /install/node_modules \
 && rm -f /usr/local/bin/yarn /usr/local/bin/yarnpkg && rm -rf /opt/yarn-*

ENV NPM_CONFIG_IGNORE_SCRIPTS=true NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
USER 10001:10001
WORKDIR /install
ENTRYPOINT []
