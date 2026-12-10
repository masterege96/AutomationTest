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
//   node scripts/lib/approval.mjs gh <label> <person> <head-sha> <activity.json> <events.jsonl> <labels.txt>  (6d-1b)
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
  // GitHub logins are case-insensitive (the workspace may spell the owner in another case than GitHub's events)
  const isPerson = (e) => e.actor && typeof e.actor.login === "string" && e.actor.login.toLowerCase() === person.toLowerCase() && e.actor.type === "User";
  const by = mine.filter((e) => e.event === "labeled" && isPerson(e) && e.created_at > lastPush && e.created_at > lastOff);
  if (by.length === 0) {
    if (mine.some((e) => e.event === "labeled" && isPerson(e))) {
      return no(`${person} added ${label} before the last push, or it was removed afterwards`);
    }
    return no(`${label} was not added by ${person}`);
  }
  return { approved: true, why: "" };
}

// lastPush(activity, head) -> {time, why} (task 6d-1b, threat model 6d Z2 (c)): the time GitHub recorded for the
// newest push to the PR's branch (GET repos/<r>/activity?ref=refs/heads/<branch>: server timestamps, never commit
// dates). The newest entry must have brought the PR's head; anything else (a later push, a lagging list, no entry) is no
// time at all, so the approval can't count. Fractions of a second are cut, so a label in the push's second never counts.
export function lastPush(activity, head) {
  if (!Array.isArray(activity) || !activity.length) return { time: "", why: "GitHub lists no push to the PR's branch" };
  if (typeof head !== "string" || !/^[0-9a-f]{40}$/.test(head)) return { time: "", why: "the head is malformed" };
  let newest = null;
  for (const e of activity) {
    const t = e && typeof e.timestamp === "string" ? /^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})(\.[0-9]{1,9})?Z$/.exec(e.timestamp) : null;
    if (!t) return { time: "", why: "a push in GitHub's list has a malformed time" };
    const time = `${t[1]}Z`;
    if (!newest || time > newest.time) newest = { time, after: e.after };
  }
  if (newest.after !== head) return { time: "", why: "the newest push to the PR's branch is not the PR's head (a later push, or GitHub's list is behind: run the check again)" };
  return { time: newest.time, why: "" };
}
const readLines = (f) => fs.readFileSync(f, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  // gh mode (gate-check workspace mode): files as `gh api` writes them: activity.json one JSON array (the newest page),
  // events.jsonl one event per line (--paginate --jq '.[]'), labels.txt one name per line (--jq '.[].name')
  if (a[0] === "gh") {
    if (a.length !== 7) { console.error("usage: node scripts/lib/approval.mjs gh <label> <person> <head> <activity.json> <events.jsonl> <labels.txt>"); process.exit(2); }
    let activity, events, labels;
    try { activity = JSON.parse(fs.readFileSync(a[4], "utf8")); events = readLines(a[5]).map((l) => JSON.parse(l)); labels = readLines(a[6]); } catch {
      console.error("approval: the activity, events or labels file can't be read"); process.exit(2);
    }
    const p = lastPush(activity, a[3]);
    const r = p.time ? approval({ events, labels, label: a[1], person: a[2], lastPush: p.time }) : { approved: false, why: p.why };
    console.log(r.approved ? "approved" : `not approved: ${r.why.replace(/[\x00-\x1f\x7f]/g, "?")}`);
    process.exit(r.approved ? 0 : 1);
  }
  if (a.length !== 5) { console.error("usage: node scripts/lib/approval.mjs <label> <person> <last-push> <events.json> <labels.json>"); process.exit(2); }
  let events, labels;
  try { events = JSON.parse(fs.readFileSync(a[3], "utf8")); labels = JSON.parse(fs.readFileSync(a[4], "utf8")); } catch {
    console.error("approval: the events or labels file can't be read as JSON"); process.exit(2);
  }
  const r = approval({ events, labels, label: a[0], person: a[1], lastPush: a[2] });
  console.log(r.approved ? "approved" : `not approved: ${r.why.replace(/[\x00-\x1f\x7f]/g, "?")}`);
  process.exit(r.approved ? 0 : 1);
}
