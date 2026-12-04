# Venture Scout — VC Hiring Tracker

A personal, responsive tracker for venture-capital internships and early-career hiring signals, focused on India and global-remote roles. It polls public RSS/Atom feeds and can raise browser desktop notifications when a new matching item appears.

## Run locally

Requirements: Node.js 20.19+ (or 22.12+) and npm.

1. Install packages with `npm install`.
2. Start the dashboard and API together with `npm run dev`.
3. Open the Vite URL shown in the terminal (usually http://localhost:5173).
4. Allow browser notifications with the bell button if you want desktop alerts.

The development server starts the feed API on 127.0.0.1:8787 and proxies `/api` requests from Vite.

## What it monitors

Two Google News RSS searches are included out of the box: VC/venture-capital/investment internships mentioning India, and equivalent roles mentioning remote/global. Use **Add a source** to add up to eight public HTTPS RSS/Atom feeds (for example, Google Alerts RSS or a fund's public careers feed). Matching phrases and polling cadence are configurable in Settings. Feed URLs and preferences are stored in this browser's local storage.

The app checks feeds every 15–120 seconds (30 seconds by default). Browser notifications are delivered only while this page is open and the browser has granted notification permission. The upstream publisher controls when an item appears in RSS; frequent polling cannot make an unpublished job visible. LinkedIn and other social platforms may not expose public RSS feeds, and this app does not scrape private pages or guarantee coverage of every hiring post.

The API only accepts HTTPS feeds, checks that hostnames resolve to public addresses, validates redirects, and caps each parsed feed at 2 MB. It is intended for a single-user local tracker, not an internet-facing multi-tenant service.

## Production build

Run `npm run build`, then `npm run start`. The API server serves the generated `dist` app and API on `http://127.0.0.1:8787`.

## Quality checks

- `npm run build` — TypeScript project checks and production bundle.
- `npm run lint` — Oxlint.
