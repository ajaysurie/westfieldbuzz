import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyCronProbe,
  classifyEventsText,
  classifyHomepageText,
} from "./classify.mjs";

const HOME_POPULATED = `
What's on around Westfield this week.
This week, in order
Verified Mar 2
Event details →
`;

const HOME_EMPTY = `
What's on around Westfield this week.
This week, in order
No events listed this week
See the full calendar for events later this month.
`;

const HOME_ERROR = `
Application error: a server-side exception has occurred
`;

const HOME_SHELL = `
What's on around Westfield this week.
This week, in order
`;

test("homepage populated vs empty vs error vs shell from real copy", () => {
  assert.equal(classifyHomepageText(HOME_POPULATED).state, "populated");
  assert.equal(classifyHomepageText(HOME_EMPTY).state, "empty");
  assert.equal(classifyHomepageText(HOME_ERROR).state, "error");
  assert.equal(classifyHomepageText(HOME_SHELL).state, "shell");
  assert.equal(classifyHomepageText("").state, "unknown");
});

test("empty agenda is not classified as a load error", () => {
  const result = classifyHomepageText(HOME_EMPTY);
  assert.equal(result.state, "empty");
  assert.notEqual(result.state, "error");
});

test("events page copy classification", () => {
  assert.equal(classifyEventsText("Plan what's next.\nChecking the latest event details").state, "loading");
  assert.equal(classifyEventsText("Plan what's next.\nThe calendar did not load").state, "error");
  assert.equal(classifyEventsText("Plan what's next.\nNo published events yet").state, "empty");
  assert.equal(classifyEventsText("Plan what's next.\nVerified Mar 2\nEvent details").state, "populated");
  assert.equal(classifyEventsText("Plan what's next.\nNothing matches this view").state, "filtered-empty");
});

test("events page states from the current copy", () => {
  assert.equal(classifyEventsText("Plan what's next.\nLoading events").state, "loading");
  assert.equal(classifyEventsText("Plan what's next.\nThe calendar didn't load").state, "error");
  assert.equal(classifyEventsText("Plan what's next.\nNothing listed yet").state, "empty");
});

test("rendered event cards mark a page populated without footer copy", () => {
  const home = "What's on around Westfield this week.\nThis week, in order\n7:00 PM\nTown Center";
  assert.equal(classifyHomepageText(home, { eventCards: 3 }).state, "populated");
  assert.equal(classifyHomepageText(home).state, "shell");
  assert.equal(classifyEventsText("Plan what's next.\n7:00 PM", { eventCards: 2 }).state, "populated");
});

test("cron probe: 401/503 are healthy; 200 is not", () => {
  assert.equal(classifyCronProbe(401, '{"error":"Unauthorized"}').ok, true);
  assert.equal(classifyCronProbe(503, '{"error":"CRON_SECRET is not configured"}').ok, true);
  assert.equal(classifyCronProbe(200, '{"status":"ok"}').ok, false);
  assert.equal(classifyCronProbe(207, "{}").ok, false);
});
