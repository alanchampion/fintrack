"use strict";

import { loadDoc, saveDoc } from "./storage.js";
import { defaultEnd, maxEnd, buildEvents, buildTimeline, timelineFrom, computeStats, STEP, nextOccurrence, firedCount } from "./projection.js";
import { drawChart } from "./chart.js";
import { createToaster } from "./toast.js";
import { sortRecurring, sortOnetime } from "./sorting.js";
import { parseDate, toISO, today, addDays, addMonthsClamped, formatCents, esc } from "./utils.js";
import { initTabs } from "./tabs.js";
import { renderVersion } from "./version.js";

// Toast notices (non-blocking replacements for alert()).
const toaster = createToaster();

// Tabs: Overview / Entries / Settings. Every pane stays in the DOM,
// so lists, the edit tray, and form state survive tab switches.
const tabs = initTabs();

// After an entry is added, show the Overview pane: the chart is the
// clearest confirmation that the new entry took effect. A toast says
// what happened; the tab switch shows the result.
function activateTab(name) {
  const btn = document.querySelector(".tab[data-tab='" + name + "']");
  if (btn) btn.click();
}

let doc = loadDoc();
let projectionEnd = defaultEnd();
// Sort modes for the two entry lists ("upcoming" | "amount" | "startdate").
let sortModeRecur = "upcoming";
let sortModeOnetime = "upcoming";
document.getElementById("p-end").value = toISO(projectionEnd);
document.getElementById("p-end").max = toISO(maxEnd());
// The balance date must never be in the future. The max limit makes
// the date picker grey out future days. It is set in JS, not HTML,
// because a static value would go stale each day.
document.getElementById("s-date").max = toISO(today());
// The default range equals the 6-month preset, so mark it active.
const sixMonthBtn = document.querySelector(".preset[data-months='6']");
if (sixMonthBtn) sixMonthBtn.classList.add("active");

function uid() {
  return (crypto.randomUUID && crypto.randomUUID()) ||
    "id-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}

// ---------- rendering ----------

function renderEntries() {
  const lr = document.getElementById("list-recur");
  lr.innerHTML = "";
  const lf = document.getElementById("list-recur-finished");
  lf.innerHTML = "";
  const finBox = document.getElementById("past-recurring");
  let finCount = 0;
  for (const r of sortRecurring(doc.recurring, sortModeRecur,
    rule => nextOccurrence(rule, today()))) {
    const li = document.createElement("li");
    li.dataset.kind = "recurring";
    li.dataset.id = r.id;
    // Next charge date replaces the old "from <start date>" display.
    const next = nextOccurrence(r, today());
    const nextTxt = next ? toISO(next) : "no upcoming date";
    // End info: count-limited rules show how many charges are left;
    // until-limited rules show the last date; ended rules say so.
    let endTxt = "";
    if (r.ends === "count") {
      const fired = firedCount(r, today());
      const left = Math.max(0, r.count - fired);
      endTxt = left === 0 ? ", ended" : ", " + left + " left";
    } else if (r.ends === "until" && r.endDate) {
      endTxt = next ? ", until " + r.endDate : ", ended " + r.endDate;
    }
    li.innerHTML =
      "<span>" + esc(r.label) + " <span class='meta'>(" + (STEP[r.frequency] ? STEP[r.frequency].label : r.frequency) +
      ", next " + nextTxt + endTxt + ")</span></span>" +
      "<span><span class='amount " + r.sign + "'>" + (r.sign === "debit" ? "-" : "+") +
      formatCents(r.amount) + "</span> " +
      "<button class='edit chev' data-kind='recurring' data-id='" + r.id + "' title='Edit' aria-expanded='false'>&#9656;</button></span>";
    // Finished rules (no next occurrence) move into the collapsed
    // section, like past one-time entries. They still open the same
    // editor, sort the same way, and count in the projection.
    if (!next) {
      lf.appendChild(li);
      finCount++;
    } else {
      lr.appendChild(li);
    }
  }
  // Hide the whole section when nothing has finished. The open or
  // closed state of <details> is kept by the browser between renders.
  finBox.hidden = finCount === 0;
  document.getElementById("past-recur-count").textContent = String(finCount);

  const lo = document.getElementById("list-onetime");
  lo.innerHTML = "";
  const lp = document.getElementById("list-onetime-past");
  lp.innerHTML = "";
  const pastBox = document.getElementById("past-onetime");
  // One-time entries dated before today go into a collapsed section
  // under the list. Today's entries stay in the main list.
  let pastCount = 0;
  for (const o of sortOnetime(doc.onetime, sortModeOnetime, today())) {
    const li = document.createElement("li");
    li.dataset.kind = "onetime";
    li.dataset.id = o.id;
    li.innerHTML =
      "<span>" + esc(o.label) + " <span class='meta'>(" + o.date + ")</span></span>" +
      "<span><span class='amount " + o.sign + "'>" + (o.sign === "debit" ? "-" : "+") +
      formatCents(o.amount) + "</span> " +
      "<button class='edit chev' data-kind='onetime' data-id='" + o.id + "' title='Edit' aria-expanded='false'>&#9656;</button></span>";
    // Past entries hide inside the collapsible section by default;
    // they still open the same editor, sort the same way, and count
    // in the projection. Today's entries never count as past.
    if (o.date < toISO(today())) {
      lp.appendChild(li);
      pastCount++;
    } else {
      lo.appendChild(li);
    }
  }
  // Hide the whole section when nothing is in the past. The open or
  // closed state of <details> is kept by the browser between renders.
  pastBox.hidden = pastCount === 0;
  document.getElementById("past-count").textContent = String(pastCount);

  // If a row's editor was open before the re-render, re-expand it
  // under the same item so editing survives sorting and deletion.
  if (trayState.open && trayState.id) reopenEditor();
}

function renderDue(events) {
  const ul = document.getElementById("list-due");
  ul.innerHTML = "";
  const start = today();
  const end = addDays(start, 7);
  const due = events.filter(e => e.date >= start && e.date <= end);
  if (due.length === 0) {
    ul.innerHTML = "<li class='meta'>Nothing due this week.</li>";
    return;
  }
  for (const e of due) {
    const li = document.createElement("li");
    li.innerHTML =
      "<span>" + esc(e.label) + " <span class='meta'>(" + toISO(e.date) + ")</span></span>" +
      "<span class='amount " + (e.cents < 0 ? "debit" : "credit") + "'>" +
      (e.cents < 0 ? "-" : "+") + formatCents(Math.abs(e.cents)) + "</span>";
    ul.appendChild(li);
  }
}

function render() {
  saveDoc(doc);
  const end = projectionEnd;
  const events = buildEvents(doc, end);
  const fullTimeline = buildTimeline(doc, events);
  // Draw from today, not from the balance date. Points before today
  // only serve to apply past entries; they must not stretch the chart.
  const timeline = timelineFrom(fullTimeline, today());

  // Expected balance today: with a past balance date, all entries up
  // to now are already applied in the clipped timeline's first point.
  document.getElementById("bal-now").textContent = formatCents(timeline[0].cents);

  const stats = computeStats(timeline);
  const rangeTxt = " (to " + projectionEnd.toLocaleDateString(undefined,
    { month: "short", day: "numeric", year: "numeric" }) + ")";
  document.getElementById("lbl-max").textContent = "Highest" + rangeTxt;
  document.getElementById("lbl-min").textContent = "Lowest" + rangeTxt;
  document.getElementById("bal-max").textContent =
    isFinite(stats.max.cents) ? formatCents(stats.max.cents) : "-";
  document.getElementById("bal-min").textContent =
    isFinite(stats.min.cents) ? formatCents(stats.min.cents) : "-";

  // Settings: show the stored starting balance and its date in the
  // inputs, so the user sees the current values and not empty boxes.
  // Skip the update while a field has focus, or the value the user
  // types would be replaced as they type.
  const startInput = document.getElementById("s-amount");
  if (document.activeElement !== startInput) {
    startInput.value = (doc.startingBalance / 100).toFixed(2);
  }
  const dateInput = document.getElementById("s-date");
  if (document.activeElement !== dateInput) {
    dateInput.value = doc.startingBalanceDate || "";
  }

  renderEntries();
  renderDue(events);
  drawChart(timeline, events);
  syncSetButton();
  // Small version footer on the Settings pane; display only.
  renderVersion();
}

// Enable "Set" only when the form holds a change that needs saving:
// a balance or date that differs from the stored values. Inputs that
// are not valid yet (empty date, non-number amount) keep the button
// disabled; the submit handler still gives the reason in a toast.
function syncSetButton() {
  const btn = document.getElementById("btn-set-start");
  if (!btn) return;
  const amountInput = document.getElementById("s-amount");
  const dateInput = document.getElementById("s-date");
  const amount = Math.round(parseFloat(amountInput.value) * 100);
  const changed =
    isFinite(amount) && amountInput.value !== "" &&
    dateInput.value &&
    (amount !== doc.startingBalance ||
      dateInput.value !== doc.startingBalanceDate);
  btn.disabled = !changed;
}

for (const id of ["s-amount", "s-date"]) {
  document.getElementById(id).addEventListener("input", syncSetButton);
}

// ---------- forms ----------

document.getElementById("form-start").addEventListener("submit", e => {
  e.preventDefault();
  const amount = Math.round(parseFloat(document.getElementById("s-amount").value) * 100);
  const dateStr = document.getElementById("s-date").value;
  if (!isFinite(amount)) {
    toaster.show("Enter a balance.", "warn");
    return;
  }
  const picked = parseDate(dateStr);
  if (!picked) {
    toaster.show("Enter the date the balance was true.", "warn");
    return;
  }
  // The balance states a fact about a day that has happened. Future
  // dates are not knowable and would push events out of the window.
  if (picked > today()) {
    toaster.show("The balance date cannot be in the future.", "warn");
    return;
  }
  doc.startingBalance = amount;
  doc.startingBalanceDate = dateStr;
  render();
});

// Sync the starting balance with what the projection expects today.

// Sync the starting balance with what the projection expects today.
// Useful after real-world drift: this recenters the model so future
// entries project from the current expected figure.
document.getElementById("btn-sync-balance").addEventListener("click", () => {
  const events = buildEvents(doc, projectionEnd);
  const fullTimeline = buildTimeline(doc, events);
  const timeline = timelineFrom(fullTimeline, today());
  // The balance is true at the start of its day. Events dated today
  // still apply after a sync, so subtract them now. Otherwise the
  // same entry would count twice: once here, once in the projection.
  const dayEvents = events.filter(e => e.date.getTime() === today().getTime());
  const todayDelta = dayEvents.reduce((sum, e) => sum + e.cents, 0);
  // Keep the old anchor so the Undo button can put it back. After
  // render() re-saves, these values cannot come back on their own.
  const prevBalance = doc.startingBalance;
  const prevDate = doc.startingBalanceDate;
  doc.startingBalance = timeline[0].cents - todayDelta;
  doc.startingBalanceDate = toISO(today());
  render();
  toaster.showUndo("Starting balance set to today's expected balance.",
    () => {
      doc.startingBalance = prevBalance;
      doc.startingBalanceDate = prevDate;
      render();
    });
});

document.getElementById("form-recur").addEventListener("submit", e => {
  e.preventDefault();
  const ends = document.getElementById("r-ends").value;
  // Validation per end mode: a count needs a positive whole number; an
  // until date is inclusive, so it only needs to be a valid date.
  let count = null;
  let until = null;
  if (ends === "count") {
    count = parseInt(document.getElementById("r-count").value, 10);
    if (!Number.isInteger(count) || count < 1) {
      toaster.show("Enter the number of transactions (1 or more).", "warn");
      return;
    }
  } else if (ends === "until") {
    until = document.getElementById("r-until").value;
    const picked = parseDate(until);
    if (!picked) {
      toaster.show("Enter the date of the last transaction.", "warn");
      return;
    }
    const start = parseDate(document.getElementById("r-start").value);
    if (picked < start) {
      toaster.show("The last transaction date cannot be before the start date.", "warn");
      return;
    }
  }
  doc.recurring.push({
    id: uid(),
    label: document.getElementById("r-label").value.trim(),
    sign: document.getElementById("r-sign").value,
    amount: Math.round(parseFloat(document.getElementById("r-amount").value) * 100),
    frequency: document.getElementById("r-freq").value,
    startDate: document.getElementById("r-start").value,
    ends: ends,
    count: ends === "count" ? count : undefined,
    endDate: ends === "until" ? until : undefined
  });
  e.target.reset();
  hideDurationExtras();
  activateTab("overview");
  render();
});

// Show only the extra field that matches the chosen end mode in the
// add form; hide both when the mode is "never".
function hideDurationExtras() {
  document.getElementById("field-r-count").hidden = true;
  document.getElementById("field-r-until").hidden = true;
}
document.getElementById("r-ends").addEventListener("change", () => {
  const ends = document.getElementById("r-ends").value;
  document.getElementById("field-r-count").hidden = ends !== "count";
  document.getElementById("field-r-until").hidden = ends !== "until";
});

document.getElementById("form-onetime").addEventListener("submit", e => {
  e.preventDefault();
  doc.onetime.push({
    id: uid(),
    label: document.getElementById("o-label").value.trim(),
    sign: document.getElementById("o-sign").value,
    amount: Math.round(parseFloat(document.getElementById("o-amount").value) * 100),
    date: document.getElementById("o-date").value
  });
  e.target.reset();
  activateTab("overview");
  render();
});


// Row clicks: the whole row opens/closes the inline editor, not only
// the chevron. The chevron stays as a visual hint of what happens.
// Clicks inside the open tray itself (fields, Save, Delete, close)
// must not toggle the editor, so the tray is excluded.
document.body.addEventListener("click", e => {
  if (e.target.closest("#edit-tray")) return;
  const row = e.target.closest("li[data-kind]");
  if (!row) return;
  // Clicking the row that is already open closes the editor and
  // discards any unsaved changes.
  if (trayState.open && trayState.kind === row.dataset.kind &&
      trayState.id === row.dataset.id) {
    closeEditTray();
  } else {
    openEditTray(row.dataset.kind, row.dataset.id);
  }
});

// ---------- edit tray ----------

// Which item the inline editor is editing: kind is "recurring" or
// "onetime". The tray is a <li> built once and moved under whichever
// row is being edited, so it gets that row's full width.
const trayState = { open: false, kind: null, id: null };

const tray = buildTrayElement();

function buildTrayElement() {
  const li = document.createElement("li");
  li.id = "edit-tray";
  li.className = "tray";
  li.hidden = true;
  li.innerHTML =
    "<button type='button' class='secondary tray-close' id='btn-close-tray' title='Close'>&times;</button>" +
    "<form id='form-edit'>" +    "<div class='field'><label>Description</label><input id='e-label' required placeholder='Rent'></div>" +
    "<div class='field'><label>Type</label>" +
    "<select id='e-sign'><option value='debit'>Debit</option><option value='credit'>Credit</option></select></div>" +
    "<div class='field'><label>Amount (major units)</label><input id='e-amount' type='number' step='0.01' min='0.01' required></div>" +
    "<div class='field'><label>Frequency</label>" +
    "<select id='e-freq'>" +
    "<option value='weekly'>Every week</option>" +
    "<option value='biweekly'>Every other week</option>" +
    "<option value='monthly'>Every month</option>" +
    "<option value='bimonthly'>Every 2 months</option>" +
    "<option value='quarterly'>Every 3 months</option>" +
    "<option value='semiannual'>Every 6 months</option>" +
    "<option value='yearly'>Every year</option>" +
    "</select></div>" +
    "<div class='field'><label id='e-date-label'>Start date</label><input id='e-date' type='date' required></div>" +
    "<div class='field' id='e-ends-field'><label>Ends</label>" +
    "<select id='e-ends'>" +
    "<option value='never'>Never</option>" +
    "<option value='count'>After a number of transactions</option>" +
    "<option value='until'>On a date</option>" +
    "</select></div>" +
    "<div class='field' id='e-count-field' hidden><label>Number of transactions</label>" +
    "<input id='e-count' type='number' min='1' step='1'></div>" +
    "<div class='field' id='e-until-field' hidden><label>Last transaction date</label>" +
    "<input id='e-until' type='date'></div>" +
    "<div class='field'><label>&nbsp;</label><button type='submit'>Save</button></div>" +
    "<div class='field'><label>&nbsp;</label>" +
    "<button type='button' class='danger' id='btn-delete-entry'>Delete</button></div>" +
    "<div class='field' id='e-cancel-field'><label>&nbsp;</label>" +
    "<button type='button' class='secondary' id='btn-cancel-entry'>Cancel</button></div>" +
    "</form>";

  li.querySelector("#form-edit").addEventListener("submit", e => {
    e.preventDefault();
    if (!trayState.open) return;
    const item = findItem(trayState.kind, trayState.id);
    if (!item) { closeEditTray(); return; }
    const amount = Math.round(parseFloat(li.querySelector("#e-amount").value) * 100);
    if (!isFinite(amount) || amount <= 0) {
      toaster.show("Enter an amount greater than zero.", "warn");
      return;
    }
    item.label = li.querySelector("#e-label").value.trim();
    item.sign = li.querySelector("#e-sign").value;
    item.amount = amount;
    if (trayState.kind === "recurring") {
      item.frequency = li.querySelector("#e-freq").value;
      item.startDate = li.querySelector("#e-date").value;
      const ends = li.querySelector("#e-ends").value;
      if (ends === "count") {
        const n = parseInt(li.querySelector("#e-count").value, 10);
        if (!Number.isInteger(n) || n < 1) {
          toaster.show("Enter the number of transactions (1 or more).", "warn");
          return;
        }
        item.ends = "count";
        item.count = n;
        delete item.endDate;
      } else if (ends === "until") {
        const until = li.querySelector("#e-until").value;
        const picked = parseDate(until);
        if (!picked) {
          toaster.show("Enter the date of the last transaction.", "warn");
          return;
        }
        if (picked < parseDate(item.startDate)) {
          toaster.show("The last transaction date cannot be before the start date.", "warn");
          return;
        }
        item.ends = "until";
        item.endDate = until;
        delete item.count;
      } else {
        item.ends = "never";
        delete item.count;
        delete item.endDate;
      }
    } else {
      item.date = li.querySelector("#e-date").value;
    }
    closeEditTray();
    render();
    toaster.show("Changes saved.", "info");
  });

// Delete: remove the item the tray is editing, then re-render.
  li.querySelector("#btn-delete-entry").addEventListener("click", () => {
    if (!trayState.open) return;
    const kind = trayState.kind;
    const id = trayState.id;
    if (!kind || !id) return;
    // Keep a copy so Undo can put the entry back exactly as it was.
    const removed = findItem(kind, id);
    if (!removed) return;
    doc[kind] = doc[kind].filter(item => item.id !== id);
    closeEditTray();
    render();
    toaster.showUndo("Entry deleted.",
      () => {
        doc[kind].push(removed);
        render();
      },
      8000);
  });

// Cancel: stop the recurring rule as of today. The rule stays in the
// document with an inclusive end date of today, so past occurrences
// stay counted in the projection; only future ones stop. Undo puts
// the previous end settings back exactly.
  li.querySelector("#btn-cancel-entry").addEventListener("click", () => {
    if (!trayState.open || trayState.kind !== "recurring") return;
    const item = findItem("recurring", trayState.id);
    if (!item) return;
    // Copy of the previous end settings so Undo can restore them.
    const prev = {};
    for (const k of ["ends", "count", "endDate"]) {
      if (item[k] !== undefined) prev[k] = item[k];
    }
    item.ends = "until";
    item.endDate = toISO(today());
    delete item.count;
    closeEditTray();
    render();
    toaster.showUndo("Recurring entry stopped. Charges up to today stay applied.",
      () => {
        delete item.ends;
        delete item.count;
        delete item.endDate;
        Object.assign(item, prev);
        render();
      },
      8000);
  });

  li.querySelector("#btn-close-tray").addEventListener("click", closeEditTray);
  // Show only the extra field that matches the chosen end mode while
  // editing a recurring rule.
  li.querySelector("#e-ends").addEventListener("change", () => {
    const ends = li.querySelector("#e-ends").value;
    li.querySelector("#e-count-field").hidden = ends !== "count";
    li.querySelector("#e-until-field").hidden = ends !== "until";
  });
  return li;
}

function findItem(kind, id) {
  return doc[kind].find(item => item.id === id);
}

function listEl(kind) {
  return document.getElementById(kind === "recurring" ? "list-recur" : "list-onetime");
}

// Move the tray into the list, right below the row being edited.
function placeTrayAfterRow(row) {
  row.after(tray);
  tray.hidden = false;
}

// Find the <li> row of trayState.id in its list, or null if missing.
// Past one-time rows live in a second list (#list-onetime-past), so
// the search must span both lists; data-id values are unique.
function findRow() {
  return document
    .querySelector("button.edit[data-kind='" + trayState.kind +
      "'][data-id='" + trayState.id + "']")
    ?.closest("li") || null;
}

// Re-attach the tray after a re-render. Hides itself when the item
// no longer exists. Field values are not reloaded: the tray keeps
// what the user typed through sort toggles and deletions.
function reopenEditor() {
  const row = findRow();
  if (!row) { closeEditTray(); return; }
  placeTrayAfterRow(row);
}

// Expand the editor under the edited row. The frequency field is
// shown for recurring rules only; one-time entries edit a plain date.
// The tray must be attached to the DOM first: document.getElementById
// does not see detached elements, so fields are read via the tray.
function openEditTray(kind, id) {
  const item = findItem(kind, id);
  if (!item) return;
  trayState.open = true;
  trayState.kind = kind;
  trayState.id = id;

  // Past one-time rows live in a second list (#list-onetime-past),
  // so the row lookup spans the document; data-id is unique.
  const row = document
    .querySelector("button.edit[data-kind='" + kind + "'][data-id='" + id + "']")
    ?.closest("li");
  if (!row) { closeEditTray(); return; }
  row.after(tray);
  tray.hidden = false;

  const q = sel => tray.querySelector(sel);
  q("#e-label").value = item.label;
  q("#e-sign").value = item.sign;
  q("#e-amount").value = (item.amount / 100).toFixed(2);

  const isRecurring = kind === "recurring";
  q("#e-freq").closest(".field").hidden = !isRecurring;
  q("#e-ends-field").hidden = !isRecurring;
  // Cancel only makes sense for recurring rules; one-time entries
  // already have a single fixed date.
  q("#e-cancel-field").hidden = !isRecurring;
  q("#e-date-label").textContent = isRecurring ? "Start date" : "Date";
  if (isRecurring) {
    q("#e-freq").value = item.frequency;
    const ends = item.ends || "never"; // old rules had no end field
    q("#e-ends").value = ends;
    q("#e-count-field").hidden = ends !== "count";
    q("#e-until-field").hidden = ends !== "until";
    q("#e-count").value = item.ends === "count" ? String(item.count) : "";
    q("#e-until").value = item.ends === "until" ? (item.endDate || "") : "";
  } else {
    q("#e-count-field").hidden = true;
    q("#e-until-field").hidden = true;
  }
  q("#e-date").value = isRecurring ? item.startDate : item.date;

  q("#e-label").focus();
  syncChevrons();
}

// Toggle the chevron state on all rows: expanded and rotated on the
// open row, collapsed elsewhere. Called from open and close so the
// arrow always reflects reality.
function syncChevrons() {
  for (const btn of document.querySelectorAll("button.edit.chev")) {
    const isOpen = trayState.open && trayState.kind === btn.dataset.kind &&
      trayState.id === btn.dataset.id;
    btn.classList.toggle("open", isOpen);
    btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }
}

function closeEditTray() {
  trayState.open = false;
  trayState.kind = null;
  trayState.id = null;
  tray.hidden = true;
  syncChevrons();
}

// Close the editor when the user presses Escape.
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && trayState.open) closeEditTray();
});

// ---------- list sorting ----------

// Sort bars: clicking an option sets that list's mode, highlights it,
// and re-renders the list.
document.querySelectorAll(".sortbar").forEach(bar => {
  const list = bar.dataset.list; // "recurring" | "onetime"
  bar.addEventListener("click", e => {
    const btn = e.target.closest(".sortopt");
    if (!btn) return;
    if (list === "recurring") sortModeRecur = btn.dataset.sort;
    else sortModeOnetime = btn.dataset.sort;
    for (const b of bar.querySelectorAll(".sortopt")) {
      b.classList.toggle("active", b === btn);
    }
    renderEntries();
  });
});

// ---------- projection horizon ----------

document.getElementById("form-horizon").addEventListener("submit", e => {
  e.preventDefault();
  const picked = parseDate(document.getElementById("p-end").value);
  if (picked > today() && picked <= maxEnd()) {
    projectionEnd = picked;
    render();
  } else if (picked > maxEnd()) {
    toaster.show("Pick a date at most 5 years from today.", "warn");
  } else {
    toaster.show("Pick a date in the future.", "warn");
  }
});

// Preset horizons: end date = today + N days or N months (clamped like
// defaultEnd), then a normal render. Marks the clicked preset active
// until a custom date is applied.
function setHorizon(days, months) {
  const end = days
    ? addDays(today(), days)
    : addMonthsClamped(today(), months);
  projectionEnd = end;
  document.getElementById("p-end").value = toISO(end);
  markActivePreset(days, months);
  render();
}

function markActivePreset(days, months) {
  for (const btn of document.querySelectorAll(".preset")) {
    const active = days
      ? (btn.dataset.days && Number(btn.dataset.days) === days)
      : (btn.dataset.months && Number(btn.dataset.months) === months);
    btn.classList.toggle("active", Boolean(active));
  }
}

// Clear the active marker when a custom date is applied.
document.getElementById("form-horizon").addEventListener("input", () => {
  for (const btn of document.querySelectorAll(".preset")) {
    btn.classList.remove("active");
  }
});

for (const btn of document.querySelectorAll(".preset")) {
  btn.addEventListener("click", () => {
    if (btn.dataset.days) setHorizon(Number(btn.dataset.days), 0);
    else setHorizon(0, Number(btn.dataset.months));
  });
}

// ---------- export / import ----------

document.getElementById("btn-export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "fintrack-backup-" + toISO(today()) + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
});

document.getElementById("btn-import").addEventListener("click", () =>
  document.getElementById("file-import").click());

document.getElementById("file-import").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (parsed && parsed.version === 1 && Array.isArray(parsed.recurring) &&
          Array.isArray(parsed.onetime)) {
        // Backups made before the balance had a date carry no
        // startingBalanceDate. Their balance meant "now", so load it
        // with today's date, exactly like loadDoc does.
        if (!parsed.startingBalanceDate) {
          parsed.startingBalanceDate = toISO(today());
        }
        doc = parsed;
        render();
      } else {
        toaster.show("Not a valid FinTrack backup file.", "error");
      }
    } catch (err) {
      toaster.show("Could not read that file as JSON.", "error");
    }
  };
  reader.readAsText(file);
  e.target.value = "";
});

render();

// Register the service worker for offline use and home-screen
// install. From file:// it cannot work; ignore that case.
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
