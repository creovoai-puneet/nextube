import { useEffect, useState } from 'react';
import { Upload, Download, Radio, Send } from 'lucide-react';
import { api } from '../lib/api';
import { BackendConfigCard } from '../components/BackendConfigCard';

type ParsedCandidate = {
  handle: string;
  displayName: string;
  platform: string;
  country: string;
  language: string;
  publicContactEmail?: string;
  whatsappOptInNumber?: string;
  category?: string;
  channel: 'email' | 'whatsapp' | 'referral';
};

const SAMPLE_CSV = `handle,displayName,platform,country,language,email,whatsapp,category
creator_demo,Demo Creator,youtube,IN,hi,creator@example.com,,Technology
shorts_demo,Shorts Creator,instagram,IN,en,,+919999900001,Entertainment`;

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCandidatesCsv(raw: string): ParsedCandidate[] {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCols.includes('handle') || firstCols.includes('email') || firstCols.includes('displayname');
  const headers = hasHeader
    ? firstCols
    : ['handle', 'displayname', 'platform', 'country', 'language', 'email', 'whatsapp', 'category'];
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const idx = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const iHandle = idx('handle', 'username');
  const iName = idx('displayname', 'display_name', 'name');
  const iPlatform = idx('platform');
  const iCountry = idx('country');
  const iLang = idx('language', 'lang');
  const iEmail = idx('email', 'publiccontactemail', 'public_contact_email');
  const iWa = idx('whatsapp', 'whatsappoptinnumber', 'whatsapp_opt_in_number', 'phone');
  const iCat = idx('category');

  return dataLines.map((line) => {
    const cols = parseCsvLine(line);
    const get = (i: number) => (i >= 0 ? (cols[i] || '').trim() : '');
    const handle = get(iHandle);
    const email = get(iEmail) || undefined;
    const whatsapp = get(iWa) || undefined;
    const channel: ParsedCandidate['channel'] = whatsapp && !email ? 'whatsapp' : email ? 'email' : 'referral';
    return {
      handle,
      displayName: get(iName) || handle,
      platform: (get(iPlatform) || 'youtube').toLowerCase(),
      country: (get(iCountry) || 'IN').toUpperCase(),
      language: (get(iLang) || 'en').toLowerCase(),
      publicContactEmail: email,
      whatsappOptInNumber: whatsapp,
      category: get(iCat) || 'General',
      channel,
    };
  }).filter((r) => Boolean(r.handle));
}

export function AdminPage({
  user,
  backendOnline,
  onBackendChanged,
  onRequireAuth,
}: {
  user: any;
  backendOnline: boolean;
  onBackendChanged: () => void | Promise<void>;
  onRequireAuth: () => void;
}) {
  const [ov, setOv] = useState<any>(null);
  const [rec, setRec] = useState<any>(null);
  const [providers, setProviders] = useState<any>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [inv, setInv] = useState({
    handle: '',
    displayName: '',
    platform: 'youtube',
    country: 'IN',
    language: 'en',
    channel: 'email',
    publicContactEmail: '',
    whatsappOptInNumber: '',
    consentVerified: false,
    sendNow: false,
  });
  const [csvText, setCsvText] = useState('');
  const [batchConsent, setBatchConsent] = useState(false);
  const [batchSendNow, setBatchSendNow] = useState(false);
  const [batchSummary, setBatchSummary] = useState<any>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [autoDispatch, setAutoDispatch] = useState(false);
  const [lastDispatch, setLastDispatch] = useState<any>(null);

  const parsedRows = parseCandidatesCsv(csvText);

  const load = async () => {
    try {
      const [o, r, p] = await Promise.all([
        api('/admin/overview'),
        api('/recruitment/candidates'),
        api('/recruitment/providers').catch(() => null),
      ]);
      setOv(o); setRec(r); setProviders(p || r?.providers || null);
      setErr('');
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { if (user && backendOnline) load(); }, [user, backendOnline]);

  const dispatchQueueNow = async () => {
    setErr(''); setMsg('');
    setDispatchBusy(true);
    try {
      const r = await api('/recruitment/dispatch-queue', {
        method: 'POST',
        body: JSON.stringify({ limit: 20 }),
      });
      setLastDispatch(r);
      setMsg(
        r.awaitingProvider
          ? `Queue checked (${r.pending} pending). Delivery paused: awaiting live Email/WhatsApp provider credentials.`
          : `Auto-dispatch finished: ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped, ${r.pending} pending.`,
      );
      load();
    } catch (e: any) {
      setErr(e?.message || 'Queue dispatch failed.');
    } finally {
      setDispatchBusy(false);
    }
  };

  useEffect(() => {
    if (!autoDispatch || !user || !backendOnline) return;
    const timer = window.setInterval(() => {
      dispatchQueueNow();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [autoDispatch, user, backendOnline]);

  if (!user || err || !backendOnline) {
    return (
      <div>
        <div className="card">
          <h2>Owner Admin Control Center</h2>
          <div className={`alert ${backendOnline ? 'error' : 'warn'}`}>
            {!backendOnline
              ? 'No live backend API connected to this static preview (GitHub Pages hosts frontend only). Run backend/ locally (http://127.0.0.1:8787) or deploy backend/ and configure the API URL below to enable Owner Sign-In.'
              : (err || 'Owner / Super Admin authentication required. No public admin bypasses exist.')}
          </div>
          {backendOnline && !user && (
            <button className="btn btn-primary" onClick={onRequireAuth}>
              Sign In / One-Time Owner Setup
            </button>
          )}
        </div>
        <BackendConfigCard backendOnline={backendOnline} onSaved={onBackendChanged} />
      </div>
    );
  }

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setErr('');
    try {
      const r = await api('/recruitment/invite', { method: 'POST', body: JSON.stringify(inv) });
      setMsg(`Invitation created (${r.referralCode}) via ${r.channel} — status: ${r.deliveryStatus}${r.providerError ? ` (${r.providerError})` : ''}`);
      setInv({ ...inv, handle: '', displayName: '', publicContactEmail: '', whatsappOptInNumber: '', consentVerified: false });
      load();
    } catch (e: any) { setErr(e.message); }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const downloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nextube-opted-in-creators-sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const runBatchInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setMsg(''); setBatchSummary(null);
    if (!parsedRows.length) return setErr('Add or upload at least one valid CSV row.');
    if (!batchConsent) return setErr('Explicit consent verification is required before queuing batch invites.');
    setBatchBusy(true);
    try {
      const r = await api('/recruitment/invite-batch', {
        method: 'POST',
        body: JSON.stringify({ candidates: parsedRows, consentVerified: batchConsent, sendNow: batchSendNow }),
      });
      setBatchSummary(r.summary);
      setMsg(`Batch processed: ${r.summary.created} created, ${r.summary.duplicates} duplicates, ${r.summary.unsubscribed} unsubscribed, ${r.summary.invalid} invalid.`);
      load();
    } catch (error: any) {
      setErr(error?.message || 'Batch import failed.');
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 190 }}>
        <img src="./brand/recruitment-banner.jpg" alt="Global Creator Recruitment" />
        <div className="hero-overlay">
          <h1>Owner Admin Control Center</h1>
          <p>Centralized RBAC dashboard for platform analytics, monetization rules, consent-verified creator recruitment, copyright review &amp; owner alerts.</p>
        </div>
      </div>
      {msg && <div className="alert ok">{msg}</div>}
      {err && <div className="alert error">{err}</div>}
      {ov && (
        <div className="stats-grid">
          <div className="stat-card"><div className="stat-label">Total Users</div><div className="stat-value">{ov.stats.totalUsers}</div></div>
          <div className="stat-card"><div className="stat-label">Creators</div><div className="stat-value">{ov.stats.totalCreators}</div></div>
          <div className="stat-card"><div className="stat-label">Videos / Shorts</div><div className="stat-value">{ov.stats.totalVideos} / {ov.stats.totalShorts}</div></div>
          <div className="stat-card"><div className="stat-label">Verified Revenue</div><div className="stat-value">${(ov.stats.verifiedRevenueCents / 100).toFixed(2)}</div></div>
        </div>
      )}

      {providers && (
        <div className="card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <Radio size={17} color="#E50914" /> Messaging Provider Readiness
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <span className={`badge ${providers.paidServicesEnabled ? 'ok' : 'warn'}`}>
              ENABLE_PAID_SERVICES: {providers.paidServicesEnabled ? 'true' : 'false'}
            </span>
            <span className={`badge ${providers.email?.configured ? 'ok' : 'warn'}`}>
              Email ({providers.email?.provider || 'resend'}): {providers.email?.status}
            </span>
            <span className={`badge ${providers.whatsapp?.configured ? 'ok' : 'warn'}`}>
              WhatsApp Cloud API: {providers.whatsapp?.status}
            </span>
            <span className="badge">Pending Queue: {rec?.queueStats?.pending ?? 0}</span>
            <span className="badge">Sent Today: {rec?.queueStats?.sentToday ?? 0} / {rec?.queueStats?.dailyLimit ?? providers.dailyLimit ?? 50}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginTop: 12 }}>
            <button className="btn btn-primary btn-sm" type="button" onClick={dispatchQueueNow} disabled={dispatchBusy}>
              <Send size={14} /> {dispatchBusy ? 'Checking Queue...' : 'Send Queued Invites Now'}
            </button>
            <label style={{ display: 'flex', gap: 6, fontSize: 12, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={autoDispatch} onChange={(e) => setAutoDispatch(e.target.checked)} />
              Auto-Dispatch (5m): <strong>{autoDispatch ? 'ON' : 'OFF'}</strong>
            </label>
            {lastDispatch && (
              <span className="badge">
                Last run: {lastDispatch.awaitingProvider ? 'awaiting_provider' : `${lastDispatch.sent} sent / ${lastDispatch.failed} failed`}
              </span>
            )}
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>
            Only consent-verified, non-unsubscribed opted-in invites are dispatched. To send live messages, set <code>ENABLE_PAID_SERVICES=true</code> plus <code>EMAIL_PROVIDER</code> (<code>resend</code> or <code>brevo</code>), <code>EMAIL_API_KEY</code>, <code>EMAIL_FROM_ADDRESS</code> and/or <code>WHATSAPP_PHONE_NUMBER_ID</code> + <code>WHATSAPP_ACCESS_TOKEN</code> in your deployed backend environment.
          </p>
        </div>
      )}

      <div className="two-col">
        <form className="card form-grid" onSubmit={sendInvite}>
          <h3>Single Creator Invite (Consent-Verified)</h3>
          <div className="two-col">
            <div className="field"><label>Public Handle</label><input required value={inv.handle} onChange={(e) => setInv({ ...inv, handle: e.target.value })} /></div>
            <div className="field"><label>Platform</label>
              <select value={inv.platform} onChange={(e) => setInv({ ...inv, platform: e.target.value })}>
                {['youtube', 'instagram', 'tiktok', 'x', 'facebook', 'twitch'].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <div className="field"><label>Creator Name</label><input required value={inv.displayName} onChange={(e) => setInv({ ...inv, displayName: e.target.value })} /></div>
          <div className="two-col">
            <div className="field"><label>Public Business Email</label><input type="email" value={inv.publicContactEmail} onChange={(e) => setInv({ ...inv, publicContactEmail: e.target.value })} /></div>
            <div className="field"><label>WhatsApp Opt-In Number</label><input placeholder="+91..." value={inv.whatsappOptInNumber} onChange={(e) => setInv({ ...inv, whatsappOptInNumber: e.target.value })} /></div>
          </div>
          <div className="two-col">
            <div className="field"><label>Channel</label>
              <select value={inv.channel} onChange={(e) => setInv({ ...inv, channel: e.target.value })}>
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp (opt-in)</option>
                <option value="referral">Referral only</option>
              </select>
            </div>
            <div className="field"><label>Country</label><select value={inv.country} onChange={(e) => setInv({ ...inv, country: e.target.value })}>{['IN', 'US', 'GB', 'CA', 'AU', 'AE', 'DE', 'FR', 'JP'].map((c) => <option key={c}>{c}</option>)}</select></div>
          </div>
          <div className="field"><label>Language</label><select value={inv.language} onChange={(e) => setInv({ ...inv, language: e.target.value })}>{['en', 'hi', 'es', 'fr', 'de', 'ja'].map((l) => <option key={l}>{l}</option>)}</select></div>
          <label style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center' }}>
            <input type="checkbox" checked={inv.consentVerified} onChange={(e) => setInv({ ...inv, consentVerified: e.target.checked })} required />
            Consent verified / permitted business outreach channel
          </label>
          <label style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center', color: 'var(--text-muted)' }}>
            <input type="checkbox" checked={inv.sendNow} onChange={(e) => setInv({ ...inv, sendNow: e.target.checked })} />
            Send immediately if provider is configured &amp; enabled
          </label>
          <button className="btn btn-primary" type="submit"><Send size={14} /> Queue Multilingual Invitation</button>
        </form>

        <div className="card">
          <h3>Owner Notifications Queue ({ov?.ownerNotifications?.length ?? 0})</h3>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>External WhatsApp &amp; Email APIs are honestly marked <code>awaiting_provider</code> until credentials and <code>ENABLE_PAID_SERVICES=true</code> are set.</p>
          {(ov?.ownerNotifications || []).map((n: any) => (
            <div key={n.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
              <span className="badge warn">{n.delivery_status}</span> <strong>{n.title}</strong>
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{n.body}</div>
            </div>
          ))}
        </div>
      </div>

      <form className="card form-grid" onSubmit={runBatchInvite}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={17} color="#E50914" /> Batch / CSV Invite Queue (Opt-In Lists Only)
          </h3>
          <button className="btn btn-sm" type="button" onClick={downloadSampleCsv}>
            <Download size={14} /> Sample CSV
          </button>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
          Upload a <code>.csv</code> or paste rows (<code>handle,displayName,platform,country,language,email,whatsapp,category</code>). Max 200 rows per batch. Duplicate &amp; unsubscribed contacts are automatically skipped.
        </p>
        <div className="field">
          <label>Upload CSV File</label>
          <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} />
        </div>
        <div className="field">
          <label>Or Paste CSV Rows</label>
          <textarea
            rows={4}
            placeholder={SAMPLE_CSV}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
        </div>
        {parsedRows.length > 0 && (
          <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
            <table>
              <thead><tr><th>Handle</th><th>Platform</th><th>Country / Lang</th><th>Channel</th><th>Contact</th></tr></thead>
              <tbody>
                {parsedRows.slice(0, 25).map((r, i) => (
                  <tr key={`${r.platform}-${r.handle}-${i}`}>
                    <td>@{r.handle}</td>
                    <td>{r.platform}</td>
                    <td>{r.country} / {r.language.toUpperCase()}</td>
                    <td><span className="badge">{r.channel}</span></td>
                    <td>{r.publicContactEmail || r.whatsappOptInNumber || 'referral'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <label style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center' }}>
          <input type="checkbox" checked={batchConsent} onChange={(e) => setBatchConsent(e.target.checked)} required />
          I confirm all {parsedRows.length} contacts explicitly opted in or are permitted business outreach channels (no scraped/spam lists).
        </label>
        <label style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center', color: 'var(--text-muted)' }}>
          <input type="checkbox" checked={batchSendNow} onChange={(e) => setBatchSendNow(e.target.checked)} />
          Attempt immediate delivery via configured Email/WhatsApp providers
        </label>
        <button className="btn btn-primary" type="submit" disabled={batchBusy || parsedRows.length === 0}>
          {batchBusy ? 'Processing Batch...' : `Queue ${parsedRows.length} Consent-Verified Invite${parsedRows.length === 1 ? '' : 's'}`}
        </button>
        {batchSummary && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <span className="badge ok">Created: {batchSummary.created}</span>
            <span className="badge ok">Sent: {batchSummary.sent}</span>
            <span className="badge warn">Awaiting provider: {batchSummary.awaitingProvider}</span>
            <span className="badge">Duplicates skipped: {batchSummary.duplicates}</span>
            <span className="badge">Unsubscribed skipped: {batchSummary.unsubscribed}</span>
            <span className="badge red">Invalid/Failed: {batchSummary.invalid + batchSummary.failed}</span>
          </div>
        )}
      </form>

      <div className="card">
        <h3>Recruitment Candidates ({rec?.candidates?.length ?? 0})</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Handle</th><th>Platform</th><th>Country</th><th>Language</th><th>Referral</th><th>Status</th></tr></thead>
            <tbody>
              {(rec?.candidates || []).map((c: any) => (
                <tr key={c.id}>
                  <td>@{c.handle}</td>
                  <td>{c.platform}</td>
                  <td>{c.country}</td>
                  <td>{c.language}</td>
                  <td><code>{c.referral_code}</code></td>
                  <td><span className={`badge ${c.status === 'registered' || c.status === 'invited' ? 'ok' : c.status === 'bounced' ? 'red' : 'warn'}`}>{c.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <BackendConfigCard backendOnline={backendOnline} onSaved={onBackendChanged} />
    </div>
  );
}
