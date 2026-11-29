"use strict";

// Tab navigation: one visible pane at a time. All panes stay in the
// DOM, so forms and lists keep their state while hidden and app.js
// keeps working without change.

export function initTabs() {
  const nav = document.getElementById("tabs");

  function activate(name) {
    for (const btn of nav.querySelectorAll(".tab")) {
      const on = btn.dataset.tab === name;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    }
    for (const pane of document.querySelectorAll(".pane")) {
      pane.hidden = pane.dataset.pane !== name;
    }
  }

  nav.addEventListener("click", e => {
    const btn = e.target.closest(".tab");
    if (btn) activate(btn.dataset.tab);
  });

  return { activate };
}
