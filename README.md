# TideLine

**100% local-first cash-flow forecast and What-If financial simulator — backed by in-browser SQLite-WASM, zero cloud accounts, and zero external requests.**

TideLine runs entirely inside your browser. Import bank activity by dropping a **PDF bank statement**, copy-pasting from your bank portal, or uploading a CSV/OFX file, model real-life What-If decisions across 90, 180, or 365 days, see your exact **Safe-to-Spend Today** number, compare saved plans side-by-side, and keep every byte of financial data strictly on your device.

---

## Feature Highlights

- **100% Local SQLite-WASM + OPFS** — Powered by `sql.js` WebAssembly with Origin Private File System (OPFS) persistence and automatic IndexedDB fallback. Zero Plaid, zero cloud sync, zero telemetry, zero external network requests.
- **60-Second Quick Setup & Flexible Bank Import** — Start immediately via a guided Quick Setup wizard, **Copy-Paste directly from bank portals**, or import **CSV / OFX / QFX** statements with automatic merchant normalization, duplicate fingerprinting, recurring bill detection, and subscription price-hike alerts.
- **100% Local PDF Bank Statement Parsing** — Drop digital bank statement PDFs directly in the browser with **zero server uploads**. Powered by lazy-loaded `pdfjs-dist` with a local same-origin Web Worker (`/pdf.worker.min.mjs`), featuring layout-aware 2D column reconstruction, Deposits vs. Withdrawals section detection, statement-year resolution, ending balance detection, and password-protected PDF support.
- **Safe-to-Spend Today & Weekly Living Spend** — Highlights the exact maximum one-time amount you can spend today without dipping below your safety buffer over the entire forecast horizon, alongside a smooth Weekly Living Spend burn slider and 1-click auto-estimator from historical transactions.
- **"Can I Afford This?" Checker** — Enter any purchase amount and optional target date to get an instant safe/tight/crunch verdict, exact shortfall or buffer cushion, the **earliest safe purchase date**, and 1-click conversion into a What-If scenario card.
- **Multi-Account Overview & Emergency Runway** — Track Checking, High-Yield Savings (with projected annual APY interest), and Credit Cards (APR, utilization, due day) alongside net liquid cash, spending-by-category breakdown, and emergency runway in months.
- **Curve + Monthly Calendar Views** — Toggle between the interactive daily cash-flow projection curve (hover/pinned day inspector, baseline vs. scenario delta, bill-shift overrides) and a 6-week Monthly Calendar grid showing daily inflows, outflows, and crunch days.
- **Actionable Smart Nudges** — Deterministic local rules engine surfaces 1-click fixes: optimal bill-date shifts to clear cash crunches, savings bridge transfers, annualized subscription price-hike creep, and high-APR debt payoff savings.
- **Compare Saved Plans ("Plan A vs. Plan B")** — Snapshot active What-If toggles, amount overrides, and weekly living spend into named plans, overlay multiple curves on the forecast chart simultaneously, and compare Safe-to-Spend, Projected Low, Crunch Days, and End Balance side-by-side.
- **5-Second Balance Check-In & `.ics` Calendar Reminders** — Reconcile your actual checking balance against today's expected forecast with a live ahead/behind variance pill, and export upcoming bills and cash-crunch alerts as a standard RFC-5545 `.ics` calendar file with `VALARM` reminders.
- **Offline PWA, Privacy-Safe Share Card & `⌘K` Command Palette** — Installable standalone desktop/mobile Progressive Web App (`public/sw.js` + `public/manifest.webmanifest`) that works fully offline, generates local redacted PNG summary cards for sharing, and offers instant keyboard navigation via `⌘K` / `Ctrl+K`.

---

## Privacy & Cryptography

TideLine is engineered for verifiable, zero-exfiltration privacy:

| Layer | Implementation |
| --- | --- |
| **Database** | In-browser SQLite via WebAssembly (`sql.js` + `/sql-wasm.wasm`) |
| **Persistence** | Origin Private File System (**OPFS**) primary store with automatic **IndexedDB** fallback |
| **Encrypted Backups (`.tideline.enc`)** | Native Web Crypto API (`crypto.subtle`) — **PBKDF2-SHA256** (`210,000` iterations, random 16-byte salt) + **AES-256-GCM** (random 12-byte IV, 128-bit auth tag) |
| **Network Isolation** | **0 external network requests** — enforced at runtime and via strict CSP (`default-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) |
| **Offline Service Worker** | Same-origin `GET`-only cache (`tideline-cache-v2`) precaching the app shell, icons, manifest, and `/sql-wasm.wasm`, plus cache-on-first-use for `/pdf.worker.min.mjs` and `/assets/*`; bypasses Vite dev/HMR paths |

Backup files use a versioned JSON envelope (`version: 1`, `app: "tideline"`, `kdf: "PBKDF2-SHA256"`) validated strictly before restoring state, with backwards compatibility across additive schema upgrades.

---

## Architecture

```text
tideline/
├── public/
│   ├── _headers                 # Cloudflare Pages / Netlify security & PWA cache headers
│   ├── manifest.webmanifest     # Standalone PWA manifest (any + maskable icons)
│   ├── sw.js                    # Offline service worker (Cache-First WASM/PDF worker/assets, Network-First shell)
│   ├── sql-wasm.wasm            # SQLite WebAssembly binary (copied automatically on postinstall)
│   ├── pdf.worker.min.mjs       # Local pdfjs-dist Web Worker (copied automatically on postinstall; cached on first use)
│   └── icon.{svg,192.png,512.png}
├── src/
│   ├── ingest/                  # Local 2D PDF statement parser (lazy pdfjs-dist), copy-paste bank parser,
│   │                            # CSV/OFX parsers, merchant cleaner, dedupe fingerprints
│   ├── engine/                  # Pure deterministic projection, recurring/hike detection, affordability,
│   │                            # variable spend estimator, saved plan comparison, insights/nudges,
│   │                            # monthly calendar grid, debt payoff, and RFC-5545 .ics export
│   ├── storage/                 # SQLite-WASM schema & store, OPFS -> IndexedDB persistence, AES-256-GCM backups
│   ├── pwa/                     # Production service worker registration & usePwaStatus() install/offline hook
│   ├── state/                   # Central React state hook (useTideLine) & currency/date formatters
│   ├── components/              # Responsive Mercury/Copilot-inspired UI (Header, KpiStrip, AffordabilityBar,
│   │                            # PlanCompareBar, TimelineChart, Calendar & Insights views, WhatIfPanel,
│   │                            # QuickSetupModal, ImportModal, ReconcileModal, BackupModal, etc.)
│   ├── data/                    # Built-in sample personas for instant exploration
│   └── types/                   # Shared domain models & module contracts
├── tests/                       # Vitest unit suites across ingest, engine, and storage
├── vercel.json                  # Vercel security headers, PWA cache rules & SPA rewrites
└── vite.config.ts               # Vite + React 19 + Tailwind CSS v4 + Vitest config
```

---

## Quickstart

Requires **Node.js 20+** and **npm**.

```bash
# 1. Install dependencies (postinstall automatically copies sql-wasm.wasm and pdf.worker.min.mjs into public/)
npm install

# 2. Start local dev server (HMR enabled; service worker safely skipped in dev mode)
npm run dev

# 3. Run unit tests (ingest, engine, storage, sample personas)
npm test

# 4. Type-check and build production bundle into dist/
npm run build

# 5. Preview the production PWA locally
npm run preview
```

---

## Zero-Backend Static Deployment

TideLine builds into a self-contained static `dist/` directory with **no server runtime, no database host, and no environment variables**.

- **Cloudflare Pages**
  - Build command: `npm run build`
  - Build output directory: `dist`
  - `public/_headers` is copied automatically to `dist/_headers` to enforce the strict local-first CSP and PWA cache headers.
- **Vercel**
  - Connect the repo or run `npx vercel --prod`.
  - `vercel.json` configures the Vite build (`dist`), matching strict CSP + security headers, optimal cache rules for `/sw.js`, `/manifest.webmanifest`, `/assets/*`, `/sql-wasm.wasm`, and `/pdf.worker.min.mjs`, and SPA rewrites.
- **Netlify**
  - Build command: `npm run build`
  - Publish directory: `dist`
  - `public/_headers` is applied automatically by Netlify from `dist/_headers`.
