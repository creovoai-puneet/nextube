import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { BackendConfigCard } from '../components/BackendConfigCard';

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
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [inv, setInv] = useState({ handle: '', displayName: '', platform: 'youtube', country: 'IN', language: 'en', publicContactEmail: '', consentVerified: false });

  const load = async () => {
    try {
      const [o, r] = await Promise.all([api('/admin/overview'), api('/recruitment/candidates')]);
      setOv(o); setRec(r);
      setErr('');
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { if (user && backendOnline) load(); }, [user, backendOnline]);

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
      setMsg(`Invitation created (${r.referralCode}) — status: ${r.deliveryStatus}`);
      setInv({ ...inv, handle: '', displayName: '', publicContactEmail: '', consentVerified: false });
      load();
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 190 }}>
        <img src="./brand/recruitment-banner.jpg" alt="Global Creator Recruitment" />
        <div className="hero-overlay">
          <h1>Owner Admin Control Center</h1>
          <p>Centralized RBAC dashboard for platform analytics, monetization rules, AI creator recruitment, copyright review &amp; owner alerts.</p>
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

      <div className="two-col">
        <form className="card form-grid" onSubmit={sendInvite}>
          <h3>AI Recruitment Agent — Permission-Based Invite</h3>
          <div className="field"><label>Public Handle</label><input required value={inv.handle} onChange={(e) => setInv({ ...inv, handle: e.target.value })} /></div>
          <div className="field"><label>Creator Name</label><input required value={inv.displayName} onChange={(e) => setInv({ ...inv, displayName: e.target.value })} /></div>
          <div className="field"><label>Public Business Email</label><input type="email" value={inv.publicContactEmail} onChange={(e) => setInv({ ...inv, publicContactEmail: e.target.value })} /></div>
          <div className="two-col">
            <div className="field"><label>Country</label><select value={inv.country} onChange={(e) => setInv({ ...inv, country: e.target.value })}>{['IN', 'US', 'GB', 'CA', 'AU', 'AE', 'DE', 'FR', 'JP'].map((c) => <option key={c}>{c}</option>)}</select></div>
            <div className="field"><label>Language</label><select value={inv.language} onChange={(e) => setInv({ ...inv, language: e.target.value })}>{['en', 'hi', 'es', 'fr', 'de', 'ja'].map((l) => <option key={l}>{l}</option>)}</select></div>
          </div>
          <label style={{ display: 'flex', gap: 8, fontSize: 12 }}>
            <input type="checkbox" checked={inv.consentVerified} onChange={(e) => setInv({ ...inv, consentVerified: e.target.checked })} required />
            Consent verified / permitted business outreach channel
          </label>
          <button className="btn btn-primary" type="submit">Queue Multilingual Invitation</button>
        </form>

        <div className="card">
          <h3>Owner Notifications Queue ({ov?.ownerNotifications?.length ?? 0})</h3>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>External WhatsApp &amp; Email APIs are honestly marked <code>awaiting_provider</code> until credentials are enabled.</p>
          {(ov?.ownerNotifications || []).map((n: any) => (
            <div key={n.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
              <span className="badge warn">{n.delivery_status}</span> <strong>{n.title}</strong>
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{n.body}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Recruitment Candidates ({rec?.candidates?.length ?? 0})</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Handle</th><th>Country</th><th>Language</th><th>Referral</th><th>Status</th></tr></thead>
            <tbody>
              {(rec?.candidates || []).map((c: any) => (
                <tr key={c.id}><td>@{c.handle}</td><td>{c.country}</td><td>{c.language}</td><td>{c.referral_code}</td><td><span className="badge warn">{c.status}</span></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <BackendConfigCard backendOnline={backendOnline} onSaved={onBackendChanged} />
    </div>
  );
}
