# NEXTUBE — Your Videos. Your World.

**Developed by Puneet.**  
Worldwide Video Sharing, Streaming and Creator Monetization Ecosystem built under the **Zero-Investment MVP Policy** (no paid APIs activated, no fabricated users/views/revenue/payouts).

## Monorepo Structure
- `brand/` — 21 original brand assets (6 generated raster images + 15 vector SVGs), mirrored to `web/public/brand/`.
- `database/` — `schema.sql` (28 relational tables), `firestore.rules`, and `firestore.indexes.json`.
- `backend/` — Node 22 + `node:sqlite` live REST API (`src/server.ts`) with chunked resumable upload & HTTP `206` Range streaming, Cloudflare Workers edge scaffold (`src/worker.ts`), and 8/8 integration tests (`tests/api.test.mjs`).
- `web/` — Responsive React + TypeScript + Vite web application (Dark/Light mode, EN/HI/ES toggle).
- `android/` — Native Kotlin + Jetpack Compose + Media3 ExoPlayer scaffold.
- `ios/` — Universal iPhone & iPad Swift + SwiftUI + AVKit + XcodeGen scaffold.
- `docs/` — Zero-investment cost report & deployment / Play Store / App Store checklists.

## Live Demo & Running Locally
- **GitHub Pages (Web UI preview):** `https://creovoai-puneet.github.io/nextube/` *(static frontend only; live backend API calls require running `backend/` or deploying `backend/src/worker.ts`)*.
- **Local full-stack:**
  ```bash
  # Terminal 1 — Backend API (http://127.0.0.1:8787)
  cd backend && npm run dev

  # Terminal 2 — Web App (http://127.0.0.1:5173)
  cd web && npm install && npm run dev
  ```
- **Tests:**
  ```bash
  cd backend && npm test
  cd web && npm run build
  ```

See [DEVELOPMENT_STATUS.md](./DEVELOPMENT_STATUS.md), [docs/COST_REPORT_ZERO_INVESTMENT.md](./docs/COST_REPORT_ZERO_INVESTMENT.md), and [docs/DEPLOYMENT_AND_STORE_CHECKLISTS.md](./docs/DEPLOYMENT_AND_STORE_CHECKLISTS.md) for complete status and checklists.
