# Mentra Review — PWA shell

GitHub Pages shell for triaging captures from the **Mentra Live** smart glasses.
Canonical UI lives here (github.io); the backend (`bik/mentra/server.py`, :8540,
loopback) serves **only** `/api/*` + a 302 here — no HTML on the backend (two HTML
files always drift).

- **Live:** https://bmhsolutions3711.github.io/mentra/
- **Backend:** Mentra core on the Mac, reached over **Tailscale Serve** (tailnet-only).
- **Install:** open the live URL in Chrome on Android → ⋮ → Install app. Must be a
  public origin (github.io) — Tailscale origins can't install.

## What it does (M15)
- Lists captures newest-first, filterable: **New** (raw/processed) · Promoted · Archived · All.
- Per capture: photo (lazy-loaded with the Bearer token as a blob), Claude Vision
  extraction, transcript, notes.
- Actions: **Promote** → Atlas memory + curation training pair · **File →** (BOL/POD →
  load folder, dash → mileage) · **Archive** (reversible via Restore).

## Config
First run asks for the backend URL (`https://<mac>.<tailnet>.ts.net:8540`) and an
optional token (only if `MENTRA_TOKEN` is set in `~/.config/bmh/.env` — the core runs
dev-open on the private tailnet by default). Stored in this device's localStorage.

## PWA standard
Inline bootstrap (auto-update + `#reset` nuke + `#cfg=` scan-to-connect) +
`sw.js` (network-first, never caches `/api/`). Bump `CACHE` in `sw.js` and the
`?v=` query on `style.css`/`app.js` on every shell change. Registered in
`bik/bik_connect.py` (scan-to-connect QR hub).
