// Tests for js/projection.js - pure logic, no DOM needed.
// Run with: npm test   (requires Node 18+)

import test from "node:test";
import assert from "node:assert/strict";

import {
  STEP, defaultEnd, maxEnd, buildEvents, buildTimeline, timelineFrom,
  computeStats, balanceAnchor
} from "../js/projection.js";
import { toISO, today, addDays, parseDate, addMonthsClamped } from "../js/utils.js";

const DAY = 86400000; // ms

function isoPlus(days) {
  return toISO(addDays(today(), days));
}

function doc({ startingBalance = 100000, startingBalanceDate = toISO(today()),
               recurring = [], onetime = [] } = {}) {
  return { version: 1, startingBalance, startingBalanceDate, recurring, onetime };
}

function rec({ label = "x", sign = "debit", amount = 5000,
               frequency = "monthly", startDate = toISO(today()) } = {}) {
  return { id: "r-" + Math.random(), label, sign, amount, frequency, startDate };
}

function one(label, sign, amount, days) {
  return { id: "o-" + Math.random(), label, sign, amount, date: isoPlus(days) };
}

test("STEP covers all seven supported frequencies", () => {
  const keys = Object.keys(STEP).sort();
  assert.deepEqual(keys,
    ["bimonthly", "biweekly", "monthly", "quarterly", "semiannual", "weekly", "yearly"]);
  for (const k of keys) {
    assert.ok(STEP[k].days || STEP[k].months, k + " must step in days or months");
    assert.equal(typeof STEP[k].label, "string");
  }
});

test("defaultEnd is about six months ahead", () => {
  const end = defaultEnd();
  assert.ok(end > today());
  const monthsAhead =
    (end.getFullYear() - today().getFullYear()) * 12 +
    (end.getMonth() - today().getMonth());
  assert.equal(monthsAhead, 6);
});

test("weekly recurrence fires 7 days apart", () => {
  const d = doc({ recurring: [rec({ frequency: "weekly" })] });
  const ev = buildEvents(d, addDays(today(), 20));
  assert.equal(ev.length, 3); // today, +7, +14 (within 20 days)
  assert.equal(ev[1].date - ev[0].date, 7 * DAY);
  assert.equal(ev[2].date - ev[1].date, 7 * DAY);
});

test("biweekly recurrence fires 14 days apart", () => {
  const d = doc({ recurring: [rec({ frequency: "biweekly" })] });
  const ev = buildEvents(d, addDays(today(), 20));
  assert.equal(ev.length, 2); // today, +14
  assert.equal(ev[1].date - ev[0].date, 14 * DAY);
});

test("month-based recurrence clamps end-of-month instead of spilling over", () => {
  // Anchor behaviour: a rule starting on the 31st lands on the last day
  // of shorter months and restores the 31st afterwards. Dates are kept
  // in the future so the before-today filter never hides them.
  const y = today().getFullYear();
  const febLast = new Date(y + 1, 2, 0).getDate(); // last day of Feb next year
  const d = doc({ recurring: [rec({
    frequency: "monthly", startDate: toISO(new Date(y + 1, 0, 31))
  })]});
  const ev = buildEvents(d, new Date(y + 1, 3, 30));
  const dates = ev.map(e => toISO(e.date));
  assert.ok(dates.includes(toISO(new Date(y + 1, 1, febLast))),
    "Feb lands on its last day, not spilled into March");
  assert.ok(dates.includes(toISO(new Date(y + 1, 2, 31))),
    "Mar 31 restores the anchor day");
  assert.ok(!dates.some(x => x.startsWith((y + 1) + "-03-0")),
    "no spill into early March");
});

test("quarterly recurrence fires 3 months apart", () => {
  const start = addMonthsClamped(today(), -8);
  const end = addMonthsClamped(today(), 4);
  const d = doc({ recurring: [rec({ frequency: "quarterly", startDate: toISO(start) })] });
  const ev = buildEvents(d, end);
  // Occurrences at -8, -5, -2, +1, +4 months. Before-today ones are
  // filtered, leaving +1 and +4: three months apart.
  assert.equal(ev.length, 2);
  const monthsBetween =
    (ev[1].date.getFullYear() - ev[0].date.getFullYear()) * 12 +
    (ev[1].date.getMonth() - ev[0].date.getMonth());
  assert.equal(monthsBetween, 3);
});

test("debits are negative, credits positive", () => {
  const d = doc({ recurring: [
    rec({ label: "salary", sign: "credit", amount: 250000 }),
    rec({ label: "rent", sign: "debit", amount: 95000 })
  ]});
  const ev = buildEvents(d, addDays(today(), 1));
  assert.equal(ev.find(e => e.label === "salary").cents, 250000);
  assert.equal(ev.find(e => e.label === "rent").cents, -95000);
});

test("one-time events land on their date within the window only", () => {
  const d = doc({ onetime: [
    one("bonus", "credit", 100000, 10),
    one("past", "credit", 50000, -10),
    one("too far", "credit", 50000, 400)
  ]});
  const ev = buildEvents(d, addDays(today(), 30));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].label, "bonus");
});

test("buildTimeline starts at starting balance and accumulates in date order", () => {
  const d = doc({ startingBalance: 100000, onetime: [
    one("a", "debit", 30000, 5),
    one("b", "debit", 20000, 10)
  ]});
  const ev = buildEvents(d, addDays(today(), 30));
  const tl = buildTimeline(d, ev);
  assert.equal(tl.length, 3);
  assert.equal(tl[0].cents, 100000);
  assert.equal(tl[1].cents, 70000);
  assert.equal(tl[2].cents, 50000);
  assert.ok(tl[1].date <= tl[2].date);
});

test("computeStats finds global max and min", () => {
  const d = doc({ startingBalance: 100000, onetime: [
    one("drop", "debit", 120000, 3),
    one("raise", "credit", 200000, 6)
  ]});
  const ev = buildEvents(d, addDays(today(), 30));
  const tl = buildTimeline(d, ev);
  const { max, min } = computeStats(tl);
  assert.equal(min.cents, -20000);   // after the drop
  assert.equal(max.cents, 180000);   // after the raise
  assert.equal(toISO(max.date), isoPlus(6));
});

test("timeline starts at the balance date, not today", () => {
  const d = doc({ startingBalance: 100000, startingBalanceDate: isoPlus(-3) });
  const ev = buildEvents(d, addDays(today(), 30));
  const tl = buildTimeline(d, ev);
  assert.equal(toISO(tl[0].date), isoPlus(-3));
  assert.equal(tl[0].cents, 100000);
});

test("events after the balance date but before today count toward today", () => {
  // Balance was 100 on day -3; +40 salary on day -1. Today's balance
  // is 140 even though no event fires today.
  const d = doc({
    startingBalance: 100000,
    startingBalanceDate: isoPlus(-3),
    onetime: [one("salary", "credit", 40000, -1)]
  });
  const ev = buildEvents(d, addDays(today(), 30));
  const tl = buildTimeline(d, ev);
  const balToday = tl[tl.length - 1].cents;
  assert.equal(balToday, 140000);
});

test("timelineFrom clips to start at today with the applied balance", () => {
  // Balance 100 on day -3, salary +40 on day -1, bill -10 tomorrow.
  // The chart window must start today at 140: past events applied,
  // no points before today kept.
  const d = doc({
    startingBalance: 100000,
    startingBalanceDate: isoPlus(-3),
    onetime: [
      one("salary", "credit", 40000, -1),
      one("bill", "debit", 10000, 1)
    ]
  });
  const ev = buildEvents(d, addDays(today(), 30));
  const full = buildTimeline(d, ev);
  const tl = timelineFrom(full, today());
  assert.equal(toISO(tl[0].date), toISO(today()));
  assert.equal(tl[0].cents, 140000);
  assert.equal(tl.length, 2);
  assert.equal(tl[1].cents, 130000);
});

test("balanceAnchor clamps future or invalid balance dates to today", () => {
  // A balance cannot be known for a day that has not happened. The
  // anchor is the gate that keeps the projection sound when a future
  // date arrives through an import, a clock rollback, or bad data.
  assert.equal(toISO(balanceAnchor({ startingBalanceDate: isoPlus(1) })),
    toISO(today()));
  assert.equal(toISO(balanceAnchor({ startingBalanceDate: isoPlus(400) })),
    toISO(today()));
  assert.equal(toISO(balanceAnchor({ startingBalanceDate: "garbage" })),
    toISO(today()));
  assert.equal(toISO(balanceAnchor({})), toISO(today()));
  assert.equal(toISO(balanceAnchor(null)), toISO(today()));
  // Valid past and present dates pass through untouched.
  assert.equal(toISO(balanceAnchor({ startingBalanceDate: isoPlus(-3) })),
    isoPlus(-3));
  assert.equal(toISO(balanceAnchor({ startingBalanceDate: toISO(today()) })),
    toISO(today()));
});

test("a future balance date projects from today, not from the future", () => {
  // Even if a future date sneaks into the document, the window must
  // still start at today: entries keep applying from now onward.
  const d = doc({
    startingBalance: 100000,
    startingBalanceDate: isoPlus(2),
    onetime: [one("bill", "debit", 10000, 5)]
  });
  const ev = buildEvents(d, addDays(today(), 30));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].cents, -10000);
  const tl = buildTimeline(d, ev);
  assert.equal(toISO(tl[0].date), toISO(today()));
  assert.equal(tl[0].cents, 100000);
  assert.equal(tl[1].cents, 90000);
});

test("an entry dated today applies at once when the balance date is today", () => {
  // The balance is true at the start of today. A bill dated today has
  // not applied yet in the real world, so it must cut the expected
  // balance immediately instead of waiting for tomorrow.
  const d = doc({
    startingBalance: 100000,
    startingBalanceDate: toISO(today()),
    onetime: [one("bill", "debit", 10000, 0)]
  });
  const ev = buildEvents(d, addDays(today(), 30));
  assert.equal(ev.length, 1);
  const tl = buildTimeline(d, ev);
  assert.equal(tl[0].cents, 100000);   // start of today
  assert.equal(tl[1].cents, 90000);    // after today's bill
  const tlToday = timelineFrom(tl, today());
  assert.equal(tlToday[0].cents, 90000);
});

test("events dated before the balance date are ignored", () => {
  // A rule running for a year already fired many times before the
  // balance was taken; replaying them would double-count.
  const d = doc({
    startingBalance: 100000,
    startingBalanceDate: isoPlus(-3),
    recurring: [rec({ frequency: "weekly", startDate: isoPlus(-30) })],
    onetime: [one("old bill", "debit", 90000, -10)]
  });
  const ev = buildEvents(d, addDays(today(), 30));
  // No event may fall *before* the balance date. Events on the
  // balance date itself are valid: the balance is true at the start
  // of its day, so same-day events still apply.
  assert.ok(!ev.some(e => e.date < parseDate(d.startingBalanceDate)),
    "no event may fall before the balance date");
  // The weekly rule still fires within the last 3 days only.
  assert.ok(ev.every(e => e.date >= parseDate(d.startingBalanceDate)));
});
