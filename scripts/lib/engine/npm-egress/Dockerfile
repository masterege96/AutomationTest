# The runner's registry egress proxy (task 6d; threat model specs/6d N4). A second proxy, never merged with the
# engine's (tinyproxy's filter is global): install containers sit on the internal network gate-runner-npm-net, and this
# proxy, on that network and on the default bridge, lets through HTTPS (CONNECT) to registry.npmjs.org only. Engine and
# test containers never join that network. Built and started by `bash scripts/run-task.sh setup`. Pinned base.
FROM alpine:3.22.8@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache tinyproxy
COPY tinyproxy.conf /etc/tinyproxy/tinyproxy.conf
COPY filter /etc/tinyproxy/filter
USER 65534:65534
EXPOSE 8888
ENTRYPOINT ["tinyproxy", "-d", "-c", "/etc/tinyproxy/tinyproxy.conf"]
