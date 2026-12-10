// Task 6b, changed by task 6fix (tasks/decisions/2026-12-10-6fix-customer-in-charge.md): the shared reader of the
// CUSTOMER's approval labels, scripts/lib/approval.mjs (threat model specs/6b L1, L2). A label counts only from a
// person's own `labeled` event (a User, not a Bot) after the last push, with the label still on the PR, and never from
// the operator (the App's owner), unless the operator owns the app repo (their own test repo). Each `it` starts with
// its row. Pure function calls plus runs of the CLI; no network.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { approval, lastPush } from "../../scripts/lib/approval.mjs";

const PUSH = "2026-12-07T10:00:00Z";
const OP = "operator"; // the App's owner, who runs the service
const CUST = "acme-co"; // the customer's organization, owner of the app repo
const ev = (event: string, login: string, type: string, at: string, label = "risky-approved") => ({ event, actor: { login, type }, created_at: at, label: { name: label } });
const check = (events: unknown[], labels: unknown[] = [{ name: "risky-approved" }], lastPush = PUSH, owner = CUST) =>
  approval({ events, labels, label: "risky-approved", operator: OP, owner, lastPush }) as { approved: boolean; why: string };

describe("approval.mjs (the customer's approval-label reader)", () => {
  it("L1, 6fix: added by a customer's person (User) after the last push and still on -> approved", () => {
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z")])).toEqual({ approved: true, why: "" });
    expect(check([ev("labeled", "Acme-Lead", "User", "2026-12-07T10:05:00Z")])).toEqual({ approved: true, why: "" });
  });

  it("6fix: added by the operator -> never approved on a customer's repo, whatever the time; approved on the operator's own repo", () => {
    const r = check([ev("labeled", "operator", "User", "2026-12-07T10:05:00Z")]);
    expect(r).toEqual({ approved: false, why: "risky-approved was added by the operator, which never counts: only the customer approves their own work" });
    expect(check([ev("labeled", "OPERATOR", "User", "2026-12-07T10:05:00Z")]).approved).toBe(false); // logins ignore case
    expect(check([ev("labeled", "operator", "User", "2026-12-07T10:05:00Z")], [{ name: "risky-approved" }], PUSH, "Operator").approved).toBe(true);
  });

  it("L1: added by the App's bot, by any Bot, before the last push, or then removed -> not approved", () => {
    expect(check([ev("labeled", "merge-gate-owner-ab12[bot]", "Bot", "2026-12-07T10:05:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "acme-dev", "Bot", "2026-12-07T10:05:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T09:59:59Z")])).toEqual({ approved: false, why: "risky-approved was added before the last push, or removed afterwards: the customer adds it again" });
    expect(check([ev("labeled", "acme-dev", "User", PUSH)]).approved).toBe(false); // same second as the push: not later
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z"), ev("unlabeled", "someone", "User", "2026-12-07T10:06:00Z")], []).approved).toBe(false);
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z"), ev("unlabeled", "x", "Bot", "2026-12-07T10:06:00Z"),
      ev("labeled", "x", "Bot", "2026-12-07T10:07:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z")], []).approved).toBe(false); // not on the PR now
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z", "destructive-approved")]).approved).toBe(false); // another label
    expect(check([ev("labeled", "x", "Bot", "2026-12-07T10:05:00Z")]).why).toBe("risky-approved was not added by the customer (a person with access to acme-co's repo; never a bot or the operator)");
  });

  it("L1: malformed input (a bad time, a bad last push, a bad login, not a list) -> not approved", () => {
    expect(check([ev("labeled", "acme-dev", "User", "yesterday")]).approved).toBe(false);
    expect(check([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z")], [{ name: "risky-approved" }], "2026-12-07").approved).toBe(false);
    expect(approval({ events: {}, labels: [], label: "risky-approved", operator: OP, owner: CUST, lastPush: PUSH }).approved).toBe(false);
    expect(approval({ events: [], labels: [{ name: "risky-approved" }], label: "risky-approved", operator: "", owner: CUST, lastPush: PUSH }).why).toBe("the operator's login is malformed");
    expect(approval({ events: [], labels: [{ name: "risky-approved" }], label: "risky-approved", operator: OP, owner: "-x", lastPush: PUSH }).why).toBe("the app repo's owner is malformed");
  });

  it("L2: a deleted and re-created label (another description) with a Bot event -> not approved; the label object is never read", () => {
    const relabeled = { event: "labeled", actor: { login: "merge-gate-owner-ab12[bot]", type: "Bot" }, created_at: "2026-12-07T10:05:00Z",
      label: { name: "risky-approved", description: "Approved by acme", color: "fbca04" } };
    expect(check([relabeled], [{ name: "risky-approved", description: "Approved by acme" }]).approved).toBe(false);
  });

  it("L1: the CLI prints approved / not approved and exits 0 / 1; unreadable input exits 2", () => {
    const d = mkdtempSync(join(tmpdir(), "approval-"));
    try {
      const e = join(d, "e.json"), l = join(d, "l.json");
      writeFileSync(l, JSON.stringify([{ name: "risky-approved" }]));
      const cli = () => spawnSync(process.execPath, ["scripts/lib/approval.mjs", "risky-approved", OP, CUST, PUSH, e, l], { encoding: "utf8" });
      writeFileSync(e, JSON.stringify([ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z")]));
      expect([cli().status, cli().stdout]).toEqual([0, "approved\n"]);
      writeFileSync(e, JSON.stringify([ev("labeled", OP, "User", "2026-12-07T10:05:00Z")]));
      expect([cli().status, cli().stdout]).toEqual([1, "not approved: risky-approved was added by the operator, which never counts: only the customer approves their own work\n"]);
      writeFileSync(e, "{not json");
      expect(cli().status).toBe(2);
      expect(spawnSync(process.execPath, ["scripts/lib/approval.mjs", "risky-approved", OP, PUSH, e, l], { encoding: "utf8" }).status).toBe(2); // the old 5-argument form
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("Z2 (c), 6d-1b: lastPush takes GitHub's time of the newest push, only when that push brought the PR's head; seconds only", () => {
    const H = "a".repeat(40), G = "b".repeat(40);
    const p = (after: string, timestamp: string) => ({ after, timestamp });
    expect(lastPush([p(G, "2026-12-07T09:00:00Z"), p(H, "2026-12-07T10:00:00.999Z")], H)).toEqual({ time: "2026-12-07T10:00:00Z", why: "" });
    expect(lastPush([p(H, "2026-12-07T10:00:00Z"), p(G, "2026-12-07T09:00:00Z")], H)).toEqual({ time: "2026-12-07T10:00:00Z", why: "" }); // any order
    expect(lastPush([p(H, "2026-12-07T09:00:00Z"), p(G, "2026-12-07T10:00:00Z")], H).time).toBe(""); // a later push
    expect(lastPush([p(H, "2026-12-07T10:00:00Z"), p(G, "2026-12-07T10:00:00.500Z")], H).time).toBe("2026-12-07T10:00:00Z"); // same second: the first one seen stays
    expect(lastPush([], H).why).toBe("GitHub lists no push to the PR's branch");
    expect(lastPush({} as unknown[], H).time).toBe("");
    expect(lastPush([p(H, "2026-12-07T10:00:00Z")], "A".repeat(40)).why).toBe("the head is malformed");
    expect(lastPush([p(H, "2026-12-07 10:00:00Z")], H).why).toBe("a push in GitHub's list has a malformed time");
    expect(lastPush([null as unknown as object], H).time).toBe("");
  });

  it("Z2 (c), 6d-1b, 6fix: the gh CLI mode (gate-check's files) prints approved only for the customer's label after GitHub's last push time; bad files exit 2", () => {
    const d = mkdtempSync(join(tmpdir(), "approval-gh-"));
    try {
      const H = "c".repeat(40);
      const a = join(d, "a.json"), e = join(d, "e.jsonl"), l = join(d, "l.txt");
      const cli = (head = H) => spawnSync(process.execPath, ["scripts/lib/approval.mjs", "gh", "risky-approved", OP, CUST, head, a, e, l], { encoding: "utf8" });
      writeFileSync(a, JSON.stringify([{ after: H, timestamp: PUSH }]));
      writeFileSync(e, `${JSON.stringify(ev("labeled", "other", "User", "2026-12-07T09:00:00Z", "bug"))}\r\n\n${JSON.stringify(ev("labeled", "acme-dev", "User", "2026-12-07T10:05:00Z"))}\n`);
      writeFileSync(l, "bug\nrisky-approved\n");
      expect([cli().status, cli().stdout]).toEqual([0, "approved\n"]);
      expect([cli("d".repeat(40)).status, cli("d".repeat(40)).stdout]).toEqual([1, "not approved: the newest push to the PR's branch is not the PR's head (a later push, or GitHub's list is behind: run the check again)\n"]);
      writeFileSync(a, JSON.stringify([{ after: H, timestamp: "2026-12-07T10:06:00Z" }]));
      expect([cli().status, cli().stdout]).toEqual([1, "not approved: risky-approved was added before the last push, or removed afterwards: the customer adds it again\n"]);
      writeFileSync(a, JSON.stringify([{ after: H, timestamp: PUSH }]));
      writeFileSync(l, "bug\n");
      expect(cli().stdout).toBe("not approved: risky-approved is not on the PR now\n");
      writeFileSync(e, "{not json\n");
      expect(cli().status).toBe(2);
      expect(spawnSync(process.execPath, ["scripts/lib/approval.mjs", "gh", "risky-approved", OP, H, a, e, l], { encoding: "utf8" }).status).toBe(2);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
