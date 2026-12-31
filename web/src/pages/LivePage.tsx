import { useCallback, useEffect, useRef, useState } from 'react';
import { Radio, Video, VideoOff, Mic, MicOff, Monitor, Square, Circle, Copy, Download, RefreshCw, Play, Link2 } from 'lucide-react';
import { api } from '../lib/api';

interface LivePageProps {
  user: any;
  backendOnline: boolean;
  onRequireAuth: () => void;
}

const CATEGORIES = ['Technology', 'Gaming', 'Music', 'Education', 'News', 'Sports', 'General'];

type ParsedEmbed =
  | { kind: 'youtube'; embedUrl: string; label: string }
  | { kind: 'twitch'; embedUrl: string; label: string }
  | { kind: 'hls'; playUrl: string; label: string }
  | null;

function parseLiveEmbedUrl(raw: string): ParsedEmbed {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');

  // YouTube (watch?v=, live/, shorts/, youtu.be/, embed/)
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
    let vid = '';
    if (host === 'youtu.be') {
      vid = u.pathname.replace(/^\/+/, '').split('/')[0];
    } else if (u.pathname.startsWith('/live/')) {
      vid = u.pathname.split('/')[2] || '';
    } else if (u.pathname.startsWith('/embed/')) {
      vid = u.pathname.split('/')[2] || '';
    } else if (u.pathname.startsWith('/shorts/')) {
      vid = u.pathname.split('/')[2] || '';
    } else {
      vid = u.searchParams.get('v') || '';
    }
    if (/^[A-Za-z0-9_-]{6,20}$/.test(vid)) {
      return {
        kind: 'youtube',
        embedUrl: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1&rel=0`,
        label: 'YouTube Live',
      };
    }
  }

  // Twitch channel
  if (host === 'twitch.tv' || host === 'm.twitch.tv') {
    const channel = u.pathname.replace(/^\/+/, '').split('/')[0];
    if (/^[A-Za-z0-9_]{2,30}$/.test(channel)) {
      const parent = typeof window !== 'undefined' ? window.location.hostname : 'nextube.cloud.run';
      return {
        kind: 'twitch',
        embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=${encodeURIComponent(parent)}`,
        label: `Twitch (@${channel})`,
      };
    }
  }

  // Direct HLS (.m3u8)
  if (u.protocol === 'https:' && /\.m3u8(\?|$)/i.test(u.pathname + u.search)) {
    return { kind: 'hls', playUrl: u.toString(), label: 'HLS Live Stream' };
  }

  return null;
}

function extractEmbedFromStream(stream: any): ParsedEmbed {
  if (stream?.hls_playback_url) {
    const p = parseLiveEmbedUrl(stream.hls_playback_url);
    if (p) return p;
  }
  const desc = String(stream?.description || '');
  const match = desc.match(/https?:\/\/[^\s\]"'<>]+/i);
  if (match) return parseLiveEmbedUrl(match[0]);
  return null;
}

export function LivePage({ user, backendOnline, onRequireAuth }: LivePageProps) {
  const [streams, setStreams] = useState<any[]>([]);
  const [myStreams, setMyStreams] = useState<any[]>([]);
  const [provider, setProvider] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [embedUrlInput, setEmbedUrlInput] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Technology');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [selectedStream, setSelectedStream] = useState<any>(null);

  // Instant ₹0 Live Embed Player (YouTube Live / Twitch / HLS) with ?live= deep-link support
  const [quickUrl, setQuickUrl] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('live') || '';
  });
  const [activeEmbed, setActiveEmbed] = useState<ParsedEmbed>(() => {
    if (typeof window === 'undefined') return null;
    const initial = new URLSearchParams(window.location.search).get('live') || '';
    return initial ? parseLiveEmbedUrl(initial) : null;
  });
  const [reactions, setReactions] = useState<{ fire: number; heart: number; clap: number; rocket: number }>({
    fire: 0,
    heart: 0,
    clap: 0,
    rocket: 0,
  });

  // Browser Studio (Camera / Screen + Local Recording)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [studioMode, setStudioMode] = useState<'idle' | 'camera' | 'screen'>('idle');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState('');

  const loadStreams = useCallback(async () => {
    if (!backendOnline) {
      setStreams([]);
      setMyStreams([]);
      return;
    }
    setLoading(true);
    try {
      const pub = await api('/live').catch(() => ({ streams: [] }));
      setStreams(pub.streams || []);
      setProvider(pub.provider || null);
      if (user) {
        const mine = await api('/live/mine').catch(() => ({ streams: [] }));
        setMyStreams(mine.streams || []);
      }
    } finally {
      setLoading(false);
    }
  }, [backendOnline, user]);

  useEffect(() => {
    loadStreams();
  }, [loadStreams]);

  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      }
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const stopPreview = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setRecording(false);
    setStudioMode('idle');
  };

  const startCamera = async () => {
    setErr('');
    try {
      stopPreview();
      const ms = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      mediaStreamRef.current = ms;
      if (videoRef.current) {
        videoRef.current.srcObject = ms;
        await videoRef.current.play().catch(() => {});
      }
      setCamOn(true);
      setMicOn(true);
      setStudioMode('camera');
    } catch (e: any) {
      setErr(e?.message || 'Camera/Microphone permission denied or unavailable in this browser.');
    }
  };

  const startScreen = async () => {
    setErr('');
    try {
      stopPreview();
      const ms = await (navigator.mediaDevices as any).getDisplayMedia({ video: true, audio: true });
      mediaStreamRef.current = ms;
      if (videoRef.current) {
        videoRef.current.srcObject = ms;
        await videoRef.current.play().catch(() => {});
      }
      setStudioMode('screen');
    } catch (e: any) {
      setErr(e?.message || 'Screen share cancelled or unsupported in this browser.');
    }
  };

  const toggleMic = () => {
    if (!mediaStreamRef.current) return;
    const next = !micOn;
    mediaStreamRef.current.getAudioTracks().forEach((tr) => { tr.enabled = next; });
    setMicOn(next);
  };

  const toggleCam = () => {
    if (!mediaStreamRef.current) return;
    const next = !camOn;
    mediaStreamRef.current.getVideoTracks().forEach((tr) => { tr.enabled = next; });
    setCamOn(next);
  };

  const toggleRecording = () => {
    if (!mediaStreamRef.current) return;
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      chunksRef.current = [];
      const mr = new MediaRecorder(mediaStreamRef.current);
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(URL.createObjectURL(blob));
      };
      mr.start();
      recorderRef.current = mr;
      setRecording(true);
    } catch (e: any) {
      setErr(e?.message || 'Browser recording is not supported on this device.');
    }
  };

  const openQuickEmbed = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    const parsed = parseLiveEmbedUrl(quickUrl);
    if (!parsed) {
      setErr('Please enter a valid YouTube Live URL (youtube.com/live/..., watch?v=..., youtu.be/...), Twitch channel URL, or HTTPS .m3u8 HLS URL.');
      return;
    }
    setActiveEmbed(parsed);
  };

  const createStream = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) { onRequireAuth(); return; }
    if (!title.trim()) return;
    setErr(''); setMsg(''); setBusy(true);
    try {
      const cleanEmbed = embedUrlInput.trim();
      if (cleanEmbed && !parseLiveEmbedUrl(cleanEmbed)) {
        setErr('Embed URL must be a valid YouTube Live, Twitch, or HTTPS .m3u8 link.');
        setBusy(false);
        return;
      }
      const combinedDesc = [description.trim(), cleanEmbed].filter(Boolean).join('\n');
      const r = await api('/live/create', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), description: combinedDesc, category }),
      });
      setTitle('');
      setEmbedUrlInput('');
      setDescription('');
      setMsg(
        cleanEmbed
          ? `Live broadcast created with ₹0 embed player! Click "Mark LIVE" below so worldwide viewers can watch on NEXTUBE.`
          : r.rtmpIngestUrl
            ? `Stream created! Copy your Stream Key into OBS/Streamlabs and click Mark LIVE.`
            : `Stream scheduled (${r.id}). Add a YouTube Live / Twitch / HLS URL or record locally below.`,
      );
      await loadStreams();
    } catch (e: any) {
      setErr(e?.message || 'Could not create live stream.');
    } finally {
      setBusy(false);
    }
  };

  const updateStreamStatus = async (id: string, action: 'start' | 'end') => {
    setErr(''); setMsg('');
    try {
      await api(`/live/${id}/${action}`, { method: 'POST' });
      setMsg(action === 'start' ? 'Stream is now LIVE on NEXTUBE!' : 'Stream ended.');
      await loadStreams();
    } catch (e: any) {
      setErr(e?.message || 'Could not update stream status.');
    }
  };

  const copyText = (val: string, label: string) => {
    navigator.clipboard?.writeText(val).then(() => setMsg(`${label} copied!`)).catch(() => {});
  };

  const renderEmbedPlayer = (parsed: ParsedEmbed) => {
    if (!parsed) return null;
    if (parsed.kind === 'hls') {
      return (
        <video controls playsInline autoPlay src={parsed.playUrl} style={{ width: '100%', maxHeight: 440, borderRadius: 10, background: '#000' }} />
      );
    }
    return (
      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: 10, overflow: 'hidden', background: '#000' }}>
        <iframe
          src={parsed.embedUrl}
          title={parsed.label}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          style={{ width: '100%', height: '100%', border: 0 }}
        />
      </div>
    );
  };

  const selectedEmbed = selectedStream ? extractEmbedFromStream(selectedStream) : null;

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radio size={22} color="#E50914" /> NEXTUBE Live Streaming
          </h2>
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 14 }}>
            ₹0 Worldwide Multi-Viewer Live Streaming via YouTube Live / Twitch / HLS embeds + Browser Camera/Screen Studio.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="badge ok">₹0 Live Embeds: Active (YouTube / Twitch / HLS)</span>
          <button className="btn btn-sm" onClick={loadStreams} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert ok">{msg}</div>}

      {/* Instant Watch / Play Live Embed */}
      <div className="card">
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Link2 size={18} /> Watch or Test Any Live Stream (YouTube Live / Twitch / HLS .m3u8)
        </h3>
        <form onSubmit={openQuickEmbed} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            style={{ flex: '1 1 280px' }}
            placeholder="Paste YouTube Live URL, Twitch URL, or https://.../index.m3u8"
            value={quickUrl}
            onChange={(e) => setQuickUrl(e.target.value)}
          />
          <button className="btn btn-primary" type="submit"><Play size={14} /> Load Live Player</button>
          {activeEmbed && (
            <button className="btn" type="button" onClick={() => setActiveEmbed(null)}>Close</button>
          )}
        </form>
        {activeEmbed && (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <div>
                <span className="badge red">● LIVE EMBED</span> <strong>{activeEmbed.label}</strong>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const shareUrl = `${window.location.origin}/?live=${encodeURIComponent(quickUrl.trim())}`;
                    copyText(shareUrl, 'Shareable NEXTUBE Live Link');
                  }}
                >
                  <Copy size={12} /> Copy Live Link
                </button>
                <a
                  className="btn btn-sm"
                  href={`https://wa.me/?text=${encodeURIComponent(`Watch live on NEXTUBE: ${window.location.origin}/?live=${encodeURIComponent(quickUrl.trim())}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  WhatsApp
                </a>
                <a
                  className="btn btn-sm"
                  href={`https://t.me/share/url?url=${encodeURIComponent(`${window.location.origin}/?live=${encodeURIComponent(quickUrl.trim())}`)}&text=${encodeURIComponent('Watch live on NEXTUBE!')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Telegram
                </a>
              </div>
            </div>
            {renderEmbedPlayer(activeEmbed)}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              <button type="button" className="chip" onClick={() => setReactions((r) => ({ ...r, fire: r.fire + 1 }))}>🔥 {reactions.fire}</button>
              <button type="button" className="chip" onClick={() => setReactions((r) => ({ ...r, heart: r.heart + 1 }))}>❤️ {reactions.heart}</button>
              <button type="button" className="chip" onClick={() => setReactions((r) => ({ ...r, clap: r.clap + 1 }))}>👏 {reactions.clap}</button>
              <button type="button" className="chip" onClick={() => setReactions((r) => ({ ...r, rocket: r.rocket + 1 }))}>🚀 {reactions.rocket}</button>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Session reactions</span>
            </div>
          </div>
        )}
      </div>

      {/* Live & Scheduled Directory */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Live &amp; Scheduled Broadcasts ({streams.length})</h3>
        {selectedStream && (
          <div style={{ marginBottom: 16, padding: 14, border: '1px solid var(--border)', borderRadius: 12, background: '#09090b' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div>
                <span className={`badge ${selectedStream.status === 'live' ? 'red' : 'warn'}`}>{selectedStream.status.toUpperCase()}</span>{' '}
                <strong>{selectedStream.title}</strong>
              </div>
              <button className="btn btn-sm" onClick={() => setSelectedStream(null)}>Close Player</button>
            </div>
            {selectedEmbed ? (
              renderEmbedPlayer(selectedEmbed)
            ) : (
              <div className="alert warn" style={{ margin: 0 }}>
                Stream is listed as <strong>{selectedStream.status}</strong>, but no YouTube Live / Twitch / HLS URL was attached to it yet.
              </div>
            )}
          </div>
        )}
        {streams.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', margin: 0 }}>
            No creators are streaming right now (zero fake streams policy). Start the first live broadcast below!
          </p>
        ) : (
          <div className="video-grid">
            {streams.map((s) => {
              const hasEmbed = Boolean(extractEmbedFromStream(s));
              return (
                <div key={s.id} className="card" style={{ marginBottom: 0, cursor: 'pointer' }} onClick={() => setSelectedStream(s)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span className={`badge ${s.status === 'live' ? 'red' : 'warn'}`}>{s.status === 'live' ? '● LIVE' : 'SCHEDULED'}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{hasEmbed ? 'Embed Ready' : (s.category || 'General')}</span>
                  </div>
                  <h4 style={{ margin: '0 0 6px' }}>{s.title}</h4>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                    {s.channel_name || 'Creator'} • {s.viewer_count || 0} viewers
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Browser Studio + Create Broadcast */}
      <div className="two-col" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Browser Camera &amp; Screen Studio (₹0 Free)</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 0 }}>
            Preview your webcam or screen directly in the browser and record a WebM replay to upload to NEXTUBE.
          </p>
          <div style={{ background: '#09090b', borderRadius: 12, overflow: 'hidden', aspectRatio: '16 / 9', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
            <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', display: studioMode === 'idle' ? 'none' : 'block' }} />
            {studioMode === 'idle' && (
              <span style={{ color: 'var(--text-muted)', fontSize: 14 }}>Click Start Camera or Share Screen to open studio</span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary btn-sm" onClick={startCamera}><Video size={14} /> Start Camera</button>
            <button className="btn btn-sm" onClick={startScreen}><Monitor size={14} /> Share Screen</button>
            {studioMode !== 'idle' && (
              <>
                <button className="btn btn-sm" onClick={toggleMic}>{micOn ? <Mic size={14} /> : <MicOff size={14} />} {micOn ? 'Mute' : 'Unmute'}</button>
                {studioMode === 'camera' && (
                  <button className="btn btn-sm" onClick={toggleCam}>{camOn ? <Video size={14} /> : <VideoOff size={14} />} {camOn ? 'Cam Off' : 'Cam On'}</button>
                )}
                <button className={`btn btn-sm ${recording ? 'btn-primary' : ''}`} onClick={toggleRecording}>
                  {recording ? <Square size={14} /> : <Circle size={14} />} {recording ? 'Stop Recording' : 'Record Session'}
                </button>
                <button className="btn btn-sm" onClick={stopPreview}>Stop Studio</button>
              </>
            )}
          </div>
          {recordedUrl && (
            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <a className="btn btn-primary btn-sm" href={recordedUrl} download={`nextube-live-${Date.now()}.webm`}>
                <Download size={14} /> Download Recorded Video (.webm)
              </a>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Upload this recording in Creator Studio!</span>
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Go Live on NEXTUBE (₹0 YouTube Live / Twitch / HLS)</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 0 }}>
            Start a free YouTube Live or Twitch broadcast, paste the link below, and click <strong>Mark LIVE</strong> so worldwide viewers watch directly on NEXTUBE.
          </p>
          {!user ? (
            <div>
              <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Sign in as a creator to publish your live broadcast to the NEXTUBE Live directory.</p>
              <button className="btn btn-primary" onClick={onRequireAuth}>Sign In to Go Live</button>
            </div>
          ) : (
            <>
              <form className="form-grid" onSubmit={createStream}>
                <div className="field">
                  <label>Broadcast Title</label>
                  <input required placeholder="e.g., Live Q&A with Creators" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="field">
                  <label>Live Stream URL (YouTube Live / Twitch / .m3u8)</label>
                  <input placeholder="https://www.youtube.com/live/..." value={embedUrlInput} onChange={(e) => setEmbedUrlInput(e.target.value)} />
                </div>
                <div className="field">
                  <label>Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Description (optional)</label>
                  <input placeholder="What will you stream today?" value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>
                <button className="btn btn-primary" type="submit" disabled={busy || !backendOnline}>
                  {busy ? 'Creating...' : 'Create Live Broadcast'}
                </button>
              </form>

              {myStreams.length > 0 && (
                <div style={{ marginTop: 18 }}>
                  <h4>My Streams ({myStreams.length})</h4>
                  <div style={{ display: 'grid', gap: 10 }}>
                    {myStreams.map((s) => (
                      <div key={s.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong>{s.title}</strong>
                          <span className={`badge ${s.status === 'live' ? 'red' : s.status === 'ended' ? 'ok' : 'warn'}`}>{s.status}</span>
                        </div>
                        {s.stream_key && provider?.configured && (
                          <div style={{ fontSize: 12, marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>Key: <code>{s.stream_key}</code></span>
                            <button className="btn btn-sm" type="button" onClick={() => copyText(s.stream_key, 'Stream Key')}><Copy size={12} /> Copy</button>
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                          {s.status !== 'live' && (
                            <button className="btn btn-primary btn-sm" type="button" onClick={() => updateStreamStatus(s.id, 'start')}>Mark LIVE</button>
                          )}
                          {s.status === 'live' && (
                            <button className="btn btn-sm" type="button" onClick={() => updateStreamStatus(s.id, 'end')}>End Stream</button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
