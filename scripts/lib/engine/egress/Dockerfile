# The runner's egress proxy (task 6c; threat model specs/6c I5). Engine containers sit on an internal Docker network
# with no route out; this proxy is on that network and on the default bridge, and lets through HTTPS (CONNECT) to the
# hosts in `filter` only. Built and started by `bash scripts/run-task.sh setup`. Pinned base.
FROM alpine:3.22.8@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
RUN apk add --no-cache tinyproxy
COPY tinyproxy.conf /etc/tinyproxy/tinyproxy.conf
COPY filter /etc/tinyproxy/filter
USER 65534:65534
EXPOSE 8888
ENTRYPOINT ["tinyproxy", "-d", "-c", "/etc/tinyproxy/tinyproxy.conf"]
