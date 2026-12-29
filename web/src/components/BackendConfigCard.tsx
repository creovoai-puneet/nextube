import { useState } from 'react';
import { Server, CheckCircle2, AlertCircle, Trash2 } from 'lucide-react';
import { getConfiguredApiUrl, getRawSavedApiUrl, setConfiguredApiUrl, api } from '../lib/api';

export function BackendConfigCard({
  backendOnline,
  onSaved,
}: {
  backendOnline: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const [urlInput, setUrlInput] = useState(getRawSavedApiUrl());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const configured = getConfiguredApiUrl();

  const saveAndTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    const prev = getRawSavedApiUrl();
    setBusy(true);
    try {
      const normalized = setConfiguredApiUrl(urlInput);
      if (!normalized) {
        setMsg('Cleared custom backend URL.');
        await onSaved();
        return;
      }
      const h = await api<{ ok?: boolean }>('/health');
      if (h?.ok) {
        setMsg(`Connected to ${normalized}`);
      } else {
        setMsg(`Saved ${normalized} (waiting for healthy /api/health response).`);
      }
      await onSaved();
    } catch (error: any) {
      setErr(error?.message || 'Could not reach backend URL.');
      // Keep saved URL only if user explicitly entered a valid URL so they can inspect/edit it
      if (!urlInput.trim()) {
        try { setConfiguredApiUrl(prev); } catch { /* ignore */ }
      }
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const resetUrl = async () => {
    setErr('');
    setMsg('');
    setConfiguredApiUrl('');
    setUrlInput('');
    setMsg('Backend URL cleared.');
    await onSaved();
  };

  return (
    <div className="card" style={{ marginTop: 14, marginBottom: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <h3 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 15 }}>
          <Server size={16} color="#E50914" /> Backend API Connection
        </h3>
        <span className={`badge ${backendOnline ? 'ok' : 'warn'}`}>
          {backendOnline ? <><CheckCircle2 size={12} /> Connected</> : <><AlertCircle size={12} /> Static preview (offline)</>}
        </span>
      </div>
      <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {backendOnline
          ? 'Connected to live NEXTUBE backend API — Sign In, uploads, and live feeds are enabled.'
          : <>GitHub Pages hosts the frontend only and rejects Sign In / POST requests (HTTP 405). Connect a deployed NEXTUBE backend (e.g. Cloudflare Worker or local <code>http://127.0.0.1:8787</code>) to enable accounts, uploads, and live feeds.</>}
      </p>
      {msg && <div className="alert ok">{msg}</div>}
      {err && <div className="alert error">{err}</div>}
      <form className="inline-form" onSubmit={saveAndTest}>
        <input
          className="text-input"
          type="url"
          placeholder="https://nextube-api.your-subdomain.workers.dev"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
        />
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>
          {busy ? 'Testing...' : 'Save & Test'}
        </button>
        {configured && (
          <button className="btn btn-sm" type="button" onClick={resetUrl} title="Clear saved API URL">
            <Trash2 size={14} /> Reset
          </button>
        )}
      </form>
      {configured && (
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-all' }}>
          Active API base: <code>{configured}</code>
        </div>
      )}
    </div>
  );
}
