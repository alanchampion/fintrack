// Tests for rule duration: never, count, and until (inclusive end date).
// Pure logic in js/projection.js; no DOM.

import test from "node:test";
import assert from "node:assert/strict";

import { buildEvents, nextOccurrence, maxOccurrences, ruleEndDate, firedCount }
  from "../js/projection.js";

// Fixed window, independent of today: rules start 1 Dec 2026.
const START = "2026-12-01";
const BAL_DATE = "2026-12-01";
const END = new Date(2027, 5, 30); // 30 Jun 2027

function doc(recurring) {
  return {
    version: 1, startingBalance: 0, startingBalanceDate: BAL_DATE,
    recurring, onetime: []
  };
}

function rule(extra) {
  return {
    id: "r", label: "x", sign: "debit", amount: 100,
    frequency: "monthly", startDate: START, ...extra
  };
}

const iso = d => d.toISOString().slice(0, 10);

test("no duration field behaves like never", () => {
  // Legacy rules predate the ends field; they must stay unlimited.
  assert.equal(buildEvents(doc([rule({})]), END).length, 7);
  assert.equal(maxOccurrences({}), Infinity);
  assert.equal(ruleEndDate({}), null);
});

test("count-limited rule fires exactly count times", () => {
  assert.equal(buildEvents(doc([rule({ ends: "count", count: 3 })]), END).length, 3);
  assert.equal(buildEvents(doc([rule({ ends: "count", count: 1 })]), END).length, 1);
});

test("count includes occurrences that fired before the balance date", () => {
  // Monthly since Jan 2020 with count 2: both charges are long gone,
  // so nothing may appear in the window.
  const r = rule({ ends: "count", count: 2, startDate: "2020-01-01" });
  assert.equal(buildEvents(doc([r]), END).length, 0);
  // Weekly count 2 with the balance dated after the first charge: the
  // first occurrence is consumed by the stored balance, the second
  // lands in the window.
  const w = rule({ ends: "count", count: 2, frequency: "weekly" });
  const ev = buildEvents(
    { version: 1, startingBalance: 0, startingBalanceDate: "2026-12-02",
      recurring: [w], onetime: [] }, END);
  assert.equal(ev.length, 1);
  assert.equal(iso(ev[0].date), "2026-12-08");
});

test("until date is inclusive", () => {
  // Monthly on the 1st; end date 1 Jan 2027 must include that charge.
  const dates = buildEvents(doc([rule({ ends: "until", endDate: "2027-01-01" })]), END)
    .map(e => iso(e.date));
  assert.deepEqual(dates, ["2026-12-01", "2027-01-01"]);
});

test("until on the start date fires exactly once", () => {
  assert.equal(buildEvents(doc([rule({ ends: "until", endDate: START })]), END).length, 1);
});

test("until before the start date fires nothing", () => {
  assert.equal(buildEvents(doc([rule({ ends: "until", endDate: "2026-11-30" })]), END).length, 0);
});

test("nextOccurrence returns null for finished rules", () => {
  const ref = new Date(2027, 0, 10);
  assert.equal(nextOccurrence(rule({ ends: "until", endDate: START }), ref), null);
  assert.equal(
    nextOccurrence(rule({ ends: "count", count: 1, frequency: "weekly",
      startDate: "2020-01-01" }), new Date()), null);
  // Unfinished rules still return a date.
  assert.ok(nextOccurrence(rule({}), ref) instanceof Date);
});

test("firedCount counts charges up to a date, capped by the limit", () => {
  const asOf = new Date(2026, 11, 15);
  assert.equal(firedCount(rule({}), asOf), 1);                       // Dec 1 only
  assert.equal(firedCount(rule({ ends: "count", count: 5 }), asOf), 1);
  assert.equal(firedCount(rule({ ends: "count", count: 1 }), asOf), 1);
  assert.equal(firedCount(rule({}), new Date(2027, 1, 1)), 3);       // Dec, Jan, Feb
});
