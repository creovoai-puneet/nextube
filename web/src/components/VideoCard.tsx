import { Play, CheckCircle2 } from 'lucide-react';

export function VideoCard({ video, onOpen }: { video: any; onOpen: (id: string) => void }) {
  return (
    <div className="video-card" onClick={() => onOpen(video.id)}>
      <div className="video-thumb">
        <Play size={38} color="#E50914" fill="#E50914" opacity={0.85} />
        <span className="video-badge">{video.is_short ? 'SHORT' : (video.category || 'HD')}</span>
      </div>
      <div className="video-meta">
        <h3>{video.title}</h3>
        <p style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span>{video.channel_name || 'Creator'}</span>
          {Boolean(video.channel_verified) && <CheckCircle2 size={13} color="#E50914" />}
        </p>
        <p>{video.views_count || 0} views • {video.likes_count || 0} likes</p>
      </div>
    </div>
  );
}
