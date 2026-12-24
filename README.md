# Personal Finance Tracker

A private, offline Windows desktop app for tracking your investments. Update an Excel-like sheet once or twice a month, save a snapshot, and see how your portfolio is doing.

**This repository contains no financial data.** The app starts empty, asks for your name and an optional password, and keeps everything you enter on your own computer.

## Install & run

You need Windows 10 or 11, [Node 20+](https://nodejs.org), [Rust](https://rustup.rs) and the [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).

```bash
npm install
npm run app:build
```

Then run the installer from `src-tauri/target/release/bundle/nsis/`. The app installs per user to `%LOCALAPPDATA%\Programs\finance_tracker` and is kept separate from your data. Uninstalling never removes the database.

## Where your data lives

```
%LOCALAPPDATA%\finance_tracker\
    finance_tracker.db      SQLite database (all snapshots, investments, ledger)
    settings.json       Preferences (theme, Liquid Glass, backup retention…)
    backups\            Automatic + manual backups (finance_tracker_<date>_<time>_<auto|manual>_<reason>.db)
    exports\            XLSX / CSV / PDF reports
```

Nothing is ever stored in the installation folder or in browser storage. No telemetry, no uploads.

`profile.json` in the same folder holds the greeting name and, if set, an Argon2id hash of the password.

**One user per install.** On first launch the app asks for a name and whether to protect it with a password. While locked, the Rust backend refuses every command that touches financial data. The database file itself is not encrypted, so someone with access to your Windows account could still copy it. There is no password recovery yet.

## Development

```bash
npm install                 # needs Node 20+
npm run dev                 # browser preview at http://127.0.0.1:1420 (in-memory data only)
npm run app:dev             # desktop app with hot reload (needs Rust + MSVC Build Tools)
npm test                    # TypeScript test suite (finance engine, import/export, database)
cd src-tauri && cargo test  # Rust storage tests (backups, restore, atomic writes)
npm run app:build           # finance_tracker.exe + MSI + NSIS installer
npm run seed -- "C:\path\tracker.xlsx"   # create the database from a tracker workbook (refuses if one exists)
```

## Architecture

- **Tauri 2** shell (Rust) — window, SQLite via `rusqlite` (bundled), backups (`VACUUM INTO`), validated restore with automatic rollback, settings and export files. All in `src-tauri/src/store.rs`.
- **React 18 + TypeScript + Tailwind**, shadcn-style components on Radix, **Framer Motion**, **Lucide**, **Apache ECharts**, **TanStack Table**, **ExcelJS**, **jsPDF**.
- **Liquid Glass** — live refraction built with SVG displacement maps and `backdrop-filter`. See below.
- **Financial engine** — pure TypeScript in `src/lib/finance/`, unit-tested independently of the UI.

## How figures are calculated

- **Totals** include a holding only when it has both an INR invested amount and an INR current value on that date.
- **Profit** = current − invested. **Absolute return** = profit ÷ invested.
- **Contributions vs. performance.** Snapshots record cumulative invested amounts, so new money in a period is inferred as the change in invested amount (a decrease is treated as a withdrawal). Market gain = change in value − net contributions.
- **Time-weighted return** — Modified Dietz per snapshot period (contributions assumed mid-period unless dated ledger transactions exist), chained geometrically. Only annualised once there is a year of history.
- **Monthly performance** — each snapshot period is attributed to the month it ends in; several periods in one month are chained.
- **XIRR** — Newton–Raphson from several starting points, bisection fallback, detection of multiple roots, 365-day year (matches Excel). Labelled:
  - **Exact** — from the optional transaction ledger, when it reconciles with the recorded invested amount.
  - **Estimated** — from snapshots: the value at the first snapshot is the starting investment and contributions are placed mid-way between snapshots (or from an estimated start date you enter).
  - **Unavailable** — fewer than 90 days of history, or no INR valuation.

## Importing an existing spreadsheet

The importer reads a sheet with a row of dates above `Invested | Amount` (or `Invested | Current Value`) column pairs and investment names on the left. It compares its totals with the sheet's own Total row and lists anything that doesn't match before saving.

- Values such as `100$` are kept in dollars, and `2.5g` in grams. They join rupee totals only once you enter a rate or a rupee value. No rates are invented.
- Missing or suspicious values are imported as recorded and listed under **History → Data checks**.
- Existing dates are never overwritten.

## Liquid Glass

- `src/components/glass/Lens.tsx` generates a rounded-lens displacement map for the element's exact size and applies it with `backdrop-filter: url(#…)`, so the real content behind the nav, toolbars, dialogs and slider thumb bends at the rim. WebView2 is Chromium, which supports this.
- `src/components/glass/Wallpaper.tsx` draws the moving backdrop and runs the single pointer tracker for highlights and card tilt. Animation pauses when the window loses focus.
- `src/components/AssetDrops.tsx` (draggable categories) and `src/components/TimeScrubber.tsx` (replay snapshots) are the Overview's interactive pieces. The drop simulation stops once it settles.
- Settings → Appearance turns the effects off or reduces motion. The Windows "Animation effects" setting is respected; the Windows "Transparency effects" setting is not, so use the in-app switch.

## Known limitations

- PDF exports show “Rs” instead of “₹” (jsPDF's built-in fonts have no rupee glyph). XLSX and CSV use ₹/plain numbers.
