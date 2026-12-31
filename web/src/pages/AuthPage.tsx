import { useState } from 'react';
import { api, setToken } from '../lib/api';
import { DICT, type Lang } from '../i18n/strings';
import { BackendConfigCard } from '../components/BackendConfigCard';

export function AuthPage({
  ownerBootstrapped,
  backendOnline,
  lang,
  referralCode,
  onBackendChanged,
  onSuccess,
}: {
  ownerBootstrapped: boolean;
  backendOnline: boolean;
  lang: Lang;
  referralCode?: string;
  onBackendChanged: () => void | Promise<void>;
  onSuccess: () => void;
}) {
  const t = DICT[lang];
  const [mode, setMode] = useState<'login' | 'viewer' | 'creator' | 'owner'>(referralCode ? 'creator' : 'login');
  const [form, setForm] = useState({ email: '', password: '', displayName: '', channelName: '', country: 'IN', language: 'en', acceptedTerms: true });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const switchMode = (m: 'login' | 'viewer' | 'creator' | 'owner') => {
    setMode(m);
    setErr('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backendOnline) {
      setErr(t.authStaticWarning);
      return;
    }
    setErr('');
    setBusy(true);
    try {
      let res: any;
      if (mode === 'login') {
        res = await api('/auth/login', { method: 'POST', body: JSON.stringify({ email: form.email, password: form.password }) });
      } else if (mode === 'owner') {
        res = await api('/auth/bootstrap-owner', { method: 'POST', body: JSON.stringify(form) });
      } else {
        res = await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ ...form, accountType: mode, referralCode: referralCode || undefined }),
        });
        try {
          (window as any).OrganicEngine?.trackRegistration?.({ accountType: mode, referralCode: referralCode || undefined });
        } catch {}
      }
      setToken(res.token);
      onSuccess();
    } catch (e: any) {
      setErr(e.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="two-col" style={{ alignItems: 'start' }}>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <img src="./brand/auth-illustration.svg" alt="NEXTUBE Sign In" style={{ width: '100%', display: 'block', background: '#09090b' }} />
        <div style={{ padding: 20 }}>
          <h3 style={{ marginBottom: 6 }}>{t.authBannerTitle}</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, margin: 0, lineHeight: 1.55 }}>
            {t.authBannerBody}
          </p>
        </div>
      </div>

      <div>
        <div className="card" style={{ marginBottom: 0 }}>
          <div className="auth-tabs">
            <button type="button" className={`chip ${mode === 'login' ? 'active' : ''}`} onClick={() => switchMode('login')}>{t.authSignIn}</button>
            <button type="button" className={`chip ${mode === 'viewer' ? 'active' : ''}`} onClick={() => switchMode('viewer')}>{t.authJoinViewer}</button>
            <button type="button" className={`chip ${mode === 'creator' ? 'active' : ''}`} onClick={() => switchMode('creator')}>{t.authJoinCreator}</button>
            {!ownerBootstrapped && (
              <button type="button" className={`chip ${mode === 'owner' ? 'active' : ''}`} onClick={() => switchMode('owner')}>{t.authOwnerSetup}</button>
            )}
          </div>
          {referralCode && (
            <div className="alert ok">
              Invited via referral code: <strong><code>{referralCode}</code></strong>
            </div>
          )}
          {!backendOnline && (
            <div className="alert warn">{t.authStaticWarning}</div>
          )}
          {err && <div className="alert error">{err}</div>}
          <form className="form-grid" onSubmit={submit}>
            {mode !== 'login' && (
              <div className="field">
                <label>{t.authFullName}</label>
                <input required autoComplete="name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
              </div>
            )}
            {mode === 'creator' && (
              <div className="field">
                <label>{t.authChannelName}</label>
                <input required value={form.channelName} onChange={(e) => setForm({ ...form, channelName: e.target.value })} />
              </div>
            )}
            <div className="field">
              <label>{t.authEmail}</label>
              <input required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label>{t.authPassword}</label>
              <input
                required
                type="password"
                minLength={8}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
            {mode !== 'login' && (
              <div className="two-col">
                <div className="field"><label>{t.authCountry}</label>
                  <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                    {['IN', 'US', 'GB', 'CA', 'AU', 'AE', 'DE', 'FR', 'JP'].map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="field"><label>{t.authLanguage}</label>
                  <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                    {['en', 'hi', 'es', 'fr', 'de', 'ja'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
                  </select>
                </div>
              </div>
            )}
            {mode !== 'login' && mode !== 'owner' && (
              <label style={{ display: 'flex', gap: 8, fontSize: 12, color: 'var(--text-muted)', alignItems: 'center' }}>
                <input type="checkbox" checked={form.acceptedTerms} onChange={(e) => setForm({ ...form, acceptedTerms: e.target.checked })} required />
                {t.authAcceptTerms}
              </label>
            )}
            <button className="btn btn-primary" type="submit" disabled={busy || !backendOnline}>
              {busy
                ? t.authProcessing
                : mode === 'login'
                  ? t.authSubmitLogin
                  : mode === 'owner'
                    ? t.authSubmitOwner
                    : mode === 'creator'
                      ? t.authSubmitCreator
                      : t.authSubmitViewer}
            </button>
          </form>
        </div>

        <BackendConfigCard backendOnline={backendOnline} onSaved={onBackendChanged} />
      </div>
    </div>
  );
}
