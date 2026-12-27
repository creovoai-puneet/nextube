import { useEffect, useState } from 'react';
import { api } from '../lib/api';

export function ShortsPage({ onOpen }: { onOpen: (id: string) => void }) {
  const [shorts, setShorts] = useState<any[]>([]);
  useEffect(() => { api('/videos?feed=shorts').then((d) => setShorts(d.videos || [])).catch(() => {}); }, []);

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 190 }}>
        <img src="./brand/shorts-banner.jpg" alt="NEXTUBE Shorts" />
        <div className="hero-overlay">
          <h1>NEXTUBE Shorts</h1>
          <p>Vertical short-form streaming optimized for mobile, swipe navigation, and creator discovery.</p>
        </div>
      </div>
      {shorts.length === 0 ? (
        <div className="empty-box">
          <img src="./brand/empty-state.svg" alt="No Shorts" />
          <p>No public Shorts uploaded yet. Upload a vertical Short from Creator Studio.</p>
        </div>
      ) : (
        shorts.map((s) => (
          <div className="shorts-card" key={s.id}>
            <video src={`/api/videos/${s.id}/stream`} controls loop playsInline muted />
            <div style={{ position: 'absolute', left: 14, right: 14, bottom: 52, color: '#fff', textShadow: '0 2px 8px #000', cursor: 'pointer' }} onClick={() => onOpen(s.id)}>
              <strong>{s.title}</strong>
              <div style={{ fontSize: 12 }}>@{s.channel_handle} • {s.views_count} views</div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
