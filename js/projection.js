"use strict";

import { parseDate, today, addDays, addMonthsClamped } from "./utils.js";

// Default projection range: 6 months ahead from today.
export function defaultEnd() {
  return addMonthsClamped(today(), 6);
}

// Hard upper bound for the projection end date: 5 years ahead.
// Keeps the expanded event list small no matter what a user picks.
export function maxEnd() {
  return addMonthsClamped(today(), 60);
}

// Supported recurring frequencies. Week-based rules step in days; the rest
// step in whole months (with end-of-month clamping).
// Supported recurring frequencies. Week-based rules step in days; the rest
// step in whole months (with end-of-month clamping).
export const STEP = {
  weekly:     { days: 7,  label: "Every week" },
  biweekly:   { days: 14, label: "Every other week" },
  monthly:    { months: 1,  label: "Every month" },
  bimonthly:  { months: 2,  label: "Every 2 months" },
  quarterly:  { months: 3,  label: "Every 3 months" },
  semiannual: { months: 6,  label: "Every 6 months" },
  yearly:     { months: 12, label: "Every year" }
};

// Date that the starting balance was true. A balance can only be
// known for a day that has happened, so reject future dates. The
// graph starts today; a future-dated balance has no days to apply
// entries to, and would silently stretch the chart backwards.
export function balanceAnchor(doc) {
  const d = parseDate(doc && doc.startingBalanceDate);
  if (!d || isNaN(d.getTime())) return today();
  return d > today() ? today() : d;
}

// Occurrences of every rule and one-time entry within [start, end],
// sorted by date. Week-based rules step in fixed days; month-based
// rules keep the rule's start day (clamped at month ends). The start
// of the window is the balance date: entries before it belong to the
// stored balance already, so listing them would double-count.
export function buildEvents(doc, end) {
  const start = balanceAnchor(doc);
  if (end < start) return [];
  const events = [];
  for (const r of doc.recurring || []) {
    const step = STEP[r.frequency] || STEP.monthly;
    const ruleStart = parseDate(r.startDate);
    if (!ruleStart || isNaN(ruleStart.getTime())) continue;
    const cents = r.amount * (r.sign === "debit" ? -1 : 1);
    if (step.months) {
      // Jump straight to the first candidate on or after the window
      // start instead of stepping month by month from the rule's own
      // start: the balance date can be years after the rule began.
      // Occurrence months advance exactly s months per step, so no
      // valid occurrence is skipped.
      const monthDiff =
        (start.getFullYear() - ruleStart.getFullYear()) * 12 +
        (start.getMonth() - ruleStart.getMonth());
      let k = Math.max(0, Math.ceil(monthDiff / step.months));
      for (; k <= 800; k++) {
        const d = addMonthsClamped(ruleStart, k * step.months);
        if (d > end) break;
        if (d >= start) events.push({ date: d, cents, label: r.label });
      }
    } else {
      let cursor = ruleStart;
      let guard = 0;
      while (cursor <= end && guard++ < 5000) {
        if (cursor >= start) events.push({ date: cursor, cents, label: r.label });
        cursor = addDays(cursor, step.days);
      }
    }
  }
  for (const o of doc.onetime || []) {
    const d = parseDate(o.date);
    if (!d || isNaN(d.getTime())) continue;
    if (d >= start && d <= end) {
      events.push({
        date: d,
        cents: o.amount * (o.sign === "debit" ? -1 : 1),
        label: o.label
      });
    }
  }

  events.sort((a, b) => a.date - b.date);
  return events;
}

// Next occurrence of a rule on or after "ref" (usually today). Returns
// null if the rule has no occurrence within a 5-year lookahead. Pure
// function: testable without a DOM. Used for the "upcoming" sort order.
export function nextOccurrence(rule, ref) {
  const step = STEP[rule.frequency] || STEP.monthly;
  const ruleStart = parseDate(rule.startDate);
  const lookEnd = addMonthsClamped(ref, 60);

  if (step.months) {
    for (let k = 0; k <= 800; k++) {
      const d = addMonthsClamped(ruleStart, k * step.months);
      if (d > lookEnd) return null;
      if (d >= ref) return d;
    }
    return null;
  }
  // Week-based rules: step in fixed 7/14-day increments.
  let cursor = ruleStart;
  let guard = 0;
  while (cursor <= lookEnd && guard++ < 4000) {
    if (cursor >= ref) return cursor;
    cursor = addDays(cursor, step.days);
  }
  return null;
}

// Timeline of balance after each event. The first point is the
// starting balance at its own recorded date, not at today. The
// balance is true at the start of its day, so events dated on or
// after it still apply. Only events before the balance date are
// ignored: the balance already covers them. This makes an entry
// dated today count at once, even when the balance date is today.
export function buildTimeline(doc, events) {
  const anchor = balanceAnchor(doc);
  let bal = doc.startingBalance;
  const timeline = [{ date: anchor, cents: bal }];
  for (const ev of events) {
    if (ev.date < anchor) continue;
    bal += ev.cents;
    timeline.push({ date: ev.date, cents: bal });
  }
  return timeline;
}

// Chart window: the timeline cut to start at "from" (usually today).
// The first point carries the balance as of the end of that day; the
// earlier points are removed. The graph always starts on the current
// day, whatever date the balance was taken.
export function timelineFrom(timeline, from) {
  const t = from.getTime();
  let bal = timeline[0].cents;
  const out = [];
  for (const pt of timeline) {
    if (pt.date.getTime() <= t) bal = pt.cents;
    else out.push({ date: pt.date, cents: pt.cents });
  }
  return [{ date: new Date(t), cents: bal }].concat(out);
}

// Global highest and lowest points of the timeline.
export function computeStats(timeline) {
  let max = { cents: -Infinity };
  let min = { cents: Infinity };
  for (const pt of timeline) {
    if (pt.cents > max.cents) max = pt;
    if (pt.cents < min.cents) min = pt;
  }
  return { max: max, min: min };
}
