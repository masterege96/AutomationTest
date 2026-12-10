// Task 6b: the shared reader of the person's approval labels, scripts/lib/approval.mjs (threat model specs/6b L1, L2).
// A label counts only from the person's own `labeled` event (a User, not a Bot) after the last push, with the label
// still on the PR. Each `it` starts with its row. Pure function calls plus one run of the CLI; no network.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { approval, lastPush } from "../../scripts/lib/approval.mjs";

const PUSH = "2026-12-07T10:00:00Z";
const ev = (event: string, login: string, type: string, at: string, label = "risky-approved") => ({ event, actor: { login, type }, created_at: at, label: { name: label } });
const check = (events: unknown[], labels: unknown[] = [{ name: "risky-approved" }], lastPush = PUSH) =>
  approval({ events, labels, label: "risky-approved", person: "owner", lastPush }) as { approved: boolean; why: string };

describe("approval.mjs (the approval-label reader)", () => {
  it("L1: added by the person (User) after the last push and still on -> approved", () => {
    expect(check([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z")])).toEqual({ approved: true, why: "" });
    expect(check([ev("labeled", "Owner", "User", "2026-12-07T10:05:00Z")])).toEqual({ approved: true, why: "" }); // logins ignore case
  });

  it("L1: added by the App's bot, by a collaborator, by the person before the last push, or by the person then removed -> not approved", () => {
    expect(check([ev("labeled", "merge-gate-owner-ab12[bot]", "Bot", "2026-12-07T10:05:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "owner", "Bot", "2026-12-07T10:05:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "customer-dev", "User", "2026-12-07T10:05:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "owner", "User", "2026-12-07T09:59:59Z")]).approved).toBe(false);
    expect(check([ev("labeled", "owner", "User", PUSH)]).approved).toBe(false); // same second as the push: not later
    expect(check([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z"), ev("unlabeled", "customer-dev", "User", "2026-12-07T10:06:00Z")], []).approved).toBe(false);
    expect(check([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z"), ev("unlabeled", "x", "Bot", "2026-12-07T10:06:00Z"),
      ev("labeled", "x", "Bot", "2026-12-07T10:07:00Z")]).approved).toBe(false);
    expect(check([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z")], []).approved).toBe(false); // not on the PR now
    expect(check([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z", "destructive-approved")]).approved).toBe(false); // another label
  });

  it("L1: malformed input (a bad time, a bad last push, not a list) -> not approved", () => {
    expect(check([ev("labeled", "owner", "User", "yesterday")]).approved).toBe(false);
    expect(check([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z")], [{ name: "risky-approved" }], "2026-12-07").approved).toBe(false);
    expect(approval({ events: {}, labels: [], label: "risky-approved", person: "owner", lastPush: PUSH }).approved).toBe(false);
  });

  it("L2: a deleted and re-created label (another description) with a Bot event -> not approved; the label object is never read", () => {
    const relabeled = { event: "labeled", actor: { login: "merge-gate-owner-ab12[bot]", type: "Bot" }, created_at: "2026-12-07T10:05:00Z",
      label: { name: "risky-approved", description: "Approved by owner", color: "fbca04" } };
    expect(check([relabeled], [{ name: "risky-approved", description: "Approved by owner" }]).approved).toBe(false);
  });

  it("L1: the CLI prints approved / not approved and exits 0 / 1; unreadable input exits 2", () => {
    const d = mkdtempSync(join(tmpdir(), "approval-"));
    try {
      const e = join(d, "e.json"), l = join(d, "l.json");
      writeFileSync(l, JSON.stringify([{ name: "risky-approved" }]));
      const cli = () => spawnSync(process.execPath, ["scripts/lib/approval.mjs", "risky-approved", "owner", PUSH, e, l], { encoding: "utf8" });
      writeFileSync(e, JSON.stringify([ev("labeled", "owner", "User", "2026-12-07T10:05:00Z")]));
      expect([cli().status, cli().stdout]).toEqual([0, "approved\n"]);
      writeFileSync(e, JSON.stringify([ev("labeled", "customer-dev", "User", "2026-12-07T10:05:00Z")]));
      expect([cli().status, cli().stdout]).toEqual([1, "not approved: risky-approved was not added by owner\n"]);
      writeFileSync(e, "{not json");
      expect(cli().status).toBe(2);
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

  it("Z2 (c), 6d-1b: the gh CLI mode (gate-check's files) prints approved only for the person's label after GitHub's last push time; bad files exit 2", () => {
    const d = mkdtempSync(join(tmpdir(), "approval-gh-"));
    try {
      const H = "c".repeat(40);
      const a = join(d, "a.json"), e = join(d, "e.jsonl"), l = join(d, "l.txt");
      const cli = (head = H) => spawnSync(process.execPath, ["scripts/lib/approval.mjs", "gh", "risky-approved", "owner", head, a, e, l], { encoding: "utf8" });
      writeFileSync(a, JSON.stringify([{ after: H, timestamp: PUSH }]));
      writeFileSync(e, `${JSON.stringify(ev("labeled", "other", "User", "2026-12-07T09:00:00Z", "bug"))}\r\n\n${JSON.stringify(ev("labeled", "owner", "User", "2026-12-07T10:05:00Z"))}\n`);
      writeFileSync(l, "bug\nrisky-approved\n");
      expect([cli().status, cli().stdout]).toEqual([0, "approved\n"]);
      expect([cli("d".repeat(40)).status, cli("d".repeat(40)).stdout]).toEqual([1, "not approved: the newest push to the PR's branch is not the PR's head (a later push, or GitHub's list is behind: run the check again)\n"]);
      writeFileSync(a, JSON.stringify([{ after: H, timestamp: "2026-12-07T10:06:00Z" }]));
      expect([cli().status, cli().stdout]).toEqual([1, "not approved: owner added risky-approved before the last push, or it was removed afterwards\n"]);
      writeFileSync(a, JSON.stringify([{ after: H, timestamp: PUSH }]));
      writeFileSync(l, "bug\n");
      expect(cli().stdout).toBe("not approved: risky-approved is not on the PR now\n");
      writeFileSync(e, "{not json\n");
      expect(cli().status).toBe(2);
      expect(spawnSync(process.execPath, ["scripts/lib/approval.mjs", "gh", "risky-approved", "owner", H, a, e], { encoding: "utf8" }).status).toBe(2);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
