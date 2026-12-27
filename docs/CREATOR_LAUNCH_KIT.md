# NEXTUBE Creator Launch Kit (YouTube & Instagram — Consent-Only)

Use these ready-to-paste templates to invite YouTube, Instagram, Shorts, and Reels creators voluntarily.  
**Zero-spam policy:** Do not scrape private contact info or send unsolicited bulk DMs/emails. Only message creators who opted in or via permitted business inquiry channels, and always honor `UNSUBSCRIBE`.

---

## 1. Live Website & Self-Invite Hub

- **Live Website:** `https://creovoai-puneet.github.io/nextube/`
- **Direct Self-Invite Form:** Open website → **Invite Creators** tab → **Creator Self-Invite (Opt-In Auto Queue)**
- **Referral Link Format:** `https://creovoai-puneet.github.io/nextube/?ref=NXT-YOURCODE`

---

## 2. YouTube Creator Invite (English)

**Subject:** Launch your channel on NEXTUBE (70/30 proposed ad share)

> Hey {CreatorName},  
> I'm inviting early creators to launch on **NEXTUBE** — an independent video & Shorts platform (proposed 70/30 ad revenue share & 80/20 memberships).  
> Join directly with my referral link: `https://creovoai-puneet.github.io/nextube/?ref=NXT-NEXTUBE`  
> Or request your own personal invite code in the **Invite Creators** tab.  
> Reply `UNSUBSCRIBE` anytime if you'd prefer not to hear from us.

---

## 3. Instagram / Reels Creator Invite (Hinglish / Hindi)

> Namaste {CreatorName}!  
> Apna Reels / Shorts aur video channel **NEXTUBE** par launch karein — proposed **70/30 ad share** aur **80/20 memberships**.  
> Direct join link: `https://creovoai-puneet.github.io/nextube/?ref=NXT-NEXTUBE`  
> Ya **Invite Creators** tab mein **Creator Self-Invite** form bhar ke apna personal `NXT-XXXXXX` invite code lein.  
> Opt-out ke liye `UNSUBSCRIBE` reply karein.

---

## 4. Bio / Pinned Comment Short Line

- **English:** `Launch your channel on NEXTUBE 🚀 → https://creovoai-puneet.github.io/nextube/?ref=NXT-NEXTUBE`
- **Hindi:** `NEXTUBE par apna video & Shorts channel shuru karein 🎬 → https://creovoai-puneet.github.io/nextube/?ref=NXT-NEXTUBE`

---

## 5. Opt-In CSV Template (Owner Admin → Batch Import, max 200 rows)

Save as `.csv` and upload in **Owner Admin → Batch / CSV Invite Queue**:

```csv
handle,displayName,platform,country,language,email,whatsapp,category
your_yt_creator,Sample YouTube Creator,youtube,IN,hi,creator@example.com,,Technology
your_ig_creator,Sample IG Creator,instagram,IN,en,,+919999900001,Entertainment
```

Once your Render environment has `ENABLE_PAID_SERVICES=true` plus Email (`EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM_ADDRESS`) and/or WhatsApp (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`), turn on **Owner Admin → Auto-Dispatch (5m): ON** to send queued opt-in invites automatically within your daily limit.
