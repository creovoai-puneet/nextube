import { useEffect, useState } from 'react';
import {
  Home, Flame, Film, Library, Video, Megaphone, Crown, ShieldCheck,
  Info, Mail, FileText, Search, Sun, Moon, Menu, Globe, LogOut, UserCheck,
} from 'lucide-react';
import { api, getToken, setToken } from './lib/api';
import { DICT, type Lang } from './i18n/strings';
import { VideoCard } from './components/VideoCard';
import { WatchPage } from './pages/WatchPage';
import { ShortsPage } from './pages/ShortsPage';
import { AuthPage } from './pages/AuthPage';
import { CreatorStudioPage } from './pages/CreatorStudioPage';
import { AdminPage } from './pages/AdminPage';
import { AdvertiserPage, PremiumPage, AboutPage, ContactUnsubscribePage, LegalPage } from './pages/InfoAndLegalPages';

type Route =
  | 'home' | 'trending' | 'shorts' | 'library' | 'studio'
  | 'advertiser' | 'premium' | 'admin' | 'auth' | 'watch' | 'channel'
  | 'about' | 'contact' | 'legal' | 'search';

const CATEGORIES = ['All', 'Technology', 'Education', 'Music', 'Gaming', 'News', 'Sports', 'General'];

export default function App() {
  const [route, setRoute] = useState<Route>('home');
  const [activeVideoId, setActiveVideoId] = useState('');
  const [activeChannel, setActiveChannel] = useState<any>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [lang, setLang] = useState<Lang>('en');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [health, setHealth] = useState<any>(null);
  const [user, setUser] = useState<any>(null);
  const [videos, setVideos] = useState<any[]>([]);
  const [category, setCategory] = useState('All');
  const [searchQ, setSearchQ] = useState('');
  const [library, setLibrary] = useState<any>({ history: [], watchLater: [], subscriptions: [] });

  const t = DICT[lang];

  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);

  const refreshSession = async () => {
    const h = await api('/health').catch(() => null);
    setHealth(h);
    if (getToken()) {
      try {
        const me = await api('/auth/me');
        setUser({ ...me.user, channel: me.channel });
      } catch {
        setToken('');
        setUser(null);
      }
    } else setUser(null);
  };

  useEffect(() => { refreshSession(); }, []);

  useEffect(() => {
    if (route === 'home' || route === 'trending' || route === 'search') {
      const params = new URLSearchParams({ feed: route === 'trending' ? 'trending' : 'home' });
      if (category !== 'All') params.set('category', category);
      if (route === 'search' && searchQ.trim()) params.set('q', searchQ.trim());
      api(`/videos?${params.toString()}`).then((d) => setVideos(d.videos || [])).catch(() => setVideos([]));
    }
    if (route === 'library' && user) {
      api('/library').then(setLibrary).catch(() => {});
    }
  }, [route, category, user]);

  const openVideo = (id: string) => { setActiveVideoId(id); setRoute('watch'); setSidebarOpen(false); };
  const openChannel = async (handle: string) => {
    const d = await api(`/channels/${handle}`).catch(() => null);
    if (d) { setActiveChannel(d); setRoute('channel'); }
  };
  const nav = (r: Route) => { setRoute(r); setSidebarOpen(false); };
  const signOut = () => { setToken(''); setUser(null); nav('home'); };

  const doSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setRoute('search');
    const params = new URLSearchParams({ feed: 'search', q: searchQ.trim() });
    api(`/videos?${params.toString()}`).then((d) => setVideos(d.videos || [])).catch(() => {});
  };

  const navItems: { r: Route; label: string; icon: any }[] = [
    { r: 'home', label: t.home, icon: Home },
    { r: 'trending', label: t.trending, icon: Flame },
    { r: 'shorts', label: t.shorts, icon: Film },
    { r: 'library', label: t.library, icon: Library },
    { r: 'studio', label: t.studio, icon: Video },
    { r: 'advertiser', label: t.advertiser, icon: Megaphone },
    { r: 'premium', label: t.premium, icon: Crown },
    { r: 'admin', label: t.admin, icon: ShieldCheck },
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button className="icon-btn mobile-menu-btn" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Menu"><Menu size={18} /></button>
          <img className="brand-logo" src={theme === 'dark' ? './brand/logo-dark.svg' : './brand/logo-light.svg'} alt="NEXTUBE" onClick={() => nav('home')} />
        </div>
        <form className="search-form" onSubmit={doSearch}>
          <input placeholder={t.search} value={searchQ} onChange={(e) => setSearchQ(e.target.value)} />
          <button type="submit" aria-label="Search"><Search size={16} /></button>
        </form>
        <div className="topbar-right">
          <button className="btn btn-sm" onClick={() => setLang(lang === 'en' ? 'hi' : lang === 'hi' ? 'es' : 'en')} title="Language">
            <Globe size={14} /> {lang.toUpperCase()}
          </button>
          <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          {user ? (
            <button className="btn btn-sm" onClick={signOut}><LogOut size={14} /> {user.username}</button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => nav('auth')}><UserCheck size={14} /> {t.signin}</button>
          )}
        </div>
      </header>

      <div className="layout-body">
        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          {navItems.map(({ r, label, icon: Icon }) => (
            <button key={r} className={`nav-btn ${route === r ? 'active' : ''}`} onClick={() => nav(r)}>
              <Icon size={18} /> <span>{label}</span>
            </button>
          ))}
          <div className="sidebar-sep" />
          <button className={`nav-btn ${route === 'about' ? 'active' : ''}`} onClick={() => nav('about')}><Info size={18} /> {t.about}</button>
          <button className={`nav-btn ${route === 'contact' ? 'active' : ''}`} onClick={() => nav('contact')}><Mail size={18} /> {t.contact}</button>
          <button className={`nav-btn ${route === 'legal' ? 'active' : ''}`} onClick={() => nav('legal')}><FileText size={18} /> {t.legal}</button>
          <div className="sidebar-credit">
            <strong>NEXTUBE</strong><br />
            Your Videos. Your World.<br />
            Developed by Puneet.<br />
            <span className="badge ok" style={{ marginTop: 6 }}>Paid APIs: {health?.paidServicesEnabled ? 'ON' : 'OFF'}</span>
          </div>
        </aside>

        <main className="main-content">
          {(route === 'home' || route === 'trending' || route === 'search') && (
            <>
              {route === 'home' && (
                <div className="hero-banner">
                  <img src="./brand/hero-banner.jpg" alt="NEXTUBE Hero" />
                  <div className="hero-overlay">
                    <h1>{t.heroTitle}</h1>
                    <p>{t.heroSub}</p>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <button className="btn btn-primary" onClick={() => nav(user ? 'studio' : 'auth')}>{t.joinCreator}</button>
                      <button className="btn" onClick={() => nav('shorts')}>{t.shorts}</button>
                    </div>
                  </div>
                </div>
              )}
              <div className="chips-row">
                {CATEGORIES.map((c) => <button key={c} className={`chip ${category === c ? 'active' : ''}`} onClick={() => setCategory(c)}>{c}</button>)}
              </div>
              {videos.length === 0 ? (
                <div className="empty-box">
                  <img src="./brand/empty-state.svg" alt="Empty feed" />
                  <p>No public videos yet — zero fake data seeded. Upload your first real video from Creator Studio!</p>
                </div>
              ) : (
                <div className="video-grid">
                  {videos.map((v) => <VideoCard key={v.id} video={v} onOpen={openVideo} />)}
                </div>
              )}
            </>
          )}

          {route === 'shorts' && <ShortsPage onOpen={openVideo} />}
          {route === 'watch' && activeVideoId && <WatchPage videoId={activeVideoId} user={user} onOpenChannel={openChannel} onRequireAuth={() => nav('auth')} />}
          {route === 'channel' && activeChannel && (
            <div>
              <div className="card">
                <h2>{activeChannel.channel.name}</h2>
                <p style={{ color: 'var(--text-muted)' }}>@{activeChannel.channel.handle} • {activeChannel.channel.subscriber_count} subscribers • {activeChannel.channel.total_views} views</p>
              </div>
              <div className="video-grid">{activeChannel.videos.map((v: any) => <VideoCard key={v.id} video={{ ...v, channel_name: activeChannel.channel.name }} onOpen={openVideo} />)}</div>
            </div>
          )}
          {route === 'library' && (
            user ? (
              <div className="two-col">
                <div className="card"><h3>Watch Later ({library.watchLater.length})</h3>{library.watchLater.map((v: any) => <div key={v.id} style={{ cursor: 'pointer', padding: '8px 0', borderBottom: '1px solid var(--border)' }} onClick={() => openVideo(v.id)}>{v.title}</div>)}</div>
                <div className="card"><h3>Watch History ({library.history.length})</h3>{library.history.map((v: any) => <div key={v.id} style={{ cursor: 'pointer', padding: '8px 0', borderBottom: '1px solid var(--border)' }} onClick={() => openVideo(v.id)}>{v.title}</div>)}</div>
              </div>
            ) : (
              <div className="card"><h3>Library</h3><button className="btn btn-primary" onClick={() => nav('auth')}>Sign In to view your Library</button></div>
            )
          )}
          {route === 'auth' && <AuthPage ownerBootstrapped={Boolean(health?.ownerBootstrapped)} onSuccess={async () => { await refreshSession(); nav('studio'); }} />}
          {route === 'studio' && <CreatorStudioPage user={user} onRequireAuth={() => nav('auth')} onOpenVideo={openVideo} />}
          {route === 'admin' && <AdminPage user={user} backendOnline={Boolean(health?.ok)} onRequireAuth={() => nav('auth')} />}
          {route === 'advertiser' && <AdvertiserPage user={user} onRequireAuth={() => nav('auth')} />}
          {route === 'premium' && <PremiumPage />}
          {route === 'about' && <AboutPage />}
          {route === 'contact' && <ContactUnsubscribePage />}
          {route === 'legal' && <LegalPage />}
        </main>
      </div>
    </div>
  );
}
