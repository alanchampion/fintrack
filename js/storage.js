"use strict";

// All app data lives in one versioned JSON document. Store rules, not
// computed balances; the projection derives balances from the rules.

import { toISO, today } from "./utils.js";

const STORAGE_KEY = "fintrack.v1";

export function emptyDoc() {
  return {
    version: 1,
    startingBalance: 0,
    startingBalanceDate: toISO(today()),
    recurring: [],
    onetime: []
  };
}

export function loadDoc() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyDoc();
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1) {
      // Older documents have no balance date. Their balance always
      // meant "now", so give them today's date as its date.
      if (!parsed.startingBalanceDate) {
        parsed.startingBalanceDate = toISO(today());
      }
      // A date in the future cannot hold a known balance (clock rolled
      // back, hand-edited data). Clamp it; the projection does the
      // same through balanceAnchor.
      if (parsed.startingBalanceDate > toISO(today())) {
        parsed.startingBalanceDate = toISO(today());
      }
      return parsed;
    }
  } catch (e) {
    // Bad data: start fresh rather than crash.
  }
  return emptyDoc();
}

export function saveDoc(doc) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
}
