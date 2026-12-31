import { useCallback, useEffect, useState } from 'react';
import {
  Home, Flame, Film, Radio, Library, Video, Megaphone, Crown, ShieldCheck,
  Info, Mail, FileText, Search, Sun, Moon, Menu, X, Globe, LogOut, UserCheck, Share2,
} from 'lucide-react';
import { api, getToken, isStaticPreviewHost, setToken } from './lib/api';
import { DICT, type Lang } from './i18n/strings';
import { VideoCard } from './components/VideoCard';
import { WatchPage } from './pages/WatchPage';
import { ShortsPage } from './pages/ShortsPage';
import { LivePage } from './pages/LivePage';
import { AuthPage } from './pages/AuthPage';
import { CreatorStudioPage } from './pages/CreatorStudioPage';
import { AdminPage } from './pages/AdminPage';
import { InviteCreatorsPage } from './pages/InviteCreatorsPage';
import { AdvertiserPage, PremiumPage, AboutPage, ContactUnsubscribePage, LegalPage } from './pages/InfoAndLegalPages';

type Route =
  | 'home' | 'trending' | 'shorts' | 'live' | 'library' | 'studio'
  | 'advertiser' | 'premium' | 'admin' | 'invite' | 'auth' | 'watch' | 'channel'
  | 'about' | 'contact' | 'legal' | 'search';

const CATEGORIES = ['All', 'Technology', 'Education', 'Music', 'Gaming', 'News', 'Sports', 'General'];

export default function App() {
  const [route, setRoute] = useState<Route>('home');
  const [referralCode, setReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = new URLSearchParams(window.location.search).get('ref') || '';
    if (fromUrl.trim()) {
      const clean = fromUrl.trim().toUpperCase().slice(0, 32);
      sessionStorage.setItem('nextube_ref_code', clean);
      return clean;
    }
    return sessionStorage.getItem('nextube_ref_code') || '';
  });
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
  const emptyStateSrc = theme === 'dark' ? './brand/empty-state.svg' : './brand/empty-state-light.svg';
  const backendOnline = Boolean(health?.ok);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('ref')) {
        setRoute('auth');
      } else if (qs.get('live')) {
        setRoute('live');
      }
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const refreshSession = useCallback(async () => {
    if (isStaticPreviewHost()) {
      setHealth(null);
      setUser(null);
      return;
    }
    const h = await api('/health').catch(() => null);
    setHealth(h);
    if (!h?.ok) {
      setUser(null);
      return;
    }
    if (getToken()) {
      try {
        const me = await api('/auth/me');
        setUser({ ...me.user, channel: me.channel });
      } catch {
        setToken('');
        setUser(null);
      }
    } else {
      setUser(null);
    }
  }, []);

  useEffect(() => { refreshSession(); }, [refreshSession]);

  useEffect(() => {
    if (route === 'home' || route === 'trending' || route === 'search') {
      if (isStaticPreviewHost() || (health !== null && !health.ok)) {
        setVideos([]);
        return;
      }
      if (health === null) return;
      const params = new URLSearchParams({ feed: route === 'trending' ? 'trending' : route === 'search' ? 'search' : 'home' });
      if (category !== 'All') params.set('category', category);
      if (route === 'search' && searchQ.trim()) params.set('q', searchQ.trim());
      api(`/videos?${params.toString()}`).then((d) => setVideos(d.videos || [])).catch(() => setVideos([]));
    }
    if (route === 'library' && user && backendOnline) {
      api('/library').then(setLibrary).catch(() => {});
    }
  }, [route, category, user, health, backendOnline]);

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
    setSidebarOpen(false);
    if (!backendOnline) {
      setVideos([]);
      return;
    }
    const params = new URLSearchParams({ feed: 'search', q: searchQ.trim() });
    if (category !== 'All') params.set('category', category);
    api(`/videos?${params.toString()}`).then((d) => setVideos(d.videos || [])).catch(() => setVideos([]));
  };

  const navItems: { r: Route; label: string; icon: any }[] = [
    { r: 'home', label: t.home, icon: Home },
    { r: 'trending', label: t.trending, icon: Flame },
    { r: 'shorts', label: t.shorts, icon: Film },
    { r: 'live', label: 'Live', icon: Radio },
    { r: 'library', label: t.library, icon: Library },
    { r: 'studio', label: t.studio, icon: Video },
    { r: 'invite', label: t.invite, icon: Share2 },
    { r: 'advertiser', label: t.advertiser, icon: Megaphone },
    { r: 'premium', label: t.premium, icon: Crown },
    { r: 'admin', label: t.admin, icon: ShieldCheck },
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button
            className="icon-btn mobile-menu-btn"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={t.menuLabel}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <img
            className="brand-logo"
            src={theme === 'dark' ? './brand/logo-dark.svg' : './brand/logo-light.svg'}
            alt="NEXTUBE"
            width={120}
            height={32}
            onClick={() => nav('home')}
          />
        </div>
        <form className="search-form" onSubmit={doSearch}>
          <input placeholder={t.search} value={searchQ} onChange={(e) => setSearchQ(e.target.value)} />
          <button type="submit" aria-label={t.searchLabel}><Search size={16} /></button>
        </form>
        <div className="topbar-right">
          <button
            className="btn btn-sm"
            onClick={() => setLang(lang === 'en' ? 'hi' : lang === 'hi' ? 'es' : 'en')}
            title="Language"
            aria-label="Language"
          >
            <Globe size={14} /> {lang.toUpperCase()}
          </button>
          <button
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          {user ? (
            <button className="btn btn-sm" onClick={signOut}><LogOut size={14} /> <span className="signin-text">{user.username}</span></button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => nav('auth')} aria-label={t.signin}>
              <UserCheck size={14} /> <span className="signin-text">{t.signin}</span>
            </button>
          )}
        </div>
      </header>

      <div className="layout-body">
        {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />}
        <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-header-mobile">
            <img
              className="brand-logo"
              src={theme === 'dark' ? './brand/logo-dark.svg' : './brand/logo-light.svg'}
              alt="NEXTUBE"
              width={120}
              height={32}
              onClick={() => nav('home')}
            />
            <button className="icon-btn" onClick={() => setSidebarOpen(false)} aria-label={t.closeMenu}>
              <X size={18} />
            </button>
          </div>
          {navItems.map(({ r, label, icon: Icon }) => (
            <button key={r} className={`nav-btn ${route === r ? 'active' : ''}`} onClick={() => nav(r)}>
              <Icon size={18} /> <span>{label}</span>
            </button>
          ))}
          <div className="sidebar-sep" />
          <button className={`nav-btn ${route === 'about' ? 'active' : ''}`} onClick={() => nav('about')}><Info size={18} /> <span>{t.about}</span></button>
          <button className={`nav-btn ${route === 'contact' ? 'active' : ''}`} onClick={() => nav('contact')}><Mail size={18} /> <span>{t.contact}</span></button>
          <button className={`nav-btn ${route === 'legal' ? 'active' : ''}`} onClick={() => nav('legal')}><FileText size={18} /> <span>{t.legal}</span></button>
          <div className="sidebar-credit">
            <strong>NEXTUBE</strong><br />
            {t.tagline}<br />
            {t.developedBy}<br />
            <span className="badge ok" style={{ marginTop: 6 }}>{t.paidApis}: {health?.paidServicesEnabled ? 'ON' : 'OFF'}</span>
          </div>
        </aside>

        <main className="main-content">
          {(route === 'home' || route === 'trending' || route === 'search') && (
            <>
              {route === 'home' && (
                <div className="hero-banner">
                  <img src="./brand/hero-banner.webp" alt="NEXTUBE Hero" width={800} height={409} fetchPriority="high" />
                  <div className="hero-overlay">
                    <h1>{t.heroTitle}</h1>
                    <p>{t.heroSub}</p>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <button className="btn btn-primary" onClick={() => nav(user ? 'studio' : 'auth')}>{t.joinCreator}</button>
                      <button className="btn" onClick={() => nav('shorts')}>{t.shorts}</button>
                      <button className="btn" onClick={() => nav('live')}>● Live</button>
                    </div>
                  </div>
                </div>
              )}
              <div className="chips-row">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    className={`chip ${category === c ? 'active' : ''}`}
                    onClick={() => setCategory(c)}
                  >
                    {t[`cat_${c}`] || c}
                  </button>
                ))}
              </div>
              {videos.length === 0 ? (
                <div className="empty-box">
                  <img src={emptyStateSrc} alt="Empty feed" width={160} height={120} />
                  <p>{!backendOnline && isStaticPreviewHost() ? t.staticFeedNote : t.emptyFeed}</p>
                </div>
              ) : (
                <div className="video-grid">
                  {videos.map((v) => <VideoCard key={v.id} video={v} onOpen={openVideo} />)}
                </div>
              )}
            </>
          )}

          {route === 'shorts' && <ShortsPage onOpen={openVideo} theme={theme} lang={lang} backendOnline={backendOnline} />}
          {route === 'live' && <LivePage user={user} backendOnline={backendOnline} onRequireAuth={() => nav('auth')} />}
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
              <div className="card"><h3>{t.library}</h3><button className="btn btn-primary" onClick={() => nav('auth')}>{t.signInLibrary}</button></div>
            )
          )}
          {route === 'invite' && <InviteCreatorsPage user={user} lang={lang} />}
          {route === 'auth' && (
            <AuthPage
              ownerBootstrapped={Boolean(health?.ownerBootstrapped)}
              backendOnline={backendOnline}
              lang={lang}
              referralCode={referralCode}
              onBackendChanged={refreshSession}
              onSuccess={async () => {
                sessionStorage.removeItem('nextube_ref_code');
                setReferralCode('');
                await refreshSession();
                nav('studio');
              }}
            />
          )}
          {route === 'studio' && <CreatorStudioPage user={user} onRequireAuth={() => nav('auth')} onOpenVideo={openVideo} />}
          {route === 'admin' && (
            <AdminPage
              user={user}
              backendOnline={backendOnline}
              onBackendChanged={refreshSession}
              onRequireAuth={() => nav('auth')}
            />
          )}
          {route === 'advertiser' && <AdvertiserPage user={user} onRequireAuth={() => nav('auth')} />}
          {route === 'premium' && <PremiumPage />}
          {route === 'about' && <AboutPage />}
          {route === 'contact' && <ContactUnsubscribePage />}
          {route === 'legal' && <LegalPage />}
          <footer style={{ marginTop: 32, paddingTop: 16, borderTop: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: 'var(--text-muted)' }}>
            <span>Discover NEXTUBE:</span>
            <a href="/youtube-alternative.html">YouTube Alternative</a>
            <a href="/creators.html">For Creators</a>
            <a href="/shorts.html">Shorts</a>
            <a href="/live-streaming.html">Live Streaming</a>
            <a href="/monetization.html">Monetization</a>
            <a href="/india-creators.html">India Creators</a>
            <a href="/usa-creators.html">USA</a>
            <a href="/japan-creators.html">Japan (日本語)</a>
            <a href="/china-creators.html">Chinese (中文)</a>
            <a href="/college-creators.html">College Students</a>
            <a href="/promote.html"><strong>Promote / Sponsor</strong></a>
            <a href="/sitemap.xml">Sitemap</a>
          </footer>
        </main>
      </div>
    </div>
  );
}
