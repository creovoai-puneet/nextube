# NEXTUBE — Zero-Investment Cost Report

**Policy:** No paid plans, APIs, domains, storage, or outbound messaging providers have been activated.

## Free-Tier MVP Stack & Limits
| Layer | Free-Tier Option | Approximate Free Limits | Paid Trigger |
|---|---|---|---|
| Web Hosting | Cloudflare Pages / Vercel Hobby | Generous static bandwidth | Commercial traffic / team seats |
| API Backend | Cloudflare Workers Free (or Node 22 VPS) | 100k requests/day | >100k req/day |
| Auth & Database | Firebase Spark Free / Cloudflare D1 | 50k reads, 20k writes/day (Firestore) | Blaze upgrade (never auto-enabled) |
| Video Storage | Cloudflare R2 Free Tier / Local Disk MVP | 10 GB storage, 1M Class A ops, zero egress fees on R2 | >10 GB stored |
| AI Assistant | Local heuristic fallback (active) | Unlimited (no external cost) | Optional LLM API key |
| Email / WhatsApp | Unconfigured (`awaiting_provider`) | 0 outbound until approved | Paid API / Business template billing |
| Payments | Unconfigured (`awaiting_provider`) | 0 live payouts | Gateway processing % fees |

## Estimated Video Storage & Bandwidth Scaling Notes
- **Note:** Unlimited free video storage/streaming does not exist.
- At ~150 MB per 10-minute 1080p MP4: 100 videos ≈ 15 GB storage.
- Using Cloudflare R2 avoids per-GB egress fees when you eventually move beyond 10 GB (standard R2 pricing applies above the free tier).
- Store accounts (one-time/annual) required before publishing native apps: Google Play Developer ($25 one-time) and Apple Developer Program ($99/year).
