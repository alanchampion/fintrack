# FinTrack

Local financial planning that runs in your browser. Project your
balance over time, see what is due this week, and plan around the
low points before they happen.

All data stays on your device. FinTrack sends nothing to any server,
has no accounts, and has no dependencies.

## Features

- **Dated starting balance** - enter your balance with the date it
  was true. Entries after that date keep the projection current;
  entries before it do not count twice
- **Projected balance** - a step chart of your expected balance for
  the next 2 weeks to 5 years, driven by your recurring items
- **Recurring entries** - weekly to yearly credits and debits, with
  end-of-month clamping (January 31 + 1 month is February 28)
- **One-time entries** - bills and income on single dates
- **Due this week** - a short list of everything due in the next 7 days
- **Highest and lowest** - the projected high and low balance over
  the chosen range, so you can see when cash runs short
- **Inline editing** - click any row to edit or delete it (with undo)
- **Offline use** - install it as an app; it works with no network
- **Local dark mode** - follows your system theme

## Getting started

No build step. Serve the folder and open it:

```sh
cd fintrack
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static file server works. A server (not `file://`) is needed for
the service worker, offline caching, and home-screen install.

### Install as an app

- **Android (Chrome):** menu - "Install app"
- **iOS (Safari):** Share - "Add to Home Screen"

## Tests

The logic modules (projection, sorting, storage, toasts, edit tray)
have a test suite that runs on Node.js with no packages to install:

```sh
cd fintrack
npm test
```

## Data and privacy

Data is saved in your browser's `localStorage` under the key
`fintrack.v1`. Use **Settings - Export JSON** for backups and
**Import JSON** to restore them. Clearing site data deletes your
entries, so export before you switch browsers or clear storage.

Backups made before balances carried a date load with today as the
balance date, so they behave exactly as they did before the update.

## License

[CC0 1.0](LICENSE) - public domain.
