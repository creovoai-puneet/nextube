import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { getMultiCloudStatus, backupSqliteSnapshot } from './storage.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = path.resolve(__dirname, '../data');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../uploads'));
const SCHEMA_PATH = path.resolve(ROOT_DIR, 'database/schema.sql');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'nextube.sqlite');
const ENABLE_PAID_SERVICES = process.env.ENABLE_PAID_SERVICES === 'true';
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const PAYMENT_WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || 'nextube-local-webhook-secret';
const CORS_ORIGINS = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function resolveCorsOrigin(req?: http.IncomingMessage): string {
  if (CORS_ORIGINS.length === 0 || CORS_ORIGINS.includes('*')) return '*';
  const origin = req?.headers?.origin ? String(req.headers.origin) : '';
  if (origin && CORS_ORIGINS.includes(origin)) return origin;
  return CORS_ORIGINS[0];
}

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));
db.exec(`
  CREATE TABLE IF NOT EXISTS live_streams (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel_id TEXT REFERENCES channels(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'General',
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended')),
    stream_key TEXT NOT NULL UNIQUE,
    rtmp_ingest_url TEXT,
    hls_playback_url TEXT,
    viewer_count INTEGER NOT NULL DEFAULT 0,
    started_at TEXT,
    ended_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Default platform settings (zero fake revenue/users; configurable splits & eligibility)
const DEFAULT_SETTINGS: Record<string, unknown> = {
  revenue_shares: {
    video_ads_creator_pct: 70,
    video_ads_platform_pct: 30,
    shorts_ads_creator_pct: 70,
    shorts_ads_platform_pct: 30,
    membership_creator_pct: 80,
    membership_platform_pct: 20,
    super_thanks_creator_pct: 80,
    super_thanks_platform_pct: 20,
  },
  monetization_eligibility: {
    option_a_subscribers: 1000,
    option_a_watch_hours: 4000,
    option_b_subscribers: 1000,
    option_b_shorts_views: 10000000,
  },
  recruitment: {
    enabled: false,
    target_countries: ['IN', 'US', 'GB', 'CA', 'AU', 'AE', 'DE', 'FR', 'JP'],
    target_languages: ['en', 'hi', 'es', 'fr', 'de', 'ja'],
    daily_limit: 50,
    budget_cents: 0,
  },
  owner_notifications: {
    whatsapp_number: '',
    email_address: '',
    enabled: true,
    categories: ['user_registered', 'creator_registered', 'video_uploaded', 'monetization_applied', 'payout_requested', 'copyright_report', 'security_alert'],
  },
};

const insertSettingStmt = db.prepare(
  'INSERT OR IGNORE INTO system_settings (key, value_json) VALUES (?, ?)',
);
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
  insertSettingStmt.run(k, JSON.stringify(v));
}

// Helpers
const uid = (prefix = 'id') => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  return derived.length === keyBuf.length && crypto.timingSafeEqual(derived, keyBuf);
}

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function signJwt(payload: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7;
  const body = b64url(JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000), exp }));
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof parsed.exp === 'number' && parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getSetting<T = any>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM system_settings WHERE key = ?').get(key) as { value_json: string } | undefined;
  if (!row) return fallback;
  try { return JSON.parse(row.value_json) as T; } catch { return fallback; }
}

function audit(actorUserId: string | null, action: string, entityType: string, entityId: string | null, details: Record<string, unknown> = {}, ip = '') {
  db.prepare(
    'INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details_json, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(uid('aud'), actorUserId, action, entityType, entityId, JSON.stringify(details), ip);
}

function queueOwnerNotification(category: string, title: string, body: string, metadata: Record<string, unknown> = {}) {
  const cfg = getSetting<any>('owner_notifications', DEFAULT_SETTINGS.owner_notifications);
  if (!cfg.enabled) return;
  const hasExternal = Boolean(
    ENABLE_PAID_SERVICES &&
    ((process.env.WHATSAPP_ACCESS_TOKEN && cfg.whatsapp_number) || (process.env.EMAIL_API_KEY && cfg.email_address)),
  );
  const deliveryStatus = hasExternal ? 'queued' : 'awaiting_provider';
  db.prepare(
    'INSERT INTO notifications (id, recipient_user_id, audience, category, title, body, metadata_json, delivery_channel, delivery_status) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)',
  ).run(uid('ntf'), 'owner', category, title, body, JSON.stringify(metadata), 'in_app', deliveryStatus);
}

function parseJsonBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('JSON payload too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function parseRawBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Nextube-Signature',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

function getAuthUser(req: http.IncomingMessage): any | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const payload = verifyJwt(header.slice(7));
  if (!payload || typeof payload.sub !== 'string') return null;
  return db.prepare('SELECT id, email, display_name, username, role, country, language, avatar_url, is_verified, premium_active, privacy_personalized_recs, created_at FROM users WHERE id = ? AND is_active = 1').get(payload.sub) || null;
}

function isAdminUser(user: any): boolean {
  if (!user) return false;
  const row = db.prepare('SELECT admin_role FROM admin_users WHERE user_id = ?').get(user.id) as { admin_role: string } | undefined;
  return Boolean(row || user.role === 'super_admin' || user.role === 'admin');
}

function sanitizeHandle(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 28) || `user${Math.floor(Math.random() * 99999)}`;
}

const INVITE_TEMPLATES: Record<string, { subject: string; body: (name: string, ref: string, url?: string) => string }> = {
  en: {
    subject: 'Invitation to join NEXTUBE — Your Videos. Your World.',
    body: (n, r, u) => `Hi ${n}, we invite you to launch your channel on NEXTUBE (70% proposed ad share, 80% memberships & Super Thanks). Join via referral ${r}${u ? ` (${u})` : ''}. Reply UNSUBSCRIBE to opt out.`,
  },
  hi: {
    subject: 'NEXTUBE से जुड़ने का निमंत्रण — Your Videos. Your World.',
    body: (n, r, u) => `नमस्ते ${n}, NEXTUBE पर अपना चैनल शुरू करें। रेफ़रल कोड: ${r}${u ? ` (${u})` : ''}। सदस्यता छोड़ने हेतु UNSUBSCRIBE करें।`,
  },
  es: {
    subject: 'Invitación a NEXTUBE — Tus Videos. Tu Mundo.',
    body: (n, r, u) => `Hola ${n}, te invitamos a crear tu canal en NEXTUBE. Código: ${r}${u ? ` (${u})` : ''}. Responde UNSUBSCRIBE para darte de baja.`,
  },
  fr: {
    subject: 'Invitation à rejoindre NEXTUBE — Vos Vidéos. Votre Monde.',
    body: (n, r, u) => `Bonjour ${n}, lancez votre chaîne sur NEXTUBE. Code: ${r}${u ? ` (${u})` : ''}. Répondez UNSUBSCRIBE pour vous désinscrire.`,
  },
  de: {
    subject: 'Einladung zu NEXTUBE — Deine Videos. Deine Welt.',
    body: (n, r, u) => `Hallo ${n}, starte deinen Kanal auf NEXTUBE. Code: ${r}${u ? ` (${u})` : ''}. Antworte UNSUBSCRIBE zum Abmelden.`,
  },
  ja: {
    subject: 'NEXTUBEへのご招待 — あなたの動画、あなたの世界。',
    body: (n, r, u) => `${n}様、NEXTUBEでチャンネルを開設しませんか。紹介コード: ${r}${u ? ` (${u})` : ''}。配信停止はUNSUBSCRIBEと返信してください。`,
  },
};

const PUBLIC_WEB_URL = (process.env.PUBLIC_WEB_URL || 'https://creovoai-puneet.github.io/nextube/').replace(/\/+$/, '');
const EMAIL_PROVIDER = (process.env.EMAIL_PROVIDER || 'resend').toLowerCase();

function getProviderReadiness() {
  const emailConfigured = Boolean(ENABLE_PAID_SERVICES && process.env.EMAIL_API_KEY && process.env.EMAIL_FROM_ADDRESS);
  const whatsappConfigured = Boolean(ENABLE_PAID_SERVICES && process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
  const liveConfigured = Boolean(ENABLE_PAID_SERVICES && process.env.LIVE_RTMP_INGEST_URL);
  const aiConfigured = Boolean(ENABLE_PAID_SERVICES && process.env.OPENAI_API_KEY);
  const paymentsConfigured = Boolean(ENABLE_PAID_SERVICES && (process.env.STRIPE_SECRET_KEY || process.env.RAZORPAY_KEY_ID));
  const multiCloud = getMultiCloudStatus(ENABLE_PAID_SERVICES);
  return {
    paidServicesEnabled: ENABLE_PAID_SERVICES,
    publicWebUrl: `${PUBLIC_WEB_URL}/`,
    email: {
      configured: emailConfigured,
      status: emailConfigured ? 'configured' : 'awaiting_provider',
      provider: EMAIL_PROVIDER === 'brevo' ? 'brevo' : 'resend',
      apiKeyPresent: Boolean(process.env.EMAIL_API_KEY),
      fromConfigured: Boolean(process.env.EMAIL_FROM_ADDRESS),
    },
    whatsapp: {
      configured: whatsappConfigured,
      status: whatsappConfigured ? 'configured' : 'awaiting_provider',
      accessTokenPresent: Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
      phoneIdConfigured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
    },
    liveStreaming: {
      configured: liveConfigured,
      status: liveConfigured ? 'configured' : 'awaiting_provider',
      provider: process.env.LIVE_STREAM_PROVIDER || 'rtmp_hls',
      ingestConfigured: Boolean(process.env.LIVE_RTMP_INGEST_URL),
      hlsPlaybackConfigured: Boolean(process.env.LIVE_HLS_BASE_URL),
    },
    ai: {
      configured: aiConfigured,
      status: aiConfigured ? 'configured' : 'local_fallback',
    },
    payments: {
      configured: paymentsConfigured,
      status: paymentsConfigured ? 'configured' : 'awaiting_provider',
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID),
    },
    storage: {
      configured: multiCloud.cloudConfigured,
      activeProvider: multiCloud.activeProvider,
      status: multiCloud.cloudConfigured ? `${multiCloud.activeProvider}_configured` : 'local_disk_mvp',
      providers: multiCloud.providers,
    },
  };
}

async function sendEmailViaProvider(opts: { to: string; subject: string; text: string }): Promise<{
  status: 'awaiting_provider' | 'sent' | 'failed';
  providerMessageId?: string;
  error?: string;
}> {
  const readiness = getProviderReadiness();
  if (!readiness.email.configured) {
    return { status: 'awaiting_provider' };
  }
  const apiKey = process.env.EMAIL_API_KEY as string;
  const fromAddress = process.env.EMAIL_FROM_ADDRESS as string;
  try {
    if (EMAIL_PROVIDER === 'brevo') {
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
        body: JSON.stringify({
          sender: { name: 'NEXTUBE', email: fromAddress },
          to: [{ email: opts.to }],
          subject: opts.subject,
          textContent: opts.text,
        }),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (!resp.ok) return { status: 'failed', error: json.message || `Brevo HTTP ${resp.status}` };
      return { status: 'sent', providerMessageId: String(json.messageId || '') };
    }
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        from: fromAddress,
        to: [opts.to],
        subject: opts.subject,
        text: opts.text,
      }),
    });
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok) return { status: 'failed', error: json.message || `Resend HTTP ${resp.status}` };
    return { status: 'sent', providerMessageId: String(json.id || '') };
  } catch (err: any) {
    return { status: 'failed', error: err?.message || 'Email provider request failed' };
  }
}

async function sendWhatsAppViaProvider(opts: { to: string; body: string }): Promise<{
  status: 'awaiting_provider' | 'sent' | 'failed';
  providerMessageId?: string;
  error?: string;
}> {
  const readiness = getProviderReadiness();
  if (!readiness.whatsapp.configured) {
    return { status: 'awaiting_provider' };
  }
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID as string;
  const token = process.env.WHATSAPP_ACCESS_TOKEN as string;
  const recipient = opts.to.replace(/[^\d]/g, '');
  if (!recipient) return { status: 'failed', error: 'Invalid WhatsApp phone number' };
  try {
    const resp = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipient,
        type: 'text',
        text: { preview_url: true, body: opts.body },
      }),
    });
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok) return { status: 'failed', error: json?.error?.message || `WhatsApp HTTP ${resp.status}` };
    return { status: 'sent', providerMessageId: String(json?.messages?.[0]?.id || '') };
  } catch (err: any) {
    return { status: 'failed', error: err?.message || 'WhatsApp provider request failed' };
  }
}

async function createCandidateAndInvite(
  actorUserId: string,
  input: any,
  ip: string,
): Promise<{
  ok: true;
  candidateId: string;
  invitationId: string;
  referralCode: string;
  referralUrl: string;
  channel: 'email' | 'whatsapp' | 'referral';
  deliveryStatus: string;
  providerMessageId?: string;
  providerError?: string;
} | { ok: false; status: number; code: string; error: string }> {
  const handle = String(input.handle || '').trim();
  const platform = String(input.platform || 'youtube').trim().toLowerCase() || 'youtube';
  const displayName = String(input.displayName || handle).trim();
  const country = String(input.country || 'IN').trim().toUpperCase().slice(0, 4) || 'IN';
  const language = INVITE_TEMPLATES[String(input.language || '').toLowerCase()] ? String(input.language).toLowerCase() : 'en';
  const contactEmail = input.publicContactEmail ? String(input.publicContactEmail).trim().toLowerCase() : null;
  const whatsappOptInNumber = input.whatsappOptInNumber ? String(input.whatsappOptInNumber).trim() : null;
  const consentVerified = input.consentVerified === true;
  const requestedChannel = String(input.channel || (whatsappOptInNumber && !contactEmail ? 'whatsapp' : 'email')).toLowerCase();
  const channel: 'email' | 'whatsapp' | 'referral' =
    requestedChannel === 'whatsapp' || requestedChannel === 'referral' ? requestedChannel : 'email';

  if (!handle || !consentVerified) {
    return {
      ok: false,
      status: 400,
      code: 'consent_required',
      error: 'Public handle and explicit consentVerified=true are required. Unsolicited bulk outreach is blocked.',
    };
  }
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return { ok: false, status: 400, code: 'invalid_email', error: `Invalid email address: ${contactEmail}` };
  }
  if (contactEmail && db.prepare('SELECT id FROM unsubscribe_list WHERE contact_value = ?').get(contactEmail)) {
    return { ok: false, status: 409, code: 'unsubscribed', error: 'Contact is on the unsubscribe list.' };
  }
  if (whatsappOptInNumber && db.prepare('SELECT id FROM unsubscribe_list WHERE contact_value = ?').get(whatsappOptInNumber.toLowerCase())) {
    return { ok: false, status: 409, code: 'unsubscribed', error: 'WhatsApp contact is on the unsubscribe list.' };
  }
  if (db.prepare('SELECT id FROM recruitment_candidates WHERE platform = ? AND handle = ?').get(platform, handle)) {
    return { ok: false, status: 409, code: 'duplicate', error: 'Duplicate candidate prevented.' };
  }
  if (contactEmail && db.prepare('SELECT id FROM recruitment_candidates WHERE public_contact_email = ?').get(contactEmail)) {
    return { ok: false, status: 409, code: 'duplicate', error: 'Duplicate email candidate prevented.' };
  }

  const candId = uid('cnd');
  const refCode = `NXT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const referralUrl = `${PUBLIC_WEB_URL}/?ref=${encodeURIComponent(refCode)}`;
  const tpl = INVITE_TEMPLATES[language];
  const messageBody = tpl.body(displayName, refCode, referralUrl);
  const readiness = getProviderReadiness();

  let deliveryStatus: 'queued' | 'awaiting_provider' | 'sent' | 'failed' = 'awaiting_provider';
  let providerMessageId: string | undefined;
  let providerError: string | undefined;

  if (channel === 'whatsapp') {
    if (readiness.whatsapp.configured && whatsappOptInNumber) {
      if (input.sendNow === true) {
        const sent = await sendWhatsAppViaProvider({ to: whatsappOptInNumber, body: messageBody });
        deliveryStatus = sent.status;
        providerMessageId = sent.providerMessageId;
        providerError = sent.error;
      } else {
        deliveryStatus = 'queued';
      }
    }
  } else if (channel === 'email') {
    if (ENABLE_PAID_SERVICES && process.env.EMAIL_API_KEY) {
      if (input.sendNow === true && contactEmail && readiness.email.configured) {
        const sent = await sendEmailViaProvider({ to: contactEmail, subject: tpl.subject, text: messageBody });
        deliveryStatus = sent.status;
        providerMessageId = sent.providerMessageId;
        providerError = sent.error;
      } else {
        deliveryStatus = 'queued';
      }
    }
  }

  const candidateStatus = deliveryStatus === 'sent' ? 'invited' : deliveryStatus === 'failed' ? 'bounced' : deliveryStatus;

  db.prepare(
    `INSERT INTO recruitment_candidates (id, handle, platform, display_name, country, language, category, public_contact_email, whatsapp_opt_in_number, score, consent_verified, status, referral_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(candId, handle, platform, displayName, country, language, String(input.category || 'General'), contactEmail, whatsappOptInNumber, Number(input.score || 75), candidateStatus, refCode);

  const invId = uid('inv');
  db.prepare(
    `INSERT INTO creator_invitations (id, candidate_id, channel, language, template_subject, template_body, delivery_status, provider_message_id, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(invId, candId, channel, language, tpl.subject, messageBody, deliveryStatus, providerMessageId || null, deliveryStatus === 'sent' ? new Date().toISOString() : null);

  audit(actorUserId, 'recruitment_invite_created', 'recruitment_candidate', candId, { channel, deliveryStatus, country, language }, ip);
  return { ok: true, candidateId: candId, invitationId: invId, referralCode: refCode, referralUrl, channel, deliveryStatus, providerMessageId, providerError };
}

function computeEligibility(userId: string) {
  const channel = db.prepare('SELECT id, subscriber_count FROM channels WHERE owner_user_id = ?').get(userId) as any;
  const rules = getSetting<any>('monetization_eligibility', DEFAULT_SETTINGS.monetization_eligibility);
  if (!channel) return { eligible: false, optionMatched: null, subscribers: 0, watchHours12m: 0, shortsViews90d: 0, rules };

  const watchRow = db.prepare(
    "SELECT COALESCE(SUM(valid_watch_seconds), 0) AS sec FROM videos WHERE channel_id = ? AND visibility = 'public' AND created_at >= datetime('now', '-365 days')",
  ).get(channel.id) as { sec: number };
  const shortsRow = db.prepare(
    "SELECT COALESCE(SUM(views_count), 0) AS v FROM videos WHERE channel_id = ? AND is_short = 1 AND visibility = 'public' AND created_at >= datetime('now', '-90 days')",
  ).get(channel.id) as { v: number };

  const subscribers = Number(channel.subscriber_count || 0);
  const watchHours12m = Number((watchRow.sec / 3600).toFixed(2));
  const shortsViews90d = Number(shortsRow.v || 0);

  const optionA = subscribers >= rules.option_a_subscribers && watchHours12m >= rules.option_a_watch_hours;
  const optionB = subscribers >= rules.option_b_subscribers && shortsViews90d >= rules.option_b_shorts_views;

  return {
    eligible: optionA || optionB,
    optionMatched: optionA ? 'Option A' : optionB ? 'Option B' : null,
    subscribers,
    watchHours12m,
    shortsViews90d,
    rules,
  };
}

// Very lightweight in-memory per-IP rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string, limit = 180): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || entry.resetAt < now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= limit;
}

const server = http.createServer(async (req, res) => {
  const allowedOrigin = resolveCorsOrigin(req);
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  if (allowedOrigin !== '*') res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Nextube-Signature',
    });
    return res.end();
  }

  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'local';
  if (!checkRateLimit(ip)) return sendJson(res, 429, { error: 'Rate limit exceeded. Try again shortly.' });

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';

  try {
    // 1. Health
    if (method === 'GET' && pathname === '/api/health') {
      const users = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as any).c;
      const channels = (db.prepare('SELECT COUNT(*) AS c FROM channels').get() as any).c;
      const publicVideos = (db.prepare("SELECT COUNT(*) AS c FROM videos WHERE visibility = 'public' AND status = 'ready'").get() as any).c;
      const ownerExists = (db.prepare("SELECT COUNT(*) AS c FROM admin_users WHERE admin_role = 'super_admin'").get() as any).c > 0;
      return sendJson(res, 200, {
        ok: true,
        app: 'NEXTUBE',
        tagline: 'Your Videos. Your World.',
        developer: 'Developed by Puneet.',
        runtime: `node-${process.version}`,
        database: 'sqlite',
        paidServicesEnabled: ENABLE_PAID_SERVICES,
        ownerBootstrapped: ownerExists,
        counts: { users, channels, public_videos: publicVideos },
        integrations: {
          whatsapp: ENABLE_PAID_SERVICES && process.env.WHATSAPP_ACCESS_TOKEN ? 'configured' : 'awaiting_provider',
          email: ENABLE_PAID_SERVICES && process.env.EMAIL_API_KEY ? 'configured' : 'awaiting_provider',
          firebaseAuth: process.env.FIREBASE_PROJECT_ID ? 'configured' : 'awaiting_credentials',
          objectStorage: (() => {
            const mc = getMultiCloudStatus(ENABLE_PAID_SERVICES);
            return mc.cloudConfigured ? `${mc.activeProvider}_configured` : 'local_disk_mvp';
          })(),
          aiAssistant: process.env.AI_PROVIDER_API_KEY ? 'configured' : 'local_fallback',
          payments: ENABLE_PAID_SERVICES && (process.env.PAYMENT_SECRET_KEY || process.env.STRIPE_SECRET_KEY || (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)) ? 'configured' : 'awaiting_provider',
        },
      });
    }

    // 2. Public config / settings
    if (method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, {
        revenueShares: getSetting('revenue_shares', DEFAULT_SETTINGS.revenue_shares),
        monetizationEligibility: getSetting('monetization_eligibility', DEFAULT_SETTINGS.monetization_eligibility),
        supportedLanguages: ['en', 'hi', 'es', 'fr', 'de', 'ja'],
        supportedCountries: ['IN', 'US', 'GB', 'CA', 'AU', 'AE', 'DE', 'FR', 'JP'],
        paidServicesEnabled: ENABLE_PAID_SERVICES,
      });
    }

    // 3. One-time Owner Super Admin bootstrap
    if (method === 'POST' && pathname === '/api/auth/bootstrap-owner') {
      const existingOwner = db.prepare("SELECT user_id FROM admin_users WHERE admin_role = 'super_admin' LIMIT 1").get();
      if (existingOwner) {
        return sendJson(res, 403, { error: 'Owner Super Admin has already been bootstrapped. Endpoint is permanently locked.' });
      }
      const body = await parseJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || 'NEXTUBE Owner').trim();
      if (!email.includes('@') || password.length < 8) {
        return sendJson(res, 400, { error: 'Valid email and password (8+ chars) required.' });
      }
      const userId = uid('usr');
      const handle = sanitizeHandle(body.username || email.split('@')[0]);
      const channelId = uid('chn');
      db.prepare(
        'INSERT INTO users (id, email, password_hash, display_name, username, role, country, language, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
      ).run(userId, email, hashPassword(password), displayName, handle, 'super_admin', String(body.country || 'IN'), String(body.language || 'en'));
      db.prepare(
        'INSERT INTO admin_users (user_id, admin_role, permissions_json, granted_by) VALUES (?, ?, ?, ?)',
      ).run(userId, 'super_admin', '["*"]', 'bootstrap');
      db.prepare(
        'INSERT INTO creator_profiles (user_id, verified_badge, verification_status) VALUES (?, 1, ?)',
      ).run(userId, 'verified');
      db.prepare(
        'INSERT INTO channels (id, owner_user_id, handle, name, description, country, language, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      ).run(channelId, userId, handle, `${displayName} Official`, 'Official NEXTUBE Owner Channel', String(body.country || 'IN'), String(body.language || 'en'));
      db.prepare('INSERT INTO creator_balances (creator_user_id) VALUES (?)').run(userId);
      db.prepare('INSERT INTO playlists (id, user_id, title, is_system, system_type) VALUES (?, ?, ?, 1, ?)').run(uid('pll'), userId, 'Watch Later', 'watch_later');
      audit(userId, 'owner_bootstrap', 'user', userId, { email }, ip);
      const token = signJwt({ sub: userId, role: 'super_admin' });
      return sendJson(res, 201, {
        token,
        user: { id: userId, email, display_name: displayName, username: handle, role: 'super_admin', channelId },
      });
    }

    // 4. Register (JOIN AS VIEWER / JOIN AS CREATOR)
    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await parseJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim();
      const accountType = body.accountType === 'creator' ? 'creator' : 'viewer';
      const country = String(body.country || 'IN').toUpperCase().slice(0, 2);
      const language = String(body.language || 'en').toLowerCase().slice(0, 5);
      const channelName = String(body.channelName || `${displayName || email.split('@')[0]}`).trim();

      if (!email.includes('@') || password.length < 8 || !displayName) {
        return sendJson(res, 400, { error: 'Display name, valid email, and password (8+ chars) are required.' });
      }
      const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (exists) return sendJson(res, 409, { error: 'Email already registered.' });

      let handle = sanitizeHandle(body.username || displayName || email.split('@')[0]);
      if (db.prepare('SELECT id FROM users WHERE username = ?').get(handle) || db.prepare('SELECT id FROM channels WHERE handle = ?').get(handle)) {
        handle = `${handle}_${Math.floor(100 + Math.random() * 899)}`;
      }
      const userId = uid('usr');
      const channelId = uid('chn');
      db.prepare(
        'INSERT INTO users (id, email, password_hash, display_name, username, role, country, language) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(userId, email, hashPassword(password), displayName, handle, accountType, country, language);
      db.prepare(
        'INSERT INTO creator_profiles (user_id, category, contact_email, whatsapp_opt_in) VALUES (?, ?, ?, ?)',
      ).run(userId, String(body.category || 'General'), email, body.whatsappOptIn ? 1 : 0);
      db.prepare(
        'INSERT INTO channels (id, owner_user_id, handle, name, description, country, language, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(channelId, userId, handle, channelName, String(body.bio || ''), country, language, String(body.category || 'General'));
      db.prepare('INSERT INTO creator_balances (creator_user_id) VALUES (?)').run(userId);
      db.prepare('INSERT INTO playlists (id, user_id, title, is_system, system_type) VALUES (?, ?, ?, 1, ?)').run(uid('pll'), userId, 'Watch Later', 'watch_later');
      if (body.acceptedTerms) {
        db.prepare('INSERT OR IGNORE INTO legal_acceptances (id, user_id, document_slug, version, ip_address) VALUES (?, ?, ?, ?, ?)').run(uid('leg'), userId, 'terms-of-service', 'v1.0.0', ip);
        db.prepare('INSERT OR IGNORE INTO legal_acceptances (id, user_id, document_slug, version, ip_address) VALUES (?, ?, ?, ?, ?)').run(uid('leg'), userId, 'privacy-policy', 'v1.0.0', ip);
      }

      // Check referral code
      if (body.referralCode) {
        db.prepare("UPDATE recruitment_candidates SET status = 'registered', updated_at = datetime('now') WHERE referral_code = ?").run(String(body.referralCode));
      }

      queueOwnerNotification(
        accountType === 'creator' ? 'creator_registered' : 'user_registered',
        `New ${accountType} joined: ${displayName}`,
        `${displayName} (${country}) registered channel "${channelName}".`,
        { userId, email, country, channelName, accountType },
      );
      audit(userId, 'user_registered', 'user', userId, { accountType, country }, ip);
      const token = signJwt({ sub: userId, role: accountType });
      return sendJson(res, 201, {
        token,
        user: { id: userId, email, display_name: displayName, username: handle, role: accountType, country, language, channelId },
      });
    }

    // 5. Login
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await parseJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const row = db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1').get(email) as any;
      if (!row || !verifyPassword(password, row.password_hash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const ch = db.prepare('SELECT id, handle, name FROM channels WHERE owner_user_id = ?').get(row.id) as any;
      const token = signJwt({ sub: row.id, role: row.role });
      audit(row.id, 'user_login', 'user', row.id, {}, ip);
      return sendJson(res, 200, {
        token,
        user: {
          id: row.id,
          email: row.email,
          display_name: row.display_name,
          username: row.username,
          role: row.role,
          country: row.country,
          language: row.language,
          is_verified: Boolean(row.is_verified),
          premium_active: Boolean(row.premium_active),
          isAdmin: isAdminUser(row),
          channel: ch || null,
        },
      });
    }

    // 6. Auth Me
    if (method === 'GET' && pathname === '/api/auth/me') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const channel = db.prepare('SELECT * FROM channels WHERE owner_user_id = ?').get(user.id);
      const profile = db.prepare('SELECT * FROM creator_profiles WHERE user_id = ?').get(user.id);
      return sendJson(res, 200, { user: { ...user, isAdmin: isAdminUser(user) }, channel, profile });
    }

    // 7. Videos Feed / Search / Trending / Shorts
    if (method === 'GET' && pathname === '/api/videos') {
      const feed = url.searchParams.get('feed') || 'home';
      const q = (url.searchParams.get('q') || '').trim();
      const category = (url.searchParams.get('category') || '').trim();
      const isShort = feed === 'shorts' || url.searchParams.get('short') === '1';

      const clauses = ["v.visibility = 'public'", "v.status = 'ready'", "v.moderation_status = 'active'"];
      const params: any[] = [];
      if (isShort) clauses.push('v.is_short = 1');
      else if (feed === 'home') clauses.push('v.is_short = 0');
      if (category && category !== 'All') { clauses.push('v.category = ?'); params.push(category); }
      if (q) {
        clauses.push('(v.title LIKE ? OR v.description LIKE ? OR v.tags_json LIKE ? OR c.name LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }

      const orderBy = feed === 'trending' ? 'v.views_count DESC, v.likes_count DESC, v.created_at DESC' : 'v.created_at DESC';
      const rows = db.prepare(
        `SELECT v.id, v.title, v.description, v.category, v.language, v.country, v.is_short, v.duration_seconds,
                v.thumbnail_url, v.views_count, v.likes_count, v.dislikes_count, v.comments_count, v.qualities_json,
                v.created_at, v.channel_id, c.name AS channel_name, c.handle AS channel_handle, c.is_verified AS channel_verified
         FROM videos v
         JOIN channels c ON c.id = v.channel_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT 60`,
      ).all(...params);

      return sendJson(res, 200, { videos: rows, count: rows.length });
    }

    // 8. Chunked Resumable Upload Init
    if (method === 'POST' && pathname === '/api/uploads/init') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required to upload.' });
      const channel = db.prepare('SELECT id FROM channels WHERE owner_user_id = ?').get(user.id) as any;
      if (!channel) return sendJson(res, 400, { error: 'Channel not found.' });

      const body = await parseJsonBody(req);
      const title = String(body.title || '').trim();
      const filename = path.basename(String(body.filename || 'video.mp4'));
      const totalBytes = Number(body.totalBytes || 0);
      if (!title || totalBytes <= 0) return sendJson(res, 400, { error: 'title and totalBytes (> 0) required.' });
      if (totalBytes > 500 * 1024 * 1024) return sendJson(res, 413, { error: 'Max MVP file size is 500 MB.' });

      const videoId = uid('vid');
      const sessionId = uid('upl');
      const ext = path.extname(filename) || '.mp4';
      const tempPath = path.join(UPLOAD_DIR, `${sessionId}${ext}`);
      fs.closeSync(fs.openSync(tempPath, 'w'));

      const isShort = body.isShort ? 1 : 0;
      const visibility = ['public', 'unlisted', 'private', 'scheduled'].includes(body.visibility) ? body.visibility : 'public';
      const tags = Array.isArray(body.tags) ? body.tags : [];

      db.prepare(
        `INSERT INTO videos (id, channel_id, owner_user_id, title, description, tags_json, category, language, country, visibility, scheduled_at, status, is_short, file_path, mime_type, file_size_bytes, captions_vtt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploading', ?, ?, ?, ?, ?)`,
      ).run(
        videoId, channel.id, user.id, title, String(body.description || ''), JSON.stringify(tags),
        String(body.category || 'General'), String(body.language || user.language || 'en'), String(body.country || user.country || 'IN'),
        visibility, body.scheduledAt || null, isShort, tempPath, String(body.mimeType || 'video/mp4'), totalBytes, body.captionsVtt || null,
      );
      if (isShort) {
        db.prepare('INSERT INTO shorts (id, video_id, channel_id) VALUES (?, ?, ?)').run(uid('sht'), videoId, channel.id);
      }
      db.prepare(
        'INSERT INTO upload_sessions (id, video_id, owner_user_id, filename, mime_type, total_bytes, temp_path) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(sessionId, videoId, user.id, filename, String(body.mimeType || 'video/mp4'), totalBytes, tempPath);

      return sendJson(res, 201, { sessionId, videoId, chunkSizeRecommended: 2 * 1024 * 1024 });
    }

    // 9. Upload Chunk (streamed directly to disk — never buffered whole video in RAM)
    const chunkMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/chunk$/);
    if (method === 'PUT' && chunkMatch) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const session = db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_user_id = ?').get(chunkMatch[1], user.id) as any;
      if (!session || session.status !== 'in_progress') return sendJson(res, 404, { error: 'Active upload session not found.' });

      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(session.temp_path, { flags: 'a' });
        let chunkBytes = 0;
        req.on('data', (buf: Buffer) => { chunkBytes += buf.length; });
        req.pipe(ws);
        ws.on('finish', () => {
          db.prepare("UPDATE upload_sessions SET received_bytes = received_bytes + ?, updated_at = datetime('now') WHERE id = ?").run(chunkBytes, session.id);
          resolve();
        });
        ws.on('error', reject);
        req.on('error', reject);
      });

      const updated = db.prepare('SELECT received_bytes, total_bytes FROM upload_sessions WHERE id = ?').get(session.id) as any;
      return sendJson(res, 200, { sessionId: session.id, receivedBytes: updated.received_bytes, totalBytes: updated.total_bytes });
    }

    // 10. Upload Complete
    const completeMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/complete$/);
    if (method === 'POST' && completeMatch) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const session = db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_user_id = ?').get(completeMatch[1], user.id) as any;
      if (!session) return sendJson(res, 404, { error: 'Upload session not found.' });

      const stat = fs.statSync(session.temp_path);
      db.prepare("UPDATE upload_sessions SET status = 'completed', received_bytes = ?, updated_at = datetime('now') WHERE id = ?").run(stat.size, session.id);
      db.prepare("UPDATE videos SET status = 'ready', file_size_bytes = ?, updated_at = datetime('now') WHERE id = ?").run(stat.size, session.video_id);
      const vid = db.prepare('SELECT id, title, is_short, visibility FROM videos WHERE id = ?').get(session.video_id) as any;
      queueOwnerNotification('video_uploaded', `New ${vid.is_short ? 'Short' : 'Video'} uploaded: ${vid.title}`, `Uploaded by ${user.display_name} (${stat.size} bytes).`, { videoId: vid.id, userId: user.id });
      audit(user.id, 'video_upload_completed', 'video', vid.id, { bytes: stat.size }, ip);
      return sendJson(res, 200, { ok: true, videoId: vid.id, bytes: stat.size, status: 'ready' });
    }

    // 11. Upload Cancel
    const cancelMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
    if (method === 'DELETE' && cancelMatch) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const session = db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_user_id = ?').get(cancelMatch[1], user.id) as any;
      if (!session) return sendJson(res, 404, { error: 'Upload session not found.' });
      if (fs.existsSync(session.temp_path)) fs.unlinkSync(session.temp_path);
      db.prepare("UPDATE upload_sessions SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(session.id);
      db.prepare("DELETE FROM videos WHERE id = ? AND status = 'uploading'").run(session.video_id);
      return sendJson(res, 200, { ok: true, cancelled: true });
    }

    // 12. Video HTTP 206 Range Stream
    const streamMatch = pathname.match(/^\/api\/videos\/([^/]+)\/stream$/);
    if (method === 'GET' && streamMatch) {
      const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(streamMatch[1]) as any;
      if (!video || !video.file_path || !fs.existsSync(video.file_path)) {
        return sendJson(res, 404, { error: 'Video media file not found.' });
      }
      if (video.visibility === 'private') {
        const user = getAuthUser(req);
        if (!user || (user.id !== video.owner_user_id && !isAdminUser(user))) {
          return sendJson(res, 403, { error: 'Private video.' });
        }
      }
      const stat = fs.statSync(video.file_path);
      const total = stat.size;
      const range = req.headers.range;
      if (range) {
        const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
        const start = startStr ? Number(startStr) : 0;
        const end = endStr ? Math.min(total - 1, Number(endStr)) : Math.min(total - 1, start + 1024 * 1024 - 1);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || end < start) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': video.mime_type || 'video/mp4',
        });
        return fs.createReadStream(video.file_path, { start, end }).pipe(res);
      }
      res.writeHead(200, {
        'Content-Length': total,
        'Content-Type': video.mime_type || 'video/mp4',
        'Accept-Ranges': 'bytes',
      });
      return fs.createReadStream(video.file_path).pipe(res);
    }

    // 13. Video details / edit / delete
    const videoMatch = pathname.match(/^\/api\/videos\/([^/]+)$/);
    if (videoMatch && method === 'GET') {
      const video = db.prepare(
        `SELECT v.*, c.name AS channel_name, c.handle AS channel_handle, c.subscriber_count, c.is_verified AS channel_verified
         FROM videos v JOIN channels c ON c.id = v.channel_id WHERE v.id = ?`,
      ).get(videoMatch[1]) as any;
      if (!video) return sendJson(res, 404, { error: 'Video not found.' });
      const user = getAuthUser(req);
      if (video.visibility === 'private' && (!user || (user.id !== video.owner_user_id && !isAdminUser(user)))) {
        return sendJson(res, 403, { error: 'Private video.' });
      }
      db.prepare('UPDATE videos SET views_count = views_count + 1 WHERE id = ?').run(video.id);
      db.prepare('UPDATE channels SET total_views = total_views + 1 WHERE id = ?').run(video.channel_id);
      if (user) {
        db.prepare(
          "INSERT INTO watch_history (id, user_id, video_id, last_watched_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(user_id, video_id) DO UPDATE SET last_watched_at = datetime('now')",
        ).run(uid('wh'), user.id, video.id);
      }
      const comments = db.prepare(
        `SELECT cm.id, cm.body, cm.parent_comment_id, cm.likes_count, cm.created_at, u.display_name, u.username
         FROM comments cm JOIN users u ON u.id = cm.user_id
         WHERE cm.video_id = ? AND cm.is_removed = 0 ORDER BY cm.created_at DESC LIMIT 100`,
      ).all(video.id);
      const subscribed = user ? Boolean(db.prepare('SELECT id FROM subscriptions WHERE subscriber_user_id = ? AND channel_id = ?').get(user.id, video.channel_id)) : false;
      const reaction = user ? (db.prepare('SELECT reaction FROM likes WHERE user_id = ? AND video_id = ?').get(user.id, video.id) as any)?.reaction || 0 : 0;
      const { file_path: _omit, ...safeVideo } = video;
      return sendJson(res, 200, { video: { ...safeVideo, views_count: video.views_count + 1 }, comments, viewerState: { subscribed, reaction } });
    }

    if (videoMatch && method === 'PATCH') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(videoMatch[1]) as any;
      if (!video) return sendJson(res, 404, { error: 'Video not found.' });
      if (video.owner_user_id !== user.id && !isAdminUser(user)) return sendJson(res, 403, { error: 'Forbidden.' });
      const body = await parseJsonBody(req);
      db.prepare(
        "UPDATE videos SET title = COALESCE(?, title), description = COALESCE(?, description), category = COALESCE(?, category), visibility = COALESCE(?, visibility), updated_at = datetime('now') WHERE id = ?",
      ).run(body.title ?? null, body.description ?? null, body.category ?? null, body.visibility ?? null, video.id);
      return sendJson(res, 200, { ok: true });
    }

    if (videoMatch && method === 'DELETE') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(videoMatch[1]) as any;
      if (!video) return sendJson(res, 404, { error: 'Video not found.' });
      if (video.owner_user_id !== user.id && !isAdminUser(user)) return sendJson(res, 403, { error: 'Forbidden.' });
      if (video.file_path && fs.existsSync(video.file_path)) fs.unlinkSync(video.file_path);
      db.prepare('DELETE FROM videos WHERE id = ?').run(video.id);
      return sendJson(res, 200, { ok: true });
    }

    // 14. Like / Dislike
    const reactMatch = pathname.match(/^\/api\/videos\/([^/]+)\/reaction$/);
    if (reactMatch && method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const body = await parseJsonBody(req);
      const val = body.reaction === -1 ? -1 : 1;
      const prev = db.prepare('SELECT reaction FROM likes WHERE user_id = ? AND video_id = ?').get(user.id, reactMatch[1]) as any;
      if (prev && prev.reaction === val) {
        db.prepare('DELETE FROM likes WHERE user_id = ? AND video_id = ?').run(user.id, reactMatch[1]);
      } else {
        db.prepare('INSERT INTO likes (id, user_id, video_id, reaction) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, video_id) DO UPDATE SET reaction = excluded.reaction').run(uid('lik'), user.id, reactMatch[1], val);
      }
      const likes = (db.prepare('SELECT COUNT(*) AS c FROM likes WHERE video_id = ? AND reaction = 1').get(reactMatch[1]) as any).c;
      const dislikes = (db.prepare('SELECT COUNT(*) AS c FROM likes WHERE video_id = ? AND reaction = -1').get(reactMatch[1]) as any).c;
      db.prepare('UPDATE videos SET likes_count = ?, dislikes_count = ? WHERE id = ?').run(likes, dislikes, reactMatch[1]);
      return sendJson(res, 200, { likes, dislikes });
    }

    // 15. Comments
    const commentMatch = pathname.match(/^\/api\/videos\/([^/]+)\/comments$/);
    if (commentMatch && method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required to comment.' });
      const body = await parseJsonBody(req);
      const text = String(body.body || '').trim();
      if (!text) return sendJson(res, 400, { error: 'Comment text required.' });
      const commentId = uid('cmt');
      db.prepare('INSERT INTO comments (id, video_id, user_id, parent_comment_id, body) VALUES (?, ?, ?, ?, ?)').run(commentId, commentMatch[1], user.id, body.parentCommentId || null, text.slice(0, 2000));
      db.prepare('UPDATE videos SET comments_count = comments_count + 1 WHERE id = ?').run(commentMatch[1]);
      return sendJson(res, 201, { id: commentId, body: text, display_name: user.display_name, username: user.username });
    }

    // 16. Subscribe toggle
    const subMatch = pathname.match(/^\/api\/channels\/([^/]+)\/subscribe$/);
    if (subMatch && method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required to subscribe.' });
      const channel = db.prepare('SELECT id FROM channels WHERE id = ? OR handle = ?').get(subMatch[1], subMatch[1]) as any;
      if (!channel) return sendJson(res, 404, { error: 'Channel not found.' });
      const exists = db.prepare('SELECT id FROM subscriptions WHERE subscriber_user_id = ? AND channel_id = ?').get(user.id, channel.id);
      let subscribed = false;
      if (exists) {
        db.prepare('DELETE FROM subscriptions WHERE subscriber_user_id = ? AND channel_id = ?').run(user.id, channel.id);
      } else {
        db.prepare('INSERT INTO subscriptions (id, subscriber_user_id, channel_id) VALUES (?, ?, ?)').run(uid('sub'), user.id, channel.id);
        subscribed = true;
      }
      const count = (db.prepare('SELECT COUNT(*) AS c FROM subscriptions WHERE channel_id = ?').get(channel.id) as any).c;
      db.prepare('UPDATE channels SET subscriber_count = ? WHERE id = ?').run(count, channel.id);
      return sendJson(res, 200, { subscribed, subscriber_count: count });
    }

    // 17. Channel profile
    const chanMatch = pathname.match(/^\/api\/channels\/([^/]+)$/);
    if (chanMatch && method === 'GET') {
      const channel = db.prepare('SELECT * FROM channels WHERE handle = ? OR id = ?').get(chanMatch[1], chanMatch[1]) as any;
      if (!channel) return sendJson(res, 404, { error: 'Channel not found.' });
      const videos = db.prepare("SELECT id, title, category, is_short, duration_seconds, views_count, likes_count, created_at FROM videos WHERE channel_id = ? AND visibility = 'public' AND status = 'ready' ORDER BY created_at DESC").all(channel.id);
      return sendJson(res, 200, { channel, videos });
    }

    // 18. Library (Watch History & Watch Later)
    if (method === 'GET' && pathname === '/api/library') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const history = db.prepare(
        `SELECT v.id, v.title, v.is_short, v.views_count, c.name AS channel_name, wh.last_watched_at
         FROM watch_history wh JOIN videos v ON v.id = wh.video_id JOIN channels c ON c.id = v.channel_id
         WHERE wh.user_id = ? ORDER BY wh.last_watched_at DESC LIMIT 40`,
      ).all(user.id);
      const watchLater = db.prepare(
        `SELECT v.id, v.title, v.is_short, v.views_count, c.name AS channel_name, pi.added_at
         FROM playlists p JOIN playlist_items pi ON pi.playlist_id = p.id JOIN videos v ON v.id = pi.video_id JOIN channels c ON c.id = v.channel_id
         WHERE p.user_id = ? AND p.system_type = 'watch_later' ORDER BY pi.added_at DESC`,
      ).all(user.id);
      const subs = db.prepare(
        'SELECT c.id, c.handle, c.name, c.subscriber_count, c.is_verified FROM subscriptions s JOIN channels c ON c.id = s.channel_id WHERE s.subscriber_user_id = ?',
      ).all(user.id);
      return sendJson(res, 200, { history, watchLater, subscriptions: subs });
    }

    if (method === 'POST' && pathname === '/api/library/watch-later') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const body = await parseJsonBody(req);
      let pl = db.prepare("SELECT id FROM playlists WHERE user_id = ? AND system_type = 'watch_later'").get(user.id) as any;
      if (!pl) {
        const pid = uid('pll');
        db.prepare("INSERT INTO playlists (id, user_id, title, is_system, system_type) VALUES (?, ?, 'Watch Later', 1, 'watch_later')").run(pid, user.id);
        pl = { id: pid };
      }
      const existing = db.prepare('SELECT id FROM playlist_items WHERE playlist_id = ? AND video_id = ?').get(pl.id, String(body.videoId));
      if (existing) {
        db.prepare('DELETE FROM playlist_items WHERE playlist_id = ? AND video_id = ?').run(pl.id, String(body.videoId));
        return sendJson(res, 200, { saved: false });
      }
      db.prepare('INSERT INTO playlist_items (id, playlist_id, video_id) VALUES (?, ?, ?)').run(uid('pli'), pl.id, String(body.videoId));
      return sendJson(res, 200, { saved: true });
    }

    // 19. Creator Studio Dashboard & Monetization
    if (method === 'GET' && pathname === '/api/studio/overview') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const channel = db.prepare('SELECT * FROM channels WHERE owner_user_id = ?').get(user.id) as any;
      const profile = db.prepare('SELECT * FROM creator_profiles WHERE user_id = ?').get(user.id) as any;
      const videos = db.prepare('SELECT id, title, visibility, status, is_short, views_count, likes_count, comments_count, file_size_bytes, created_at FROM videos WHERE owner_user_id = ? ORDER BY created_at DESC').all(user.id);
      const balance = db.prepare('SELECT * FROM creator_balances WHERE creator_user_id = ?').get(user.id);
      const revenueRecords = db.prepare('SELECT * FROM revenue_records WHERE creator_user_id = ? ORDER BY created_at DESC LIMIT 30').all(user.id);
      const payouts = db.prepare('SELECT * FROM payout_requests WHERE creator_user_id = ? ORDER BY created_at DESC LIMIT 20').all(user.id);
      const eligibility = computeEligibility(user.id);
      const revenueShares = getSetting('revenue_shares', DEFAULT_SETTINGS.revenue_shares);
      return sendJson(res, 200, { channel, profile, videos, balance, revenueRecords, payouts, eligibility, revenueShares });
    }

    if (method === 'POST' && pathname === '/api/studio/monetization/apply') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const eligibility = computeEligibility(user.id);
      const channel = db.prepare('SELECT id FROM channels WHERE owner_user_id = ?').get(user.id) as any;
      if (!eligibility.eligible) {
        return sendJson(res, 400, { error: 'Eligibility thresholds not met yet.', eligibility });
      }
      const appId = uid('map');
      db.prepare(
        'INSERT INTO monetization_applications (id, user_id, channel_id, option_matched, subscribers_snapshot, watch_hours_snapshot, shorts_views_snapshot) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(appId, user.id, channel.id, eligibility.optionMatched, eligibility.subscribers, eligibility.watchHours12m, eligibility.shortsViews90d);
      db.prepare("UPDATE creator_profiles SET monetization_status = 'pending', updated_at = datetime('now') WHERE user_id = ?").run(user.id);
      queueOwnerNotification('monetization_applied', `Monetization application: ${user.display_name}`, `Matched ${eligibility.optionMatched}`, { userId: user.id, appId });
      return sendJson(res, 201, { id: appId, status: 'pending', optionMatched: eligibility.optionMatched });
    }

    if (method === 'POST' && pathname === '/api/studio/payouts') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const body = await parseJsonBody(req);
      const amountCents = Math.round(Number(body.amountCents || 0));
      const maskedRef = String(body.payoutMethodMasked || '').trim();
      const bal = db.prepare('SELECT available_cents FROM creator_balances WHERE creator_user_id = ?').get(user.id) as any;
      if (!maskedRef || !maskedRef.includes('****')) {
        return sendJson(res, 400, { error: 'Provide a masked payout reference only (e.g. BANK ****1234). Never send raw account numbers.' });
      }
      if (amountCents <= 0 || !bal || amountCents > bal.available_cents) {
        return sendJson(res, 400, { error: 'Insufficient verified available balance. Zero fake payouts allowed.' });
      }
      const payoutId = uid('pay');
      db.prepare('INSERT INTO payout_requests (id, creator_user_id, amount_cents, payout_method_masked) VALUES (?, ?, ?, ?)').run(payoutId, user.id, amountCents, maskedRef);
      db.prepare('UPDATE creator_balances SET available_cents = available_cents - ?, pending_cents = pending_cents + ? WHERE creator_user_id = ?').run(amountCents, amountCents, user.id);
      queueOwnerNotification('payout_requested', `Payout requested by ${user.display_name}`, `Amount: ${amountCents} cents`, { payoutId, userId: user.id });
      return sendJson(res, 201, { id: payoutId, status: 'pending_review' });
    }

    // 20. AI Creator Assistant (Free local fallback when no LLM API key configured)
    if (method === 'POST' && pathname === '/api/ai/assistant') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const body = await parseJsonBody(req);
      const topic = String(body.topic || '').trim();
      const category = String(body.category || 'General');
      if (!topic) return sendJson(res, 400, { error: 'topic is required.' });
      const slugTags = topic.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(Boolean).slice(0, 6);
      return sendJson(res, 200, {
        provider: process.env.AI_PROVIDER_API_KEY ? 'configured_llm' : 'local_fallback',
        requiresCreatorReview: true,
        titles: [
          `${topic} — Complete Guide (${new Date().getFullYear()})`,
          `How ${topic} Actually Works | ${category} Deep Dive`,
          `${topic}: 5 Key Takeaways You Need to Know`,
        ],
        description: `In this ${category.toLowerCase()} video, we explore ${topic}. Subscribe for more original videos on NEXTUBE — Your Videos. Your World.\n\nChapters:\n00:00 Intro\n00:30 Overview\n02:00 Key Insights\n04:00 Summary`,
        tags: [...new Set(['nextube', category.toLowerCase(), ...slugTags])],
        thumbnailIdeas: [
          `High-contrast red/black background with bold 3-word headline about "${topic}"`,
          'Split before/after frame with expressive reaction close-up',
          'Minimalist icon focal point with clean white typography',
        ],
      });
    }

    // 20b. Live Streaming (RTMP/HLS scaffold — honest awaiting_provider until ingest server configured)
    if (method === 'GET' && pathname === '/api/live') {
      const streams = db.prepare(
        `SELECT l.id, l.title, l.description, l.category, l.status, l.hls_playback_url, l.viewer_count, l.started_at, l.created_at,
                c.name AS channel_name, c.handle AS channel_handle
         FROM live_streams l
         LEFT JOIN channels c ON c.id = l.channel_id
         WHERE l.status IN ('live', 'scheduled')
         ORDER BY CASE l.status WHEN 'live' THEN 0 ELSE 1 END, l.created_at DESC
         LIMIT 50`,
      ).all();
      return sendJson(res, 200, {
        streams,
        provider: getProviderReadiness().liveStreaming,
      });
    }

    if (method === 'GET' && pathname === '/api/live/mine') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const streams = db.prepare(
        'SELECT * FROM live_streams WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 50',
      ).all(user.id);
      return sendJson(res, 200, {
        streams,
        provider: getProviderReadiness().liveStreaming,
      });
    }

    if (method === 'POST' && pathname === '/api/live/create') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required to create a live stream.' });
      const body = await parseJsonBody(req);
      const title = String(body.title || '').trim();
      if (!title) return sendJson(res, 400, { error: 'Stream title is required.' });
      const channel = db.prepare('SELECT id FROM channels WHERE owner_user_id = ?').get(user.id) as { id: string } | undefined;
      const id = uid('liv');
      const streamKey = `nxt_live_${crypto.randomBytes(12).toString('hex')}`;
      const rtmpIngest = (process.env.LIVE_RTMP_INGEST_URL || '').trim().replace(/\/+$/, '') || null;
      const hlsBase = (process.env.LIVE_HLS_BASE_URL || '').trim().replace(/\/+$/, '') || null;
      const hlsPlaybackUrl = hlsBase ? `${hlsBase}/${id}/index.m3u8` : null;
      db.prepare(
        `INSERT INTO live_streams (id, owner_user_id, channel_id, title, description, category, status, stream_key, rtmp_ingest_url, hls_playback_url)
         VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
      ).run(
        id,
        user.id,
        channel?.id || null,
        title.slice(0, 140),
        String(body.description || '').slice(0, 1000),
        String(body.category || 'General'),
        streamKey,
        rtmpIngest,
        hlsPlaybackUrl,
      );
      audit(user.id, 'live_stream_created', 'live_stream', id, { title }, ip);
      const readiness = getProviderReadiness().liveStreaming;
      return sendJson(res, 201, {
        id,
        title,
        status: 'scheduled',
        streamKey,
        rtmpIngestUrl: rtmpIngest,
        hlsPlaybackUrl,
        provider: readiness,
      });
    }

    const liveActionMatch = pathname.match(/^\/api\/live\/([^/]+)\/(start|end)$/);
    if (method === 'POST' && liveActionMatch) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const [, streamId, action] = liveActionMatch;
      const stream = db.prepare('SELECT * FROM live_streams WHERE id = ?').get(streamId) as any;
      if (!stream) return sendJson(res, 404, { error: 'Live stream not found.' });
      if (stream.owner_user_id !== user.id && !isAdminUser(user)) {
        return sendJson(res, 403, { error: 'Not authorized to manage this stream.' });
      }
      if (action === 'start') {
        db.prepare("UPDATE live_streams SET status = 'live', started_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(streamId);
        audit(user.id, 'live_stream_started', 'live_stream', streamId, {}, ip);
        return sendJson(res, 200, { id: streamId, status: 'live', provider: getProviderReadiness().liveStreaming });
      } else {
        db.prepare("UPDATE live_streams SET status = 'ended', ended_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(streamId);
        audit(user.id, 'live_stream_ended', 'live_stream', streamId, {}, ip);
        return sendJson(res, 200, { id: streamId, status: 'ended' });
      }
    }

    // 21. AI Recruitment Agent & Unsubscribe
    if (method === 'GET' && pathname === '/api/recruitment/providers') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const settings = getSetting('recruitment', DEFAULT_SETTINGS.recruitment);
      return sendJson(res, 200, { ...getProviderReadiness(), dailyLimit: settings?.daily_limit ?? 50 });
    }

    if (method === 'GET' && pathname === '/api/recruitment/candidates') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const candidates = db.prepare('SELECT * FROM recruitment_candidates ORDER BY score DESC, created_at DESC LIMIT 200').all();
      const invitations = db.prepare('SELECT * FROM creator_invitations ORDER BY created_at DESC LIMIT 200').all();
      const settings = getSetting('recruitment', DEFAULT_SETTINGS.recruitment);
      const dailyLimit = Number(settings?.daily_limit ?? 50);
      const pendingRow = db.prepare(
        `SELECT COUNT(*) AS cnt FROM creator_invitations i
         JOIN recruitment_candidates c ON c.id = i.candidate_id
         WHERE i.delivery_status IN ('queued', 'awaiting_provider') AND c.consent_verified = 1 AND c.unsubscribed = 0`,
      ).get() as { cnt: number };
      const sentTodayRow = db.prepare(
        `SELECT COUNT(*) AS cnt FROM creator_invitations
         WHERE delivery_status = 'sent' AND sent_at >= date('now')`,
      ).get() as { cnt: number };
      const sentToday = Number(sentTodayRow?.cnt ?? 0);
      return sendJson(res, 200, {
        candidates,
        invitations,
        providers: getProviderReadiness(),
        settings,
        queueStats: {
          pending: Number(pendingRow?.cnt ?? 0),
          sentToday,
          dailyLimit,
          remainingDailyQuota: Math.max(0, dailyLimit - sentToday),
        },
      });
    }

    if (method === 'POST' && pathname === '/api/recruitment/invite') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const body = await parseJsonBody(req);
      const outcome = await createCandidateAndInvite(user.id, body, ip);
      if (!outcome.ok) return sendJson(res, outcome.status, { error: outcome.error, code: outcome.code });
      return sendJson(res, 201, {
        candidateId: outcome.candidateId,
        invitationId: outcome.invitationId,
        referralCode: outcome.referralCode,
        referralUrl: outcome.referralUrl,
        channel: outcome.channel,
        deliveryStatus: outcome.deliveryStatus,
        providerMessageId: outcome.providerMessageId,
        providerError: outcome.providerError,
      });
    }

    if (method === 'POST' && pathname === '/api/recruitment/invite-batch') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const body = await parseJsonBody(req);
      const rows = Array.isArray(body.candidates) ? body.candidates : [];
      const batchConsent = body.consentVerified === true;
      const sendNow = body.sendNow === true;

      if (!rows.length) return sendJson(res, 400, { error: 'Provide at least one candidate row.' });
      if (rows.length > 200) return sendJson(res, 400, { error: 'Batch limit is 200 candidates per request.' });
      if (!batchConsent && !rows.every((r: any) => r?.consentVerified === true)) {
        return sendJson(res, 400, { error: 'Explicit consentVerified=true is required for batch invites. Unsolicited bulk outreach is blocked.' });
      }

      const summary = {
        total: rows.length,
        created: 0,
        sent: 0,
        queued: 0,
        awaitingProvider: 0,
        duplicates: 0,
        unsubscribed: 0,
        invalid: 0,
        failed: 0,
      };
      const results: any[] = [];

      for (const row of rows) {
        const outcome = await createCandidateAndInvite(
          user.id,
          { ...row, consentVerified: batchConsent || row?.consentVerified === true, sendNow },
          ip,
        );
        if (outcome.ok) {
          summary.created++;
          if (outcome.deliveryStatus === 'sent') summary.sent++;
          else if (outcome.deliveryStatus === 'queued') summary.queued++;
          else if (outcome.deliveryStatus === 'failed') summary.failed++;
          else summary.awaitingProvider++;
          results.push({
            handle: String(row?.handle || ''),
            ok: true,
            referralCode: outcome.referralCode,
            deliveryStatus: outcome.deliveryStatus,
            channel: outcome.channel,
            providerError: outcome.providerError,
          });
        } else {
          if (outcome.code === 'duplicate') summary.duplicates++;
          else if (outcome.code === 'unsubscribed') summary.unsubscribed++;
          else summary.invalid++;
          results.push({
            handle: String(row?.handle || ''),
            ok: false,
            code: outcome.code,
            error: outcome.error,
          });
        }
      }

      audit(user.id, 'recruitment_batch_invite_created', 'recruitment_batch', null, summary, ip);
      return sendJson(res, 200, { summary, results });
    }

    if (method === 'POST' && pathname === '/api/recruitment/opt-in') {
      if (!checkRateLimit(`optin:${ip}`, 20)) {
        return sendJson(res, 429, { error: 'Too many invite requests from this IP. Please try again shortly.' });
      }
      const body = await parseJsonBody(req);
      const consentVerified = body.consentVerified === true;
      const requestedChannel = String(body.channel || 'email').toLowerCase();
      const email = String(body.publicContactEmail || body.email || '').trim().toLowerCase();
      const whatsapp = String(body.whatsappOptInNumber || body.whatsapp || '').trim();
      if (!consentVerified) {
        return sendJson(res, 400, { error: 'Explicit opt-in consent is required to receive a creator invite.' });
      }
      if (requestedChannel === 'email' && !email) {
        return sendJson(res, 400, { error: 'Email address is required for email invites.' });
      }
      if (requestedChannel === 'whatsapp' && !whatsapp) {
        return sendJson(res, 400, { error: 'WhatsApp number is required for WhatsApp opt-in invites.' });
      }
      const outcome = await createCandidateAndInvite(
        null,
        {
          handle: body.handle,
          displayName: body.displayName || body.handle,
          platform: body.platform || 'youtube',
          country: body.country || 'IN',
          language: body.language || 'en',
          category: body.category || 'Creator',
          channel: requestedChannel === 'whatsapp' ? 'whatsapp' : requestedChannel === 'referral' ? 'referral' : 'email',
          publicContactEmail: email || undefined,
          whatsappOptInNumber: whatsapp || undefined,
          consentVerified: true,
          sendNow: true,
        },
        ip,
      );
      if (!outcome.ok) return sendJson(res, outcome.status, { error: outcome.error, code: outcome.code });
      return sendJson(res, 201, {
        candidateId: outcome.candidateId,
        invitationId: outcome.invitationId,
        referralCode: outcome.referralCode,
        referralUrl: outcome.referralUrl,
        channel: outcome.channel,
        deliveryStatus: outcome.deliveryStatus,
        providerError: outcome.providerError,
      });
    }

    if (method === 'POST' && pathname === '/api/recruitment/dispatch-queue') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const body = await parseJsonBody(req);
      const settings = getSetting('recruitment', DEFAULT_SETTINGS.recruitment);
      const dailyLimit = Math.max(1, Number(settings?.daily_limit ?? 50));
      const sentTodayRow = db.prepare(
        `SELECT COUNT(*) AS cnt FROM creator_invitations
         WHERE delivery_status = 'sent' AND sent_at >= date('now')`,
      ).get() as { cnt: number };
      const sentToday = Number(sentTodayRow?.cnt ?? 0);
      const remainingDailyQuota = Math.max(0, dailyLimit - sentToday);
      const pendingRows = db.prepare(
        `SELECT i.id AS invitation_id, i.channel, i.template_subject, i.template_body,
                c.id AS candidate_id, c.handle, c.public_contact_email, c.whatsapp_opt_in_number
         FROM creator_invitations i
         JOIN recruitment_candidates c ON c.id = i.candidate_id
         WHERE i.delivery_status IN ('queued', 'awaiting_provider')
           AND c.consent_verified = 1
           AND c.unsubscribed = 0
         ORDER BY c.score DESC, i.created_at ASC
         LIMIT 200`,
      ).all() as any[];

      const readiness = getProviderReadiness();
      if (!readiness.email.configured && !readiness.whatsapp.configured) {
        return sendJson(res, 200, {
          sent: 0,
          failed: 0,
          skipped: 0,
          pending: pendingRows.length,
          sentToday,
          dailyLimit,
          remainingDailyQuota,
          awaitingProvider: true,
          message: 'No live messaging provider configured. Set ENABLE_PAID_SERVICES=true and Email/WhatsApp provider credentials to dispatch queued opt-in invites.',
          readiness,
        });
      }

      const maxBatch = Math.min(
        Math.max(1, Number(body?.limit ?? 20)),
        remainingDailyQuota,
        pendingRows.length,
      );
      let sent = 0;
      let failed = 0;
      let skipped = 0;

      for (let idx = 0; idx < maxBatch; idx++) {
        const row = pendingRows[idx];
        if (row.channel === 'email' && readiness.email.configured && row.public_contact_email) {
          const outcome = await sendEmailViaProvider({
            to: row.public_contact_email,
            subject: row.template_subject,
            text: row.template_body,
          });
          if (outcome.status === 'sent') {
            sent++;
            db.prepare("UPDATE creator_invitations SET delivery_status = 'sent', provider_message_id = ?, sent_at = datetime('now') WHERE id = ?")
              .run(outcome.providerMessageId || null, row.invitation_id);
            db.prepare("UPDATE recruitment_candidates SET status = 'invited', updated_at = datetime('now') WHERE id = ?")
              .run(row.candidate_id);
          } else {
            failed++;
            db.prepare("UPDATE creator_invitations SET delivery_status = 'failed' WHERE id = ?").run(row.invitation_id);
            db.prepare("UPDATE recruitment_candidates SET status = 'bounced', updated_at = datetime('now') WHERE id = ?").run(row.candidate_id);
          }
        } else if (row.channel === 'whatsapp' && readiness.whatsapp.configured && row.whatsapp_opt_in_number) {
          const outcome = await sendWhatsAppViaProvider({
            to: row.whatsapp_opt_in_number,
            body: row.template_body,
          });
          if (outcome.status === 'sent') {
            sent++;
            db.prepare("UPDATE creator_invitations SET delivery_status = 'sent', provider_message_id = ?, sent_at = datetime('now') WHERE id = ?")
              .run(outcome.providerMessageId || null, row.invitation_id);
            db.prepare("UPDATE recruitment_candidates SET status = 'invited', updated_at = datetime('now') WHERE id = ?")
              .run(row.candidate_id);
          } else {
            failed++;
            db.prepare("UPDATE creator_invitations SET delivery_status = 'failed' WHERE id = ?").run(row.invitation_id);
            db.prepare("UPDATE recruitment_candidates SET status = 'bounced', updated_at = datetime('now') WHERE id = ?").run(row.candidate_id);
          }
        } else {
          skipped++;
        }
      }

      const remainingPending = Math.max(0, pendingRows.length - sent - failed);
      audit(user.id, 'recruitment_queue_dispatched', 'recruitment_queue', null, { sent, failed, skipped, pending: remainingPending }, ip);
      return sendJson(res, 200, {
        sent,
        failed,
        skipped,
        pending: remainingPending,
        sentToday: sentToday + sent,
        dailyLimit,
        remainingDailyQuota: Math.max(0, dailyLimit - (sentToday + sent)),
        awaitingProvider: false,
        readiness,
      });
    }

    if (method === 'POST' && pathname === '/api/unsubscribe') {
      const body = await parseJsonBody(req);
      const contact = String(body.contact || '').trim().toLowerCase();
      if (!contact) return sendJson(res, 400, { error: 'Email or phone contact required.' });
      db.prepare('INSERT OR IGNORE INTO unsubscribe_list (id, contact_value, channel, reason) VALUES (?, ?, ?, ?)').run(uid('uns'), contact, String(body.channel || 'email'), String(body.reason || 'user_request'));
      db.prepare("UPDATE recruitment_candidates SET unsubscribed = 1, status = 'unsubscribed' WHERE public_contact_email = ? OR whatsapp_opt_in_number = ?").run(contact, contact);
      return sendJson(res, 200, { ok: true, message: 'Contact unsubscribed from all future invitations.' });
    }

    // 22. Copyright report
    if (method === 'POST' && pathname === '/api/copyright-reports') {
      const body = await parseJsonBody(req);
      const user = getAuthUser(req);
      if (!body.videoId || !body.reporterEmail || !body.claimantName || !body.reason) {
        return sendJson(res, 400, { error: 'videoId, reporterEmail, claimantName, and reason are required.' });
      }
      const id = uid('cpr');
      db.prepare('INSERT INTO copyright_reports (id, video_id, reporter_user_id, reporter_email, claimant_name, reason, evidence_url) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, String(body.videoId), user?.id || null, String(body.reporterEmail), String(body.claimantName), String(body.reason), body.evidenceUrl || null);
      queueOwnerNotification('copyright_report', `Copyright report on video ${body.videoId}`, String(body.reason).slice(0, 200), { reportId: id });
      return sendJson(res, 201, { id, status: 'open' });
    }

    // 23. Advertiser Portal
    if (method === 'GET' && pathname === '/api/advertiser/campaigns') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const adv = db.prepare('SELECT * FROM advertisers WHERE user_id = ?').get(user.id) as any;
      const campaigns = adv ? db.prepare('SELECT * FROM ad_campaigns WHERE advertiser_id = ? ORDER BY created_at DESC').all(adv.id) : [];
      return sendJson(res, 200, { advertiser: adv || null, campaigns });
    }

    if (method === 'POST' && pathname === '/api/advertiser/campaigns') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Login required.' });
      const body = await parseJsonBody(req);
      let adv = db.prepare('SELECT * FROM advertisers WHERE user_id = ?').get(user.id) as any;
      if (!adv) {
        const advId = uid('adv');
        db.prepare('INSERT INTO advertisers (id, user_id, company_name, country, website_url) VALUES (?, ?, ?, ?, ?)').run(advId, user.id, String(body.companyName || user.display_name), String(body.country || user.country), body.websiteUrl || null);
        adv = { id: advId };
      }
      const campId = uid('cmp');
      const format = ['pre_roll', 'mid_roll', 'post_roll', 'display', 'shorts'].includes(body.format) ? body.format : 'pre_roll';
      db.prepare(
        'INSERT INTO ad_campaigns (id, advertiser_id, name, format, budget_cents, currency, target_countries_json, target_languages_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(campId, adv.id, String(body.name || 'Untitled Campaign'), format, Math.max(0, Number(body.budgetCents || 0)), String(body.currency || 'USD'), JSON.stringify(body.targetCountries || ['IN']), JSON.stringify(body.targetLanguages || ['en']));
      return sendJson(res, 201, { id: campId, status: 'pending_approval' });
    }

    // 24. Owner Admin Control Center
    if (method === 'GET' && pathname === '/api/admin/overview') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Owner/Admin role required.' });
      const stats = {
        totalUsers: (db.prepare('SELECT COUNT(*) AS c FROM users').get() as any).c,
        totalCreators: (db.prepare("SELECT COUNT(*) AS c FROM users WHERE role IN ('creator','super_admin')").get() as any).c,
        totalChannels: (db.prepare('SELECT COUNT(*) AS c FROM channels').get() as any).c,
        totalVideos: (db.prepare('SELECT COUNT(*) AS c FROM videos WHERE is_short = 0').get() as any).c,
        totalShorts: (db.prepare('SELECT COUNT(*) AS c FROM videos WHERE is_short = 1').get() as any).c,
        totalViews: (db.prepare('SELECT COALESCE(SUM(views_count),0) AS s FROM videos').get() as any).s,
        verifiedRevenueCents: (db.prepare("SELECT COALESCE(SUM(gross_amount_cents),0) AS s FROM revenue_records WHERE status = 'finalized'").get() as any).s,
        pendingPayoutsCents: (db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS s FROM payout_requests WHERE status IN ('pending_review','approved','awaiting_provider')").get() as any).s,
      };
      return sendJson(res, 200, {
        stats,
        settings: {
          revenue_shares: getSetting('revenue_shares', DEFAULT_SETTINGS.revenue_shares),
          monetization_eligibility: getSetting('monetization_eligibility', DEFAULT_SETTINGS.monetization_eligibility),
          recruitment: getSetting('recruitment', DEFAULT_SETTINGS.recruitment),
          owner_notifications: getSetting('owner_notifications', DEFAULT_SETTINGS.owner_notifications),
        },
        monetizationApplications: db.prepare('SELECT * FROM monetization_applications ORDER BY created_at DESC LIMIT 30').all(),
        payoutRequests: db.prepare('SELECT * FROM payout_requests ORDER BY created_at DESC LIMIT 30').all(),
        copyrightReports: db.prepare('SELECT * FROM copyright_reports ORDER BY created_at DESC LIMIT 30').all(),
        ownerNotifications: db.prepare("SELECT * FROM notifications WHERE audience = 'owner' ORDER BY created_at DESC LIMIT 30").all(),
        auditLogs: db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40').all(),
      });
    }

    if (method === 'PATCH' && pathname === '/api/admin/settings') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const body = await parseJsonBody(req);
      const allowed = ['revenue_shares', 'monetization_eligibility', 'recruitment', 'owner_notifications'];
      for (const key of allowed) {
        if (body[key] && typeof body[key] === 'object') {
          db.prepare("INSERT INTO system_settings (key, value_json, updated_by_user_id, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by_user_id = excluded.updated_by_user_id, updated_at = datetime('now')").run(key, JSON.stringify(body[key]), user.id);
        }
      }
      audit(user.id, 'admin_settings_updated', 'system_settings', null, { keys: Object.keys(body) }, ip);
      return sendJson(res, 200, { ok: true });
    }

    // 24a. Multi-Cloud Storage Status & SQLite Snapshot Backup (Admin-only)
    if (method === 'GET' && pathname === '/api/admin/storage/status') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      return sendJson(res, 200, getMultiCloudStatus(ENABLE_PAID_SERVICES));
    }

    if (method === 'POST' && pathname === '/api/admin/backup/snapshot') {
      const user = getAuthUser(req);
      if (!isAdminUser(user)) return sendJson(res, 403, { error: 'Admin access required.' });
      const result = await backupSqliteSnapshot({
        enablePaidServices: ENABLE_PAID_SERVICES,
        dbPath: DB_PATH,
      });
      if (!result.ok && result.status === 'awaiting_provider') {
        return sendJson(res, 503, {
          awaitingProvider: true,
          ...result,
          error: 'No cloud storage provider configured yet. Configure Cloudflare R2, S3/Backblaze/Wasabi, or Supabase Storage keys in Render Environment.',
        });
      }
      if (!result.ok) {
        return sendJson(res, 502, result);
      }
      audit(user.id, 'db_snapshot_uploaded', 'backup', result.key, { provider: result.provider, bytes: result.bytes }, ip);
      return sendJson(res, 200, result);
    }

    // 24b. Payments Config (Safe public UPI + Razorpay status) & Razorpay Order/Verify
    if (method === 'GET' && pathname === '/api/payments/config') {
      const rzpKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
      const rzpSecretPresent = Boolean((process.env.RAZORPAY_KEY_SECRET || '').trim());
      const rzpConfigured = Boolean(ENABLE_PAID_SERVICES && rzpKeyId && rzpSecretPresent);
      const upiId = (process.env.UPI_ID || '').trim();
      const upiPayeeName = (process.env.UPI_PAYEE_NAME || 'NEXTUBE').trim();
      return sendJson(res, 200, {
        paidServicesEnabled: ENABLE_PAID_SERVICES,
        razorpay: {
          configured: rzpConfigured,
          status: rzpConfigured ? 'configured' : 'awaiting_provider',
          keyId: rzpConfigured ? rzpKeyId : null,
        },
        upi: {
          enabled: Boolean(upiId),
          upiId: upiId || null,
          payeeName: upiPayeeName,
        },
      });
    }

    if (method === 'POST' && pathname === '/api/payments/razorpay/order') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required to create a payment order.' });
      const rzpKeyId = (process.env.RAZORPAY_KEY_ID || '').trim();
      const rzpSecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
      if (!ENABLE_PAID_SERVICES || !rzpKeyId || !rzpSecret) {
        return sendJson(res, 503, {
          awaitingProvider: true,
          error: 'Razorpay credentials not configured yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on Render.',
        });
      }
      const body = await parseJsonBody(req);
      const amountInr = Number(body.amountInr || 99);
      if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 100000) {
        return sendJson(res, 400, { error: 'Invalid payment amount (INR).' });
      }
      const amountPaise = Math.round(amountInr * 100);
      const authHeader = `Basic ${Buffer.from(`${rzpKeyId}:${rzpSecret}`).toString('base64')}`;
      const resp = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: uid('rcp'),
          notes: { userId: user.id, plan: String(body.plan || 'premium_monthly') },
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as any;
      if (!resp.ok || !data?.id) {
        return sendJson(res, 502, { error: data?.error?.description || 'Failed to create Razorpay order.' });
      }
      return sendJson(res, 201, {
        orderId: data.id,
        amountPaise: data.amount,
        currency: data.currency,
        keyId: rzpKeyId,
      });
    }

    if (method === 'POST' && pathname === '/api/payments/razorpay/verify') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      const rzpSecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
      if (!ENABLE_PAID_SERVICES || !rzpSecret) {
        return sendJson(res, 503, { error: 'Razorpay is not configured.' });
      }
      const body = await parseJsonBody(req);
      const orderId = String(body.razorpay_order_id || '');
      const paymentId = String(body.razorpay_payment_id || '');
      const signature = String(body.razorpay_signature || '');
      if (!orderId || !paymentId || !signature) {
        return sendJson(res, 400, { error: 'Missing Razorpay verification parameters.' });
      }
      const expected = crypto.createHmac('sha256', rzpSecret).update(`${orderId}|${paymentId}`).digest('hex');
      const ok = signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
      if (!ok) {
        audit(user.id, 'razorpay_signature_failed', 'payment', orderId, {}, ip);
        return sendJson(res, 401, { error: 'Invalid Razorpay signature.' });
      }
      db.prepare('UPDATE users SET premium_active = 1 WHERE id = ?').run(user.id);
      db.prepare(
        'INSERT OR IGNORE INTO payment_transactions (id, user_id, type, amount_cents, currency, provider, provider_tx_id, status, webhook_verified, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
      ).run(uid('ptx'), user.id, 'premium_subscription', Number(body.amountPaise || 0), 'INR', 'razorpay', paymentId, 'succeeded', JSON.stringify({ orderId, paymentId }));
      audit(user.id, 'razorpay_payment_verified', 'payment', paymentId, { orderId }, ip);
      return sendJson(res, 200, { ok: true, verified: true, premiumActive: true, paymentId });
    }

    // 25. Verified HMAC Payment Webhook
    if (method === 'POST' && pathname === '/api/webhooks/payments') {
      const raw = await parseRawBody(req);
      const sig = String(req.headers['x-nextube-signature'] || '');
      const expected = crypto.createHmac('sha256', PAYMENT_WEBHOOK_SECRET).update(raw).digest('hex');
      const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
      if (!ok) {
        audit(null, 'webhook_signature_failed', 'payment_webhook', null, {}, ip);
        return sendJson(res, 401, { error: 'Invalid webhook HMAC signature.' });
      }
      const event = JSON.parse(raw.toString('utf8'));
      const txId = String(event.providerTxId || uid('tx'));
      db.prepare(
        'INSERT OR IGNORE INTO payment_transactions (id, user_id, type, amount_cents, currency, provider, provider_tx_id, status, webhook_verified, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
      ).run(uid('ptx'), event.userId || null, event.type || 'super_thanks', Number(event.amountCents || 0), event.currency || 'USD', event.provider || 'webhook', txId, event.status || 'succeeded', JSON.stringify(event));
      return sendJson(res, 200, { ok: true, verified: true, providerTxId: txId });
    }

    return sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
  } catch (err: any) {
    console.error('[NEXTUBE API]', err);
    return sendJson(res, 500, { error: err?.message || 'Internal server error' });
  }
});

function autoBootstrapOwnerFromEnv() {
  const email = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD || '';
  if (!email || !email.includes('@') || password.length < 8) return;
  const existingOwner = db.prepare("SELECT user_id FROM admin_users WHERE admin_role = 'super_admin' LIMIT 1").get();
  if (existingOwner) return;
  const existingUser = db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(email);
  if (existingUser) return;

  const displayName = (process.env.OWNER_DISPLAY_NAME || 'NEXTUBE Owner').trim();
  const handle = sanitizeHandle(process.env.OWNER_USERNAME || email.split('@')[0]);
  const userId = uid('usr');
  const channelId = uid('chn');
  db.prepare(
    'INSERT INTO users (id, email, password_hash, display_name, username, role, country, language, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
  ).run(userId, email, hashPassword(password), displayName, handle, 'super_admin', 'IN', 'en');
  db.prepare(
    'INSERT INTO admin_users (user_id, admin_role, permissions_json, granted_by) VALUES (?, ?, ?, ?)',
  ).run(userId, 'super_admin', '["*"]', 'env_bootstrap');
  db.prepare(
    'INSERT INTO creator_profiles (user_id, verified_badge, verification_status) VALUES (?, 1, ?)',
  ).run(userId, 'verified');
  db.prepare(
    'INSERT INTO channels (id, owner_user_id, handle, name, description, country, language, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
  ).run(channelId, userId, handle, `${displayName} Official`, 'Official NEXTUBE Owner Channel', 'IN', 'en');
  db.prepare('INSERT INTO creator_balances (creator_user_id) VALUES (?)').run(userId);
  db.prepare('INSERT INTO playlists (id, user_id, title, is_system, system_type) VALUES (?, ?, ?, 1, ?)').run(uid('pll'), userId, 'Watch Later', 'watch_later');
  audit(userId, 'owner_env_bootstrap', 'user', userId, { email }, 'system');
  console.log(`Auto-bootstrapped Owner Super Admin from env (${handle})`);
}

autoBootstrapOwnerFromEnv();

server.listen(PORT, HOST, () => {
  console.log(`NEXTUBE API listening on http://${HOST}:${PORT} (paidServicesEnabled=${ENABLE_PAID_SERVICES})`);
});
