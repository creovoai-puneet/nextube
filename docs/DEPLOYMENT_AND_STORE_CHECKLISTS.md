# NEXTUBE — Deployment & App Store Checklists

## 1. Local Quick Start
```bash
# Terminal 1 — Backend API (http://127.0.0.1:8787)
cd backend && npm run dev

# Terminal 2 — Web App (http://127.0.0.1:5173)
cd web && npm run dev
```

## 2. Web & API Production Publishing Checklist
- [ ] Copy `backend/.env.example` to your secure environment secrets (never commit `.env`).
- [ ] Set a strong random `JWT_SECRET` and `PAYMENT_WEBHOOK_SECRET`.
- [ ] Run one-time **Owner Super Admin** bootstrap immediately after deploy (locks endpoint permanently).
- [ ] Deploy `web/dist/` to Cloudflare Pages (free tier) or Vercel/Netlify.
- [ ] Attach Cloudflare D1 + R2 bindings in `backend/wrangler.toml` and deploy `src/worker.ts` (or deploy `src/server.ts` on Node 22 host).
- [ ] Obtain legal counsel review of all 10 v1.0.0 policy drafts before commercial launch.

## 3. Google Play Store Checklist (Android)
- [ ] Open `android/` in Android Studio Ladybug+ with internet access for Gradle sync.
- [ ] Generate and securely store a release upload keystore (never commit it).
- [ ] Set production `API_BASE_URL` (HTTPS) in `android/app/build.gradle.kts`.
- [ ] Build signed AAB: `./gradlew bundleRelease`.
- [ ] Upload `play-feature-graphic.svg` (export 1024×500 PNG) and store screenshots (export PNGs from `brand/`).
- [ ] Complete Play Console Data Safety, Content Rating, Privacy Policy URL, and account deletion link.

## 4. Apple App Store Checklist (iOS & iPad)
- [ ] On macOS with Xcode 16+, run `xcodegen generate` in `ios/`.
- [ ] Configure Apple Developer Team signing & Bundle ID `com.nextube.app`.
- [ ] Enable Sign in with Apple, Push Notifications (APNs), and StoreKit 2 In-App Purchases for digital subscriptions.
- [ ] Verify `PrivacyInfo.xcprivacy` accurately matches enabled SDKs.
- [ ] Archive, upload to TestFlight, test on iPhone & iPad layouts, then submit for App Review.
- [ ] Do not claim App Store publication until Apple approves the release.
