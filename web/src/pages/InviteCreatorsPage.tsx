import { useMemo, useState } from 'react';
import { Copy, Check, Share2, Mail, MessageCircle, ExternalLink, Link2, Send, UserPlus } from 'lucide-react';
import type { Lang } from '../i18n/strings';
import { api } from '../lib/api';

const SHARE_TEMPLATES: Record<string, { label: string; subject: string; body: (url: string, code: string) => string }> = {
  en: {
    label: 'English (EN)',
    subject: 'Join NEXTUBE — Your Videos. Your World.',
    body: (url, code) =>
      `Hey! I'm inviting you to launch your channel on NEXTUBE — an independent video & Shorts platform (proposed 70/30 ad share & 80/20 memberships). Join using my referral link: ${url} (code: ${code}).`,
  },
  hi: {
    label: 'हिंदी (HI)',
    subject: 'NEXTUBE पर अपना चैनल शुरू करें',
    body: (url, code) =>
      `नमस्ते! NEXTUBE पर अपना वीडियो और शॉर्ट्स चैनल शुरू करें (प्रस्तावित 70/30 विज्ञापन शेयर और 80/20 मेंबरशिप)। मेरे रेफ़रल लिंक से जुड़ें: ${url} (कोड: ${code}).`,
  },
  es: {
    label: 'Español (ES)',
    subject: 'Únete a NEXTUBE — Tus Videos. Tu Mundo.',
    body: (url, code) =>
      `¡Hola! Te invito a crear tu canal en NEXTUBE (videos y Shorts con propuesta 70/30 en anuncios y 80/20 en membresías). Enlace: ${url} (código: ${code}).`,
  },
  fr: {
    label: 'Français (FR)',
    subject: 'Rejoignez NEXTUBE — Vos Vidéos. Votre Monde.',
    body: (url, code) =>
      `Bonjour ! Lancez votre chaîne sur NEXTUBE. Rejoignez via ce lien : ${url} (code : ${code}).`,
  },
  de: {
    label: 'Deutsch (DE)',
    subject: 'Starte auf NEXTUBE — Deine Videos. Deine Welt.',
    body: (url, code) =>
      `Hallo! Starte deinen Kanal auf NEXTUBE über diesen Link: ${url} (Code: ${code}).`,
  },
  ja: {
    label: '日本語 (JA)',
    subject: 'NEXTUBEへのご招待',
    body: (url, code) =>
      `NEXTUBEでチャンネルを開設しませんか？招待リンク: ${url}（コード: ${code}）`,
  },
};

export function InviteCreatorsPage({ user, lang }: { user: any; lang: Lang }) {
  const defaultCode = user?.username ? `NXT-${String(user.username).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)}` : 'NXT-NEXTUBE';
  const [refCode, setRefCode] = useState(defaultCode);
  const [tplLang, setTplLang] = useState<string>(SHARE_TEMPLATES[lang] ? lang : 'en');
  const [copied, setCopied] = useState<'link' | 'msg' | ''>('');
  const [optIn, setOptIn] = useState({
    handle: '',
    displayName: '',
    platform: 'youtube',
    country: 'IN',
    language: SHARE_TEMPLATES[lang] ? lang : 'en',
    channel: 'email' as 'email' | 'whatsapp',
    email: '',
    whatsapp: '',
    consentVerified: false,
  });
  const [optBusy, setOptBusy] = useState(false);
  const [optErr, setOptErr] = useState('');
  const [optResult, setOptResult] = useState<{ referralCode: string; referralUrl: string; deliveryStatus: string; channel: string } | null>(null);

  const cleanCode = useMemo(
    () => refCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'NXT-NEXTUBE',
    [refCode],
  );

  const inviteUrl = useMemo(() => {
    const base = typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://creovoai-puneet.github.io/nextube/';
    return `${base}?ref=${encodeURIComponent(cleanCode)}`;
  }, [cleanCode]);

  const tpl = SHARE_TEMPLATES[tplLang] || SHARE_TEMPLATES.en;
  const message = tpl.body(inviteUrl, cleanCode);

  const copyText = async (text: string, kind: 'link' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopied(kind);
      setTimeout(() => setCopied(''), 2000);
    }
  };

  const nativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: tpl.subject, text: message, url: inviteUrl });
      } catch {
        // user canceled share sheet
      }
    } else {
      await copyText(message, 'msg');
    }
  };

  const submitOptIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setOptErr('');
    setOptResult(null);
    if (!optIn.consentVerified) {
      setOptErr('Please check the consent box to request your creator invite.');
      return;
    }
    setOptBusy(true);
    try {
      const r = await api('/recruitment/opt-in', {
        method: 'POST',
        body: JSON.stringify({
          handle: optIn.handle.trim(),
          displayName: optIn.displayName.trim() || optIn.handle.trim(),
          platform: optIn.platform,
          country: optIn.country,
          language: optIn.language,
          channel: optIn.channel,
          publicContactEmail: optIn.channel === 'email' ? optIn.email.trim() : undefined,
          whatsappOptInNumber: optIn.channel === 'whatsapp' ? optIn.whatsapp.trim() : undefined,
          consentVerified: true,
        }),
      });
      setOptResult(r);
      setRefCode(r.referralCode);
      setOptIn({ ...optIn, handle: '', displayName: '', email: '', whatsapp: '', consentVerified: false });
    } catch (error: any) {
      setOptErr(error?.message || 'Could not submit creator invite request.');
    } finally {
      setOptBusy(false);
    }
  };

  const waHref = `https://wa.me/?text=${encodeURIComponent(message)}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(tpl.subject)}&body=${encodeURIComponent(message)}`;
  const xHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(message)}`;
  const tgHref = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${encodeURIComponent(message)}`;
  const liHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(inviteUrl)}`;

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 190 }}>
        <img src="./brand/recruitment-banner.jpg" alt="Invite Creators to NEXTUBE" />
        <div className="hero-overlay">
          <h1>Creator Referral Link &amp; Self-Invite Hub</h1>
          <p>Creators can opt in directly for an instant referral code, or share your invite link voluntarily across WhatsApp, Telegram, LinkedIn, Instagram, YouTube, X, or email. Zero spam.</p>
        </div>
      </div>

      <div className="two-col" style={{ alignItems: 'start' }}>
        <div className="card form-grid">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link2 size={18} color="#E50914" /> Your Referral Link
          </h3>
          <div className="field">
            <label>Referral Code</label>
            <input value={refCode} onChange={(e) => setRefCode(e.target.value)} placeholder="NXT-NEXTUBE" />
          </div>
          <div className="field">
            <label>Shareable URL</label>
            <div className="inline-form">
              <input className="text-input" readOnly value={inviteUrl} />
              <button className="btn btn-primary btn-sm" type="button" onClick={() => copyText(inviteUrl, 'link')}>
                {copied === 'link' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy Link</>}
              </button>
            </div>
          </div>
          <div className="field">
            <label>Message Language</label>
            <select value={tplLang} onChange={(e) => setTplLang(e.target.value)}>
              {Object.entries(SHARE_TEMPLATES).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </div>
          <div className="alert" style={{ marginBottom: 0 }}>
            When a creator opens your link and registers, the referral code <code>{cleanCode}</code> is auto-filled and tracked when a live backend is connected.
          </div>
        </div>

        <div className="card form-grid">
          <h3 style={{ margin: 0 }}>Ready-to-Share Invite Message</h3>
          <textarea
            rows={5}
            readOnly
            value={message}
            style={{ width: '100%', padding: 12, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text)', fontSize: 13, lineHeight: 1.55 }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-primary btn-sm" type="button" onClick={() => copyText(message, 'msg')}>
              {copied === 'msg' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy Message</>}
            </button>
            <button className="btn btn-sm" type="button" onClick={nativeShare}>
              <Share2 size={14} /> Share
            </button>
            <a className="btn btn-sm" href={waHref} target="_blank" rel="noopener noreferrer">
              <MessageCircle size={14} /> WhatsApp
            </a>
            <a className="btn btn-sm" href={tgHref} target="_blank" rel="noopener noreferrer">
              <Send size={14} /> Telegram
            </a>
            <a className="btn btn-sm" href={liHref} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} /> LinkedIn
            </a>
            <a className="btn btn-sm" href={mailHref}>
              <Mail size={14} /> Email
            </a>
            <a className="btn btn-sm" href={xHref} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} /> X / Post
            </a>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
            Tip: For Instagram &amp; YouTube bios, paste the Referral URL directly or share the copied message in your community stories.
          </p>
        </div>
      </div>

      <form className="card form-grid" onSubmit={submitOptIn} style={{ marginTop: 16 }}>
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <UserPlus size={18} color="#E50914" /> Creator Self-Invite (Opt-In Auto Queue)
        </h3>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
          Are you a creator or influencer on YouTube, Instagram, TikTok, X, Facebook, or Twitch? Request your personal <code>NXT-XXXXXX</code> invite link here. Consent-verified only — unsubscribe anytime.
        </p>
        {optErr && <div className="alert error" style={{ marginBottom: 0 }}>{optErr}</div>}
        {optResult && (
          <div className="alert ok" style={{ marginBottom: 0 }}>
            Invite ready! Code: <code>{optResult.referralCode}</code> · Status: <strong>{optResult.deliveryStatus}</strong> ({optResult.channel}).
            {' '}Your share link above has been updated.
          </div>
        )}
        <div className="two-col">
          <div className="field">
            <label>Creator Handle</label>
            <input required placeholder="@yourhandle" value={optIn.handle} onChange={(e) => setOptIn({ ...optIn, handle: e.target.value })} />
          </div>
          <div className="field">
            <label>Display Name</label>
            <input placeholder="Your channel or name" value={optIn.displayName} onChange={(e) => setOptIn({ ...optIn, displayName: e.target.value })} />
          </div>
        </div>
        <div className="two-col">
          <div className="field">
            <label>Platform</label>
            <select value={optIn.platform} onChange={(e) => setOptIn({ ...optIn, platform: e.target.value })}>
              {['youtube', 'instagram', 'tiktok', 'x', 'facebook', 'twitch'].map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Invite Channel</label>
            <select value={optIn.channel} onChange={(e) => setOptIn({ ...optIn, channel: e.target.value as 'email' | 'whatsapp' })}>
              <option value="email">Email</option>
              <option value="whatsapp">WhatsApp (opt-in)</option>
            </select>
          </div>
        </div>
        <div className="two-col">
          {optIn.channel === 'email' ? (
            <div className="field">
              <label>Email Address</label>
              <input required type="email" placeholder="creator@domain.com" value={optIn.email} onChange={(e) => setOptIn({ ...optIn, email: e.target.value })} />
            </div>
          ) : (
            <div className="field">
              <label>WhatsApp Number (with country code)</label>
              <input required placeholder="+919876543210" value={optIn.whatsapp} onChange={(e) => setOptIn({ ...optIn, whatsapp: e.target.value })} />
            </div>
          )}
          <div className="field">
            <label>Language</label>
            <select value={optIn.language} onChange={(e) => setOptIn({ ...optIn, language: e.target.value as Lang })}>
              {Object.entries(SHARE_TEMPLATES).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
          </div>
        </div>
        <label style={{ display: 'flex', gap: 8, fontSize: 12, alignItems: 'center' }}>
          <input type="checkbox" checked={optIn.consentVerified} onChange={(e) => setOptIn({ ...optIn, consentVerified: e.target.checked })} required />
          I explicitly opt in to receive a one-time NEXTUBE creator invitation on my selected contact channel.
        </label>
        <button className="btn btn-primary" type="submit" disabled={optBusy}>
          {optBusy ? 'Generating Invite...' : 'Get My Creator Invite Link'}
        </button>
      </form>
    </div>
  );
}
