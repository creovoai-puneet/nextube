import { useEffect, useRef, useState } from 'react';
import { ThumbsUp, ThumbsDown, Bookmark, Flag, Bell, CheckCircle2 } from 'lucide-react';
import { api, apiUrl } from '../lib/api';

export function WatchPage({ videoId, user, onOpenChannel, onRequireAuth }: {
  videoId: string; user: any; onOpenChannel: (h: string) => void; onRequireAuth: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [actionErr, setActionErr] = useState('');
  const [comment, setComment] = useState('');
  const [speed, setSpeed] = useState(1);
  const [quality, setQuality] = useState('auto');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportForm, setReportForm] = useState({ email: '', claimant: '', reason: '' });
  const [notice, setNotice] = useState('');
  const vidRef = useRef<HTMLVideoElement>(null);

  const load = async () => {
    try {
      setData(await api(`/videos/${videoId}`));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => { load(); }, [videoId]);
  useEffect(() => { if (vidRef.current) vidRef.current.playbackRate = speed; }, [speed]);

  if (err) return <div className="empty-box"><img src="./brand/error-state.svg" alt="error" /><p>{err}</p></div>;
  if (!data) return <div className="empty-box"><img src="./brand/loading-screen.svg" alt="loading" /></div>;

  const { video, comments, viewerState } = data;

  const react = async (reaction: 1 | -1) => {
    if (!user) return onRequireAuth();
    setActionErr('');
    try {
      const res = await api(`/videos/${videoId}/reaction`, { method: 'POST', body: JSON.stringify({ reaction }) });
      setData((d: any) => ({ ...d, video: { ...d.video, likes_count: res.likes, dislikes_count: res.dislikes } }));
    } catch (e: any) { setActionErr(e?.message || 'Unable to save reaction.'); }
  };

  const subscribe = async () => {
    if (!user) return onRequireAuth();
    setActionErr('');
    try {
      const res = await api(`/channels/${video.channel_id}/subscribe`, { method: 'POST' });
      setData((d: any) => ({ ...d, viewerState: { ...d.viewerState, subscribed: res.subscribed }, video: { ...d.video, subscriber_count: res.subscriber_count } }));
    } catch (e: any) { setActionErr(e?.message || 'Unable to update subscription.'); }
  };

  const watchLater = async () => {
    if (!user) return onRequireAuth();
    setActionErr('');
    try {
      const res = await api('/library/watch-later', { method: 'POST', body: JSON.stringify({ videoId }) });
      setNotice(res.saved ? 'Saved to Watch Later.' : 'Removed from Watch Later.');
    } catch (e: any) { setActionErr(e?.message || 'Unable to update Watch Later.'); }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    if (!comment.trim()) return;
    setActionErr('');
    try {
      await api(`/videos/${videoId}/comments`, { method: 'POST', body: JSON.stringify({ body: comment }) });
      setComment('');
      load();
    } catch (e: any) { setActionErr(e?.message || 'Unable to post comment.'); }
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionErr('');
    try {
      await api('/copyright-reports', {
        method: 'POST',
        body: JSON.stringify({ videoId, reporterEmail: reportForm.email, claimantName: reportForm.claimant, reason: reportForm.reason }),
      });
      setReportOpen(false);
      setNotice('Copyright report submitted for human review.');
    } catch (e: any) { setActionErr(e?.message || 'Unable to submit report.'); }
  };

  return (
    <div>
      {notice && <div className="alert ok">{notice}</div>}
      {actionErr && <div className="alert error">{actionErr}</div>}
      <div className="player-wrap">
        <video ref={vidRef} controls src={apiUrl(`/videos/${video.id}/stream`)} preload="metadata">
          {video.captions_vtt && <track kind="captions" label="CC" default />}
        </video>
      </div>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <div>
            <h2 style={{ marginBottom: 4 }}>{video.title}</h2>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              {video.views_count} views • {video.category} • {video.language?.toUpperCase()}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="btn btn-sm" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => <option key={s} value={s}>{s}x</option>)}
            </select>
            <select className="btn btn-sm" value={quality} onChange={(e) => setQuality(e.target.value)} aria-label="Quality">
              <option value="auto">Auto</option>
              <option value="1080p">1080p</option>
              <option value="720p">720p</option>
              <option value="480p">480p</option>
            </select>
            <button className="btn btn-sm" onClick={() => react(1)}><ThumbsUp size={14} /> {video.likes_count}</button>
            <button className="btn btn-sm" onClick={() => react(-1)}><ThumbsDown size={14} /> {video.dislikes_count}</button>
            <button className="btn btn-sm" onClick={watchLater}><Bookmark size={14} /> Watch Later</button>
            <button className="btn btn-sm" onClick={() => setReportOpen(!reportOpen)}><Flag size={14} /> Report</button>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <div style={{ cursor: 'pointer' }} onClick={() => onOpenChannel(video.channel_handle)}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {video.channel_name} {Boolean(video.channel_verified) && <CheckCircle2 size={14} color="#E50914" />}
            </strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{video.subscriber_count} subscribers</div>
          </div>
          <button className={`btn btn-sm ${viewerState?.subscribed ? '' : 'btn-primary'}`} onClick={subscribe}>
            <Bell size={14} /> {viewerState?.subscribed ? 'Subscribed' : 'Subscribe'}
          </button>
        </div>
        {video.description && <p style={{ marginTop: 12, whiteSpace: 'pre-wrap', fontSize: 14 }}>{video.description}</p>}
      </div>

      {reportOpen && (
        <form className="card form-grid" onSubmit={submitReport}>
          <h3>Copyright / Takedown Report</h3>
          <div className="field"><label>Your Email</label><input required type="email" value={reportForm.email} onChange={(e) => setReportForm({ ...reportForm, email: e.target.value })} /></div>
          <div className="field"><label>Claimant Name</label><input required value={reportForm.claimant} onChange={(e) => setReportForm({ ...reportForm, claimant: e.target.value })} /></div>
          <div className="field"><label>Reason / Evidence</label><textarea required rows={3} value={reportForm.reason} onChange={(e) => setReportForm({ ...reportForm, reason: e.target.value })} /></div>
          <button className="btn btn-primary" type="submit">Submit Report</button>
        </form>
      )}

      <div className="card">
        <h3>Comments ({comments.length})</h3>
        <form onSubmit={submitComment} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <input style={{ flex: 1, padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)' }} placeholder="Write a comment..." value={comment} onChange={(e) => setComment(e.target.value)} />
          <button className="btn btn-primary btn-sm" type="submit">Post</button>
        </form>
        {comments.map((c: any) => (
          <div key={c.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <strong>{c.display_name}</strong> <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>@{c.username}</span>
            <p style={{ margin: '4px 0 0', fontSize: 14 }}>{c.body}</p>
          </div>
        ))}
        {comments.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No comments yet.</p>}
      </div>
    </div>
  );
}
