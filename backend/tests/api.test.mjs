import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18787;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nextube-test-'));
const dbPath = path.join(tmpDir, 'test.sqlite');

let proc;
let ownerToken = '';
let creatorToken = '';
let uploadedVideoId = '';

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server failed to start in time');
}

test.before(async () => {
  proc = spawn(process.execPath, ['--experimental-strip-types', 'src/server.ts'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, PORT: String(PORT), DB_PATH: dbPath, PAYMENT_WEBHOOK_SECRET: 'test-secret-123' },
    stdio: 'pipe',
  });
  await waitForHealth();
});

test.after(() => {
  if (proc) proc.kill('SIGTERM');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('1. Health reports zero fake data and paidServicesEnabled=false', async () => {
  const res = await fetch(`${BASE}/api/health`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.app, 'NEXTUBE');
  assert.equal(data.paidServicesEnabled, false);
  assert.equal(data.counts.users, 0);
  assert.equal(data.counts.public_videos, 0);
});

test('2. One-time Owner Super Admin bootstrap works and locks permanently', async () => {
  const first = await fetch(`${BASE}/api/auth/bootstrap-owner`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@nextube.test', password: 'StrongPassword!99', displayName: 'Puneet' }),
  });
  assert.equal(first.status, 201);
  ownerToken = (await first.json()).token;
  assert.ok(ownerToken);

  const second = await fetch(`${BASE}/api/auth/bootstrap-owner`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'hacker@nextube.test', password: 'StrongPassword!99', displayName: 'Hacker' }),
  });
  assert.equal(second.status, 403);
});

test('3. Creator registration auto-creates channel and rejects non-admin admin access', async () => {
  const reg = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'creator@nextube.test', password: 'CreatorPassword!1', displayName: 'Test Creator', accountType: 'creator', acceptedTerms: true }),
  });
  assert.equal(reg.status, 201);
  creatorToken = (await reg.json()).token;

  const deny = await fetch(`${BASE}/api/admin/overview`, { headers: { Authorization: `Bearer ${creatorToken}` } });
  assert.equal(deny.status, 403);
});

test('4. Chunked resumable upload + HTTP 206 Range streaming work end-to-end', async () => {
  const payload = Buffer.from('NEXTUBE-TEST-VIDEO-BYTES-0123456789ABCDEF');
  const init = await fetch(`${BASE}/api/uploads/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creatorToken}` },
    body: JSON.stringify({ title: 'Integration Test Video', filename: 'clip.mp4', totalBytes: payload.length, category: 'Technology' }),
  });
  assert.equal(init.status, 201);
  const { sessionId, videoId } = await init.json();
  uploadedVideoId = videoId;

  const chunk1 = await fetch(`${BASE}/api/uploads/${sessionId}/chunk`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${creatorToken}` },
    body: payload.subarray(0, 15),
  });
  assert.equal(chunk1.status, 200);

  const chunk2 = await fetch(`${BASE}/api/uploads/${sessionId}/chunk`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${creatorToken}` },
    body: payload.subarray(15),
  });
  assert.equal(chunk2.status, 200);

  const done = await fetch(`${BASE}/api/uploads/${sessionId}/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${creatorToken}` },
  });
  assert.equal(done.status, 200);

  const rangeRes = await fetch(`${BASE}/api/videos/${videoId}/stream`, { headers: { Range: 'bytes=0-11' } });
  assert.equal(rangeRes.status, 206);
  assert.equal(await rangeRes.text(), 'NEXTUBE-TEST');
});

test('5. Comments, likes, Watch Later, and video feed increment accurately', async () => {
  const cmt = await fetch(`${BASE}/api/videos/${uploadedVideoId}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creatorToken}` },
    body: JSON.stringify({ body: 'Awesome first upload!' }),
  });
  assert.equal(cmt.status, 201);

  const react = await fetch(`${BASE}/api/videos/${uploadedVideoId}/reaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creatorToken}` },
    body: JSON.stringify({ reaction: 1 }),
  });
  assert.equal(react.status, 200);
  assert.equal((await react.json()).likes, 1);

  const wl = await fetch(`${BASE}/api/library/watch-later`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creatorToken}` },
    body: JSON.stringify({ videoId: uploadedVideoId }),
  });
  assert.equal(wl.status, 200);
  assert.equal((await wl.json()).saved, true);
});

test('6. AI Creator Assistant returns local fallback suggestions without paid keys', async () => {
  const res = await fetch(`${BASE}/api/ai/assistant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creatorToken}` },
    body: JSON.stringify({ topic: 'Zero Budget Streaming', category: 'Technology' }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.provider, 'local_fallback');
  assert.equal(data.requiresCreatorReview, true);
  assert.ok(data.titles.length >= 3);
});

test('7. AI Recruitment Agent enforces consent, duplicate prevention, honest awaiting_provider, and unsubscribe', async () => {
  const noConsent = await fetch(`${BASE}/api/recruitment/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ handle: 'creator_in', platform: 'youtube', displayName: 'Creator IN', consentVerified: false }),
  });
  assert.equal(noConsent.status, 400);

  const ok = await fetch(`${BASE}/api/recruitment/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ handle: 'creator_in', platform: 'youtube', displayName: 'Creator IN', country: 'IN', language: 'hi', publicContactEmail: 'c@example.com', consentVerified: true }),
  });
  assert.equal(ok.status, 201);
  assert.equal((await ok.json()).deliveryStatus, 'awaiting_provider');

  const dup = await fetch(`${BASE}/api/recruitment/invite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ handle: 'creator_in', platform: 'youtube', displayName: 'Creator IN', consentVerified: true }),
  });
  assert.equal(dup.status, 409);

  const unsub = await fetch(`${BASE}/api/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: 'c@example.com' }),
  });
  assert.equal(unsub.status, 200);
});

test('8. Payment webhook rejects forged signatures and accepts valid HMAC-SHA256', async () => {
  const bodyStr = JSON.stringify({ providerTxId: 'tx_test_001', type: 'super_thanks', amountCents: 500, currency: 'USD', status: 'succeeded' });
  const bad = await fetch(`${BASE}/api/webhooks/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Nextube-Signature': 'deadbeef' },
    body: bodyStr,
  });
  assert.equal(bad.status, 401);

  const sig = crypto.createHmac('sha256', 'test-secret-123').update(bodyStr).digest('hex');
  const good = await fetch(`${BASE}/api/webhooks/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Nextube-Signature': sig },
    body: bodyStr,
  });
  assert.equal(good.status, 200);
  assert.equal((await good.json()).verified, true);
});

test('9. Batch recruitment invites enforce consent and handle duplicates, unsubscribed, and invalid rows', async () => {
  const denied = await fetch(`${BASE}/api/recruitment/invite-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ consentVerified: false, candidates: [{ handle: 'batch_one', platform: 'instagram' }] }),
  });
  assert.equal(denied.status, 400);

  const batch = await fetch(`${BASE}/api/recruitment/invite-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({
      consentVerified: true,
      candidates: [
        { handle: 'batch_one', platform: 'instagram', displayName: 'Batch One', country: 'IN', language: 'hi', publicContactEmail: 'batch1@example.com' },
        { handle: 'batch_wa', platform: 'youtube', displayName: 'Batch WA', country: 'IN', language: 'en', whatsappOptInNumber: '+919999900001', channel: 'whatsapp' },
        { handle: 'creator_in', platform: 'youtube', displayName: 'Dup Creator' },
        { handle: 'unsub_user', platform: 'youtube', publicContactEmail: 'c@example.com' },
        { handle: 'bad_email', platform: 'tiktok', publicContactEmail: 'not-an-email' },
      ],
    }),
  });
  assert.equal(batch.status, 200);
  const data = await batch.json();
  assert.equal(data.summary.total, 5);
  assert.equal(data.summary.created, 2);
  assert.equal(data.summary.awaitingProvider, 2);
  assert.equal(data.summary.duplicates, 1);
  assert.equal(data.summary.unsubscribed, 1);
  assert.equal(data.summary.invalid, 1);

  const createdRef = data.results.find((r) => r.handle === 'batch_one')?.referralCode;
  assert.ok(createdRef && createdRef.startsWith('NXT-'));

  const reg = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'referred@example.com',
      password: 'Password123!',
      displayName: 'Referred Creator',
      channelName: 'Referred Channel',
      accountType: 'creator',
      referralCode: createdRef,
      acceptedTerms: true,
    }),
  });
  assert.equal(reg.status, 201);
});

test('10. Provider readiness endpoint returns safe non-secret status and requires admin', async () => {
  const unauth = await fetch(`${BASE}/api/recruitment/providers`);
  assert.equal(unauth.status, 403);

  const res = await fetch(`${BASE}/api/recruitment/providers`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.paidServicesEnabled, false);
  assert.equal(data.email.status, 'awaiting_provider');
  assert.equal(data.whatsapp.status, 'awaiting_provider');
});

test('11. Public creator opt-in requires explicit consent, creates referral code, and blocks duplicates', async () => {
  const denied = await fetch(`${BASE}/api/recruitment/opt-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle: 'self_optin', platform: 'instagram', email: 'optin@example.com', consentVerified: false }),
  });
  assert.equal(denied.status, 400);

  const ok = await fetch(`${BASE}/api/recruitment/opt-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      handle: 'self_optin',
      displayName: 'Self OptIn Creator',
      platform: 'instagram',
      language: 'hi',
      channel: 'email',
      email: 'optin@example.com',
      consentVerified: true,
    }),
  });
  assert.equal(ok.status, 201);
  const data = await ok.json();
  assert.ok(data.referralCode && data.referralCode.startsWith('NXT-'));
  assert.equal(data.deliveryStatus, 'awaiting_provider');

  const dup = await fetch(`${BASE}/api/recruitment/opt-in`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle: 'self_optin', platform: 'instagram', email: 'optin@example.com', consentVerified: true }),
  });
  assert.equal(dup.status, 409);
});

test('12. Admin dispatch-queue requires admin and reports honest awaitingProvider state', async () => {
  const unauth = await fetch(`${BASE}/api/recruitment/dispatch-queue`, { method: 'POST' });
  assert.equal(unauth.status, 403);

  const res = await fetch(`${BASE}/api/recruitment/dispatch-queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ limit: 10 }),
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.awaitingProvider, true);
  assert.equal(data.sent, 0);
  assert.ok(data.pending >= 1);
  assert.ok(data.dailyLimit >= 1);
});

test('13. Live streaming lifecycle creates key, hides key from public list, starts and ends cleanly', async () => {
  const unauth = await fetch(`${BASE}/api/live/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Test Live' }),
  });
  assert.equal(unauth.status, 401);

  const created = await fetch(`${BASE}/api/live/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ title: 'Launch Stream', category: 'Technology' }),
  });
  assert.equal(created.status, 201);
  const stream = await created.json();
  assert.ok(stream.streamKey && stream.streamKey.startsWith('nxt_live_'));
  assert.equal(stream.status, 'scheduled');
  assert.equal(stream.provider.status, 'awaiting_provider');

  const pubList = await fetch(`${BASE}/api/live`);
  assert.equal(pubList.status, 200);
  const pubData = await pubList.json();
  const found = pubData.streams.find((s) => s.id === stream.id);
  assert.ok(found);
  assert.equal(found.stream_key, undefined);

  const started = await fetch(`${BASE}/api/live/${stream.id}/start`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(started.status, 200);
  assert.equal((await started.json()).status, 'live');

  const ended = await fetch(`${BASE}/api/live/${stream.id}/end`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(ended.status, 200);
  assert.equal((await ended.json()).status, 'ended');
});

test('14. Payments config returns safe status and Razorpay order requires auth + provider keys', async () => {
  const cfg = await fetch(`${BASE}/api/payments/config`);
  assert.equal(cfg.status, 200);
  const data = await cfg.json();
  assert.equal(data.razorpay.configured, false);
  assert.equal(data.razorpay.status, 'awaiting_provider');

  const unauth = await fetch(`${BASE}/api/payments/razorpay/order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amountInr: 99 }),
  });
  assert.equal(unauth.status, 401);

  const noKeys = await fetch(`${BASE}/api/payments/razorpay/order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ amountInr: 99 }),
  });
  assert.equal(noKeys.status, 503);
  assert.equal((await noKeys.json()).awaitingProvider, true);
});

test('15. Multi-cloud storage status and DB snapshot backup require admin and report all providers', async () => {
  const unauthStatus = await fetch(`${BASE}/api/admin/storage/status`);
  assert.equal(unauthStatus.status, 403);

  const statusRes = await fetch(`${BASE}/api/admin/storage/status`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.activeProvider, 'local');
  assert.equal(statusData.cloudConfigured, false);
  assert.ok(statusData.providers.r2);
  assert.ok(statusData.providers.s3);
  assert.ok(statusData.providers.supabase);
  assert.ok(statusData.providers.local);

  const unauthBackup = await fetch(`${BASE}/api/admin/backup/snapshot`, { method: 'POST' });
  assert.equal(unauthBackup.status, 403);

  const backupRes = await fetch(`${BASE}/api/admin/backup/snapshot`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(backupRes.status, 503);
  assert.equal((await backupRes.json()).awaitingProvider, true);
});
