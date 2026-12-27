import { useEffect, useState } from 'react';
import { api, apiUrl, isStaticPreviewHost } from '../lib/api';
import { DICT, type Lang } from '../i18n/strings';

export function ShortsPage({
  onOpen,
  theme,
  lang,
  backendOnline,
}: {
  onOpen: (id: string) => void;
  theme: 'dark' | 'light';
  lang: Lang;
  backendOnline: boolean;
}) {
  const t = DICT[lang];
  const [shorts, setShorts] = useState<any[]>([]);
  const emptyStateSrc = theme === 'dark' ? './brand/empty-state.svg' : './brand/empty-state-light.svg';

  useEffect(() => {
    if (isStaticPreviewHost() || !backendOnline) {
      setShorts([]);
      return;
    }
    api('/videos?feed=shorts').then((d) => setShorts(d.videos || [])).catch(() => setShorts([]));
  }, [backendOnline]);

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 190 }}>
        <img src="./brand/shorts-banner.jpg" alt="NEXTUBE Shorts" />
        <div className="hero-overlay">
          <h1>NEXTUBE {t.shorts}</h1>
          <p>Vertical short-form streaming optimized for mobile, swipe navigation, and creator discovery.</p>
        </div>
      </div>
      {shorts.length === 0 ? (
        <div className="empty-box">
          <img src={emptyStateSrc} alt="No Shorts" />
          <p>{!backendOnline && isStaticPreviewHost() ? t.staticFeedNote : t.emptyShorts}</p>
        </div>
      ) : (
        shorts.map((s) => (
          <div className="shorts-card" key={s.id}>
            <video src={apiUrl(`/videos/${s.id}/stream`)} controls loop playsInline muted />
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
