"use strict";

// Single source of truth for the app version. Keep it in step with
// package.json and the CACHE key in sw.js on every release.
export const APP_VERSION = "0.2.0";

// Write the version into the small Settings footer line. Display
// only; nothing is stored or tracked.
export function renderVersion() {
  const label = document.getElementById("app-version");
  if (!label) return;
  label.textContent = "FinTrack v" + APP_VERSION;
}
