import { useState } from 'react';
import { api, setToken } from '../lib/api';

export function AuthPage({ ownerBootstrapped, onSuccess }: { ownerBootstrapped: boolean; onSuccess: () => void }) {
  const [mode, setMode] = useState<'login' | 'viewer' | 'creator' | 'owner'>('login');
  const [form, setForm] = useState({ email: '', password: '', displayName: '', channelName: '', country: 'IN', language: 'en', acceptedTerms: true });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      let res: any;
      if (mode === 'login') {
        res = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: form.email, password: form.password }) });
      } else if (mode === 'owner') {
        res = await api('/auth/bootstrap-owner', { method: 'POST', body: JSON.stringify(form) });
      } else {
        res = await api('/auth/register', { method: 'POST', body: JSON.stringify({ ...form, accountType: mode }) });
      }
      setToken(res.token);
      onSuccess();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="two-col" style={{ alignItems: 'start' }}>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <img src="./brand/auth-illustration.svg" alt="NEXTUBE Sign In" style={{ width: '100%', display: 'block' }} />
        <div style={{ padding: 20 }}>
          <h3 style={{ marginBottom: 6 }}>One Account Across All Apps</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0 }}>
            Web, Android, iOS, iPad, Creator Studio &amp; Advertiser Portal share one secure authentication backend.
            Google Sign-In, Apple Sign-In, and Mobile OTP slots are awaiting Firebase credentials.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="chips-row">
          <button className={`chip ${mode === 'login' ? 'active' : ''}`} onClick={() => setMode('login')}>Sign In</button>
          <button className={`chip ${mode === 'viewer' ? 'active' : ''}`} onClick={() => setMode('viewer')}>JOIN AS VIEWER</button>
          <button className={`chip ${mode === 'creator' ? 'active' : ''}`} onClick={() => setMode('creator')}>JOIN AS CREATOR</button>
          {!ownerBootstrapped && (
            <button className={`chip ${mode === 'owner' ? 'active' : ''}`} onClick={() => setMode('owner')}>One-Time Owner Setup</button>
          )}
        </div>
        {err && <div className="alert error">{err}</div>}
        <form className="form-grid" onSubmit={submit}>
          {mode !== 'login' && (
            <div className="field"><label>Full Name</label><input required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></div>
          )}
          {mode === 'creator' && (
            <div className="field"><label>Channel Name</label><input required value={form.channelName} onChange={(e) => setForm({ ...form, channelName: e.target.value })} /></div>
          )}
          <div className="field"><label>Email</label><input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field"><label>Password (min 8 chars)</label><input required type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
          {mode !== 'login' && (
            <div className="two-col">
              <div className="field"><label>Country</label>
                <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                  {['IN', 'US', 'GB', 'CA', 'AU', 'AE', 'DE', 'FR', 'JP'].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="field"><label>Language</label>
                <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                  {['en', 'hi', 'es', 'fr', 'de', 'ja'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
                </select>
              </div>
            </div>
          )}
          {mode !== 'login' && mode !== 'owner' && (
            <label style={{ display: 'flex', gap: 8, fontSize: 12, color: 'var(--text-muted)', alignItems: 'center' }}>
              <input type="checkbox" checked={form.acceptedTerms} onChange={(e) => setForm({ ...form, acceptedTerms: e.target.checked })} required />
              I accept the NEXTUBE Terms of Service &amp; Privacy Policy (v1.0.0 draft).
            </label>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Processing...' : mode === 'login' ? 'Sign In' : mode === 'owner' ? 'Bootstrap Owner Super Admin' : mode === 'creator' ? 'Create Creator Channel' : 'Create Viewer Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
