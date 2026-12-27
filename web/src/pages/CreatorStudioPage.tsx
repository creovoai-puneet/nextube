import { useEffect, useState } from 'react';
import { Upload, Sparkles, DollarSign, Radio, Copy, Check } from 'lucide-react';
import { api, uploadVideoResumable } from '../lib/api';

export function CreatorStudioPage({ user, onRequireAuth, onOpenVideo }: {
  user: any; onRequireAuth: () => void; onOpenVideo: (id: string) => void;
}) {
  const [studio, setStudio] = useState<any>(null);
  const [liveData, setLiveData] = useState<{ streams: any[]; provider?: any }>({ streams: [] });
  const [liveTitle, setLiveTitle] = useState('');
  const [liveCategory, setLiveCategory] = useState('Technology');
  const [liveBusy, setLiveBusy] = useState(false);
  const [copiedKeyId, setCopiedKeyId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState({ title: '', description: '', category: 'Technology', visibility: 'public', isShort: false, tags: '' });
  const [progress, setProgress] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiOut, setAiOut] = useState<any>(null);
  const [payout, setPayout] = useState({ amountCents: 0, maskedRef: 'BANK ****1234' });

  const load = async () => {
    if (!user) return;
    try {
      const [st, lv] = await Promise.all([
        api('/studio/overview'),
        api('/live/mine').catch(() => ({ streams: [] })),
      ]);
      setStudio(st);
      setLiveData(lv);
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { load(); }, [user]);

  const createLiveStream = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveTitle.trim()) return;
    setErr(''); setMsg(''); setLiveBusy(true);
    try {
      const r = await api('/live/create', {
        method: 'POST',
        body: JSON.stringify({ title: liveTitle.trim(), category: liveCategory }),
      });
      setLiveTitle('');
      setMsg(
        r.provider?.configured
          ? `Live stream ready! Paste your Stream Key into OBS/Streamlabs and click Start Live.`
          : `Live stream scheduled (${r.id}). Stream key generated — awaiting RTMP/HLS ingest server (LIVE_RTMP_INGEST_URL).`,
      );
      load();
    } catch (e: any) {
      setErr(e?.message || 'Failed to create live stream.');
    } finally {
      setLiveBusy(false);
    }
  };

  const toggleLiveStatus = async (id: string, action: 'start' | 'end') => {
    setErr(''); setMsg('');
    try {
      await api(`/live/${id}/${action}`, { method: 'POST' });
      setMsg(action === 'start' ? 'Stream marked LIVE.' : 'Stream ended.');
      load();
    } catch (e: any) {
      setErr(e?.message || `Failed to ${action} stream.`);
    }
  };

  const copyStreamKey = async (id: string, key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKeyId(id);
      setTimeout(() => setCopiedKeyId(''), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!user) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 36 }}>
        <h2>NEXTUBE Creator Studio</h2>
        <p style={{ color: 'var(--text-muted)' }}>Sign in or join as a creator to upload videos, check monetization eligibility, and use AI tools.</p>
        <button className="btn btn-primary" onClick={onRequireAuth}>Sign In / Join as Creator</button>
      </div>
    );
  }

  const doUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setErr('Select a video file first.');
    setErr(''); setMsg(''); setProgress(1);
    try {
      const tags = meta.tags.split(',').map((t) => t.trim()).filter(Boolean);
      const res = await uploadVideoResumable(file, { ...meta, tags }, setProgress);
      setMsg(`Uploaded successfully! Video ID: ${res.videoId}`);
      setFile(null); setMeta({ ...meta, title: '', description: '', tags: '' });
      load();
    } catch (e: any) {
      setErr(e.message); setProgress(0);
    }
  };

  const runAi = async () => {
    if (!aiTopic.trim()) return;
    setErr('');
    try {
      const out = await api('/ai/assistant', { method: 'POST', body: JSON.stringify({ topic: aiTopic, category: meta.category }) });
      setAiOut(out);
    } catch (e: any) {
      setErr(e?.message || 'AI Assistant request failed.');
    }
  };

  const applyMonetization = async () => {
    setErr(''); setMsg('');
    try {
      const r = await api('/studio/monetization/apply', { method: 'POST' });
      setMsg(`Monetization application submitted (${r.optionMatched}).`);
      load();
    } catch (e: any) { setErr(e.message); }
  };

  const reqPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setMsg('');
    try {
      await api('/studio/payouts', { method: 'POST', body: JSON.stringify({ amountCents: payout.amountCents, payoutMethodMasked: payout.maskedRef }) });
      setMsg('Payout request queued for review.');
      load();
    } catch (e: any) { setErr(e.message); }
  };

  const el = studio?.eligibility;
  const bal = studio?.balance;

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 190 }}>
        <img src="./brand/monetization-banner.jpg" alt="Creator Monetization" />
        <div className="hero-overlay">
          <h1>Creator Studio</h1>
          <p>Proposed revenue sharing: 70/30 Video &amp; Shorts Ads • 80/20 Memberships &amp; Super Thanks (real verified records only).</p>
        </div>
      </div>
      {msg && <div className="alert ok">{msg}</div>}
      {err && <div className="alert error">{err}</div>}

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-label">Subscribers</div><div className="stat-value">{studio?.channel?.subscriber_count ?? 0}</div></div>
        <div className="stat-card"><div className="stat-label">Total Views</div><div className="stat-value">{studio?.channel?.total_views ?? 0}</div></div>
        <div className="stat-card"><div className="stat-label">Available Balance</div><div className="stat-value">${((bal?.available_cents ?? 0) / 100).toFixed(2)}</div></div>
        <div className="stat-card"><div className="stat-label">Monetization Status</div><div className="stat-value" style={{ fontSize: 16 }}>{studio?.profile?.monetization_status || 'not_eligible'}</div></div>
      </div>

      <div className="two-col">
        <form className="card form-grid" onSubmit={doUpload}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Upload size={18} color="#E50914" /> Chunked Resumable Upload</h3>
          <div className="field"><label>Title</label><input required value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} /></div>
          <div className="field"><label>Description</label><textarea rows={3} value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} /></div>
          <div className="two-col">
            <div className="field"><label>Category</label>
              <select value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
                {['Technology', 'Education', 'Music', 'Gaming', 'News', 'Sports', 'General'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="field"><label>Visibility</label>
              <select value={meta.visibility} onChange={(e) => setMeta({ ...meta, visibility: e.target.value })}>
                <option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option>
              </select>
            </div>
          </div>
          <div className="field"><label>Tags (comma separated)</label><input value={meta.tags} onChange={(e) => setMeta({ ...meta, tags: e.target.value })} /></div>
          <label style={{ display: 'flex', gap: 8, fontSize: 13 }}><input type="checkbox" checked={meta.isShort} onChange={(e) => setMeta({ ...meta, isShort: e.target.checked })} /> Upload as vertical Short</label>
          <div className="field"><label>Video File</label><input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] || null)} /></div>
          {progress > 0 && <div className="alert">Upload progress: {progress}%</div>}
          <button className="btn btn-primary" type="submit">Upload Video</button>
        </form>

        <div>
          <div className="card form-grid">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Sparkles size={18} color="#E50914" /> AI Creator Assistant</h3>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>Free local heuristic fallback active (no paid LLM API enabled). Never auto-publishes.</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input style={{ flex: 1, padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)' }} placeholder="Enter video topic..." value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} />
              <button className="btn btn-primary btn-sm" onClick={runAi}>Generate</button>
            </div>
            {aiOut && (
              <div style={{ fontSize: 12 }}>
                <strong>Suggested Titles:</strong>
                <ul>{aiOut.titles.map((t: string) => <li key={t}>{t}</li>)}</ul>
                <button className="btn btn-sm" onClick={() => setMeta({ ...meta, title: aiOut.titles[0], description: aiOut.description, tags: aiOut.tags.join(', ') })}>
                  Apply to Upload Form
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><DollarSign size={18} color="#E50914" /> Monetization &amp; Payouts</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Option A: {el?.subscribers ?? 0}/{el?.rules?.option_a_subscribers ?? 1000} subs • {el?.watchHours12m ?? 0}/{el?.rules?.option_a_watch_hours ?? 4000} watch hrs<br />
              Option B: {el?.subscribers ?? 0}/{el?.rules?.option_b_subscribers ?? 1000} subs • {el?.shortsViews90d ?? 0}/{el?.rules?.option_b_shorts_views ?? 10000000} Shorts views
            </p>
            <button className="btn btn-sm btn-primary" onClick={applyMonetization}>Check &amp; Apply</button>
            <form onSubmit={reqPayout} style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input style={{ width: 120, padding: 8, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)' }} type="number" placeholder="Cents" value={payout.amountCents} onChange={(e) => setPayout({ ...payout, amountCents: Number(e.target.value) })} />
              <input style={{ flex: 1, padding: 8, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)' }} placeholder="BANK ****1234" value={payout.maskedRef} onChange={(e) => setPayout({ ...payout, maskedRef: e.target.value })} />
              <button className="btn btn-sm" type="submit">Request Payout</button>
            </form>
          </div>
        </div>
      </div>

      <div className="card form-grid">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radio size={18} color="#E50914" /> Go Live (RTMP / HLS Broadcast)
          </h3>
          <span className={`badge ${liveData.provider?.configured ? 'ok' : 'warn'}`}>
            Ingest: {liveData.provider?.status || 'awaiting_provider'}
          </span>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
          Generate a stream key for OBS / Streamlabs. Live ingest &amp; HLS playback require configuring <code>ENABLE_PAID_SERVICES=true</code>, <code>LIVE_RTMP_INGEST_URL</code>, and <code>LIVE_HLS_BASE_URL</code> on the backend.
        </p>
        <form onSubmit={createLiveStream} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            style={{ flex: 2, minWidth: 180, padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)' }}
            required
            placeholder="Live stream title..."
            value={liveTitle}
            onChange={(e) => setLiveTitle(e.target.value)}
          />
          <select
            style={{ flex: 1, minWidth: 130, padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)' }}
            value={liveCategory}
            onChange={(e) => setLiveCategory(e.target.value)}
          >
            {['Technology', 'Education', 'Music', 'Gaming', 'News', 'Sports', 'General'].map((c) => <option key={c}>{c}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" type="submit" disabled={liveBusy}>
            {liveBusy ? 'Creating...' : 'Create Live Stream'}
          </button>
        </form>
        {liveData.streams.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Title</th><th>Status</th><th>Stream Key</th><th>Action</th></tr></thead>
              <tbody>
                {liveData.streams.map((s: any) => (
                  <tr key={s.id}>
                    <td>{s.title}</td>
                    <td><span className={`badge ${s.status === 'live' ? 'red' : s.status === 'scheduled' ? 'warn' : ''}`}>{s.status}</span></td>
                    <td>
                      <button className="btn btn-sm" type="button" onClick={() => copyStreamKey(s.id, s.stream_key)}>
                        {copiedKeyId === s.id ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy Key</>}
                      </button>
                    </td>
                    <td>
                      {s.status === 'scheduled' && (
                        <button className="btn btn-primary btn-sm" type="button" onClick={() => toggleLiveStatus(s.id, 'start')}>Start Live</button>
                      )}
                      {s.status === 'live' && (
                        <button className="btn btn-sm" type="button" onClick={() => toggleLiveStatus(s.id, 'end')}>End Stream</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Your Uploads ({studio?.videos?.length ?? 0})</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Title</th><th>Type</th><th>Status</th><th>Visibility</th><th>Views</th></tr></thead>
            <tbody>
              {(studio?.videos || []).map((v: any) => (
                <tr key={v.id} style={{ cursor: 'pointer' }} onClick={() => onOpenVideo(v.id)}>
                  <td>{v.title}</td><td>{v.is_short ? 'Short' : 'Video'}</td><td>{v.status}</td><td>{v.visibility}</td><td>{v.views_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
