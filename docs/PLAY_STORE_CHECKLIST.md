# NEXTUBE — Worldwide Publishing Checklist (Google Play + Free Stores)

## Live Worldwide Assets (Already Free & Live)
- **Web App (GitHub Pages — Free):** https://creovoai-puneet.github.io/nextube/
- **Backend API (Render — Free Tier):** https://nextube-api.onrender.com/api/health
- **Direct Public Android APK (GitHub Releases — Free):** https://github.com/creovoai-puneet/nextube/releases/tag/v1.0.0-android

---

## 1. Google Play Console (Signed Release `.aab`)

### Step A — Generate your Upload Keystore (run once on your PC, keep it private!)
```bash
keytool -genkey -v -keystore nextube-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias nextube
base64 -w0 nextube-upload.jks > nextube-upload.jks.b64
```
*(Never commit `.jks` or `.b64` files to GitHub.)*

### Step B — Add 4 GitHub Secrets
Go to **GitHub Repo → Settings → Secrets and variables → Actions → New repository secret**:
- `ANDROID_KEYSTORE_BASE64` — contents of `nextube-upload.jks.b64`
- `ANDROID_KEYSTORE_PASSWORD` — keystore password
- `ANDROID_KEY_ALIAS` — `nextube`
- `ANDROID_KEY_PASSWORD` — key password

### Step C — Build the signed `.aab`
1. Go to **GitHub → Actions → Build Google Play Release AAB → Run workflow**.
2. Download artifact **`nextube-play-store-release-aab`** (`app-release.aab`).

### Step D — Upload to Google Play Console
- **Console:** https://play.google.com/console
- **App Name:** `NEXTUBE`
- **Package ID:** `com.nextube.app`
- **Version:** `1.0.0` (versionCode `1`)
- **Live Website / Privacy Policy URL:** https://creovoai-puneet.github.io/nextube/ *(open Legal Policies tab)*
- Upload `app-release.aab` to **Closed Testing** or **Production**, complete Store Listing, Content Rating, and Data Safety, then submit for review.

---

## 2. Free Worldwide Android Distribution Channels (Upload `nextube-v1.0.0.apk`)
Download the free APK from https://github.com/creovoai-puneet/nextube/releases/tag/v1.0.0-android and submit it directly (all free):
1. **GitHub Releases (Already Automated):** Every push to `android/` publishes `nextube-v1.0.0.apk` publicly with zero login required.
2. **Amazon Appstore (Free Developer Account):** https://developer.amazon.com/apps-and-games
3. **Samsung Galaxy Store (Free Developer Account):** https://seller.samsungapps.com/
4. **APKPure Developer Portal (Free):** https://developer.apkpure.com/
5. **Uptodown Developer Console (Free):** https://en.uptodown.com/developers
6. **Direct Share Link:** Share the GitHub Release URL on WhatsApp, Telegram, Instagram bio, and YouTube description.
