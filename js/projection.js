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

// ---------- rule duration ----------
//
// A rule may end three ways, chosen by the "ends" field:
//   "never"  - no limit (default; also used when the field is missing,
//              so old saved rules keep working).
//   "count"  - stop after "count" occurrences in total. The start
//              date counts as occurrence 1.
//   "until"  - stop after the given "endDate". The end date is
//              inclusive: an occurrence falling on it still fires.

// Total occurrence cap for count-limited rules, or Infinity.
export function maxOccurrences(rule) {
  const n = Number(rule.count);
  return rule.ends === "count" && Number.isInteger(n) && n >= 1 ? n : Infinity;
}

// Last allowed date (inclusive) for until-limited rules, or null.
export function ruleEndDate(rule) {
  if (rule.ends !== "until") return null;
  const d = parseDate(rule.endDate);
  return d && !isNaN(d.getTime()) ? d : null;
}

// Number of occurrences that have fired on or before the given date,
// counting the start date, and capped by a count limit. Used by the
// entry list to show how many charges a count-limited rule has left.
export function firedCount(rule, date) {
  const step = STEP[rule.frequency] || STEP.monthly;
  const ruleStart = parseDate(rule.startDate);
  if (!ruleStart || isNaN(ruleStart.getTime())) return 0;
  const limit = maxOccurrences(rule);
  let fired = 0;
  if (step.months) {
    for (let k = 0; k <= 800; k++) {
      if (fired >= limit) break;
      const d = addMonthsClamped(ruleStart, k * step.months);
      if (d > date) break;
      fired++;
    }
  } else {
    let cursor = ruleStart;
    let guard = 0;
    while (cursor <= date && fired < limit && guard++ < 5000) {
      fired++;
      cursor = addDays(cursor, step.days);
    }
  }
  return fired;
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
    const limit = maxOccurrences(r);
    const endDate = ruleEndDate(r);
    // Count-limited rules: occurrences that fired before the window
    // start already used up part of the quota. Month-based candidates
    // are indexed directly (k = occurrence number, 0-based), so the
    // first candidate index gives the count for free. Day-based rules
    // simply advance the cursor from the rule start and count.
    const priorCount = step.months
      ? Math.max(0, Math.ceil(
          ((start.getFullYear() - ruleStart.getFullYear()) * 12 +
            (start.getMonth() - ruleStart.getMonth())) / step.months))
      : 0;
    let fired = priorCount;
    if (step.months) {
      // Jump straight to the first candidate on or after the window
      // start instead of stepping month by month from the rule's own
      // start: the balance date can be years after the rule began.
      // Occurrence months advance exactly s months per step, so no
      // valid occurrence is skipped.
      const monthDiff =
        (start.getFullYear() - ruleStart.getFullYear()) * 12 +
        (start.getMonth() - ruleStart.getMonth());
      for (let k = Math.max(0, Math.ceil(monthDiff / step.months)); k <= 800; k++) {
        if (k >= limit) break;
        const d = addMonthsClamped(ruleStart, k * step.months);
        if (d > end || (endDate && d > endDate)) break;
        if (d >= start) events.push({ date: d, cents, label: r.label });
      }
    } else {
      let cursor = ruleStart;
      let guard = 0;
      while (cursor <= end && fired < limit && guard++ < 5000) {
        if (!(endDate && cursor > endDate)) {
          if (cursor >= start) events.push({ date: cursor, cents, label: r.label });
        }
        fired++;
        if (endDate && cursor > endDate) break; // nothing later can fire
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
// Respects a rule's duration: count-limited rules whose quota ran out
// and until-limited rules whose end date passed return null.
export function nextOccurrence(rule, ref) {
  const step = STEP[rule.frequency] || STEP.monthly;
  const ruleStart = parseDate(rule.startDate);
  const lookEnd = addMonthsClamped(ref, 60);
  const limit = maxOccurrences(rule);
  const endDate = ruleEndDate(rule);

  if (step.months) {
    for (let k = 0; k <= 800; k++) {
      if (k >= limit) return null;
      const d = addMonthsClamped(ruleStart, k * step.months);
      if (d > lookEnd) return null;
      if (endDate && d > endDate) return null;
      if (d >= ref) return d;
    }
    return null;
  }
  // Week-based rules: step in fixed 7/14-day increments.
  let cursor = ruleStart;
  let fired = 0;
  let guard = 0;
  while (cursor <= lookEnd && guard++ < 5000) {
    if (fired >= limit) return null;
    if (endDate && cursor > endDate) return null;
    if (cursor >= ref) return cursor;
    fired++;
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
