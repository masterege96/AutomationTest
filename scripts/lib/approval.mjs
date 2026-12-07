// approval.mjs: the one reader of the person's recorded approval for a risky merge (task 6b; threat model specs/6b
// L1-L2). A push token (Pull requests write) or a customer collaborator can add a label to a PR, so a label's presence
// never counts. The approval counts only when, for that label:
//   - the label is on the PR now, and
//   - a `labeled` issue event by the person (actor.login = the person, actor.type = User) is strictly later than the
//     last push to the PR's head, and no `unlabeled` event for the label is as late or later.
// The label object itself (its description, who made it) is never read (L2). The same rule as the
// framework-change-approved label of task 4c. The 6c runner calls it; 6b ships it with its tests.
//
//   node scripts/lib/approval.mjs <label> <person> <last-push YYYY-MM-DDTHH:MM:SSZ> <events.json> <labels.json>
// events.json: every page of GET repos/<r>/issues/<n>/events, as one JSON array. labels.json: the PR's labels now
// (GET repos/<r>/issues/<n>/labels, all pages): an array of {name} objects or of names.
// Prints "approved" (exit 0) or "not approved: <why>" (exit 1); exit 2 on a usage error or input it can't read.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TIME_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
const LOGIN_RE = /^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

// approval({events, labels, label, person, lastPush}) -> {approved, why}
export function approval({ events, labels, label, person, lastPush }) {
  const no = (why) => ({ approved: false, why });
  if (typeof label !== "string" || !/^[a-z0-9-]{1,50}$/.test(label)) return no("the label name is malformed");
  if (typeof person !== "string" || !LOGIN_RE.test(person)) return no("the person's login is malformed");
  if (typeof lastPush !== "string" || !TIME_RE.test(lastPush)) return no("the last push time is malformed");
  if (!Array.isArray(events) || !Array.isArray(labels)) return no("the events or labels are not lists");
  const names = labels.map((l) => (typeof l === "string" ? l : l && l.name));
  if (!names.includes(label)) return no(`${label} is not on the PR now`);
  const mine = [];
  for (const e of events) {
    if (!e || (e.event !== "labeled" && e.event !== "unlabeled") || !e.label || e.label.name !== label) continue;
    if (typeof e.created_at !== "string" || !TIME_RE.test(e.created_at)) return no("a label event has a malformed time");
    mine.push(e);
  }
  // ISO-8601 UTC times of one fixed shape compare correctly as strings
  const lastOff = mine.filter((e) => e.event === "unlabeled").reduce((m, e) => (e.created_at > m ? e.created_at : m), "");
  const by = mine.filter((e) => e.event === "labeled" && e.actor && e.actor.login === person && e.actor.type === "User"
    && e.created_at > lastPush && e.created_at > lastOff);
  if (by.length === 0) {
    if (mine.some((e) => e.event === "labeled" && e.actor && e.actor.login === person && e.actor.type === "User")) {
      return no(`${person} added ${label} before the last push, or it was removed afterwards`);
    }
    return no(`${label} was not added by ${person}`);
  }
  return { approved: true, why: "" };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a.length !== 5) { console.error("usage: node scripts/lib/approval.mjs <label> <person> <last-push> <events.json> <labels.json>"); process.exit(2); }
  let events, labels;
  try { events = JSON.parse(fs.readFileSync(a[3], "utf8")); labels = JSON.parse(fs.readFileSync(a[4], "utf8")); } catch {
    console.error("approval: the events or labels file can't be read as JSON"); process.exit(2);
  }
  const r = approval({ events, labels, label: a[0], person: a[1], lastPush: a[2] });
  console.log(r.approved ? "approved" : `not approved: ${r.why.replace(/[\x00-\x1f\x7f]/g, "?")}`);
  process.exit(r.approved ? 0 : 1);
}
