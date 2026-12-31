import { useEffect, useState } from 'react';
import { api } from '../lib/api';

const LEGAL_DOCS = [
  'Privacy Policy', 'Terms of Service', 'Creator Agreement', 'Advertiser Agreement',
  'Copyright Policy', 'Community Guidelines', 'Monetization Policy', 'Payment Policy',
  'Refund Policy', 'Data Deletion Policy',
];

export function AdvertiserPage({ user, onRequireAuth }: { user: any; onRequireAuth: () => void }) {
  const [data, setData] = useState<any>({ campaigns: [] });
  const [form, setForm] = useState({ companyName: '', name: '', format: 'pre_roll', budgetCents: 10000 });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = () => { if (user) api('/advertiser/campaigns').then(setData).catch(() => {}); };
  useEffect(() => { load(); }, [user]);

  if (!user) return <div className="card"><h2>NEXTUBE Advertiser Portal</h2><button className="btn btn-primary" onClick={onRequireAuth}>Sign In to Manage Campaigns</button></div>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setErr('');
    try {
      await api('/advertiser/campaigns', { method: 'POST', body: JSON.stringify(form) });
      setMsg('Campaign submitted for review (pending approval). No billing charged in zero-investment MVP.');
      load();
    } catch (e: any) {
      setErr(e?.message || 'Failed to submit campaign.');
    }
  };

  return (
    <div>
      {msg && <div className="alert ok">{msg}</div>}
      {err && <div className="alert error">{err}</div>}
      <div className="card form-grid">
        <h2>Advertiser Portal</h2>
        <form className="form-grid" onSubmit={submit}>
          <div className="two-col">
            <div className="field"><label>Company Name</label><input required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} /></div>
            <div className="field"><label>Campaign Name</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          </div>
          <div className="two-col">
            <div className="field"><label>Ad Format</label>
              <select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>
                <option value="pre_roll">Pre-roll</option><option value="mid_roll">Mid-roll</option><option value="post_roll">Post-roll</option><option value="display">Display</option><option value="shorts">Shorts</option>
              </select>
            </div>
            <div className="field"><label>Budget (USD cents)</label><input type="number" min={0} value={form.budgetCents} onChange={(e) => setForm({ ...form, budgetCents: Number(e.target.value) })} /></div>
          </div>
          <button className="btn btn-primary" type="submit">Submit Campaign</button>
        </form>
      </div>
      <div className="card">
        <h3>Your Campaigns ({data.campaigns.length})</h3>
        {data.campaigns.map((c: any) => <div key={c.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>{c.name} — <span className="badge">{c.format}</span> <span className="badge warn">{c.status}</span></div>)}
      </div>
    </div>
  );
}

export function PremiumPage() {
  const [payCfg, setPayCfg] = useState<any>(null);
  const [plan, setPlan] = useState<{ label: string; amountInr: number }>({ label: 'Monthly', amountInr: 99 });
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [rzpBusy, setRzpBusy] = useState(false);
  const [rzpMsg, setRzpMsg] = useState('');
  const [rzpErr, setRzpErr] = useState('');

  useEffect(() => {
    api('/payments/config').then(setPayCfg).catch(() => {});
  }, []);

  const upiId = payCfg?.upi?.upiId || 'takkar.puneet123-2@okicici';
  const payeeName = payCfg?.upi?.payeeName || 'NEXTUBE';
  const upiLink = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${plan.amountInr}&cu=INR&tn=${encodeURIComponent(`NEXTUBE Premium (${plan.label})`)}`;

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = upiId;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    }
  };

  const loadRazorpayScript = () =>
    new Promise<boolean>((resolve) => {
      if ((window as any).Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });

  const payWithRazorpay = async () => {
    setRzpErr('');
    setRzpMsg('');
    setRzpBusy(true);
    try {
      const ok = await loadRazorpayScript();
      if (!ok) {
        setRzpErr('Could not load Razorpay Checkout script. Check your internet connection.');
        return;
      }
      const order = await api('/payments/razorpay/order', {
        method: 'POST',
        body: JSON.stringify({ amountInr: plan.amountInr, plan: `premium_${plan.label.toLowerCase()}` }),
      });
      const rzp = new (window as any).Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: 'NEXTUBE',
        description: `NEXTUBE Premium (${plan.label})`,
        order_id: order.orderId,
        theme: { color: '#E50914' },
        handler: async (resp: any) => {
          try {
            const verified = await api('/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify({
                razorpay_order_id: resp.razorpay_order_id,
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
                amountPaise: order.amountPaise,
              }),
            });
            setRzpMsg(`Payment verified! NEXTUBE Premium is now active (ID: ${verified.paymentId}).`);
            try {
              (window as any).OrganicEngine?.trackPayingCustomer?.({ plan: plan.label, paymentId: verified?.paymentId });
            } catch {}
          } catch (e: any) {
            setRzpErr(e?.message || 'Payment verification failed.');
          }
        },
      });
      rzp.on('payment.failed', (resp: any) => {
        setRzpErr(resp?.error?.description || 'Razorpay payment failed.');
      });
      rzp.open();
    } catch (e: any) {
      setRzpErr(e?.message || 'Could not start Razorpay checkout. Make sure you are signed in.');
    } finally {
      setRzpBusy(false);
    }
  };

  const plans = [
    { label: 'Monthly', amountInr: 99 },
    { label: 'Quarterly', amountInr: 299 },
    { label: 'Yearly', amountInr: 999 },
  ];

  return (
    <div>
      <div className="hero-banner" style={{ minHeight: 220 }}>
        <img src="./brand/premium-banner.jpg" alt="NEXTUBE Premium" />
        <div className="hero-overlay">
          <h1>NEXTUBE Premium</h1>
          <p>Ad-free viewing where supported, exclusive creator perks, and higher playback priority. Pay via Google Pay / UPI or Razorpay.</p>
        </div>
      </div>

      <div className="two-col">
        <div className="card form-grid">
          <h3 style={{ margin: 0 }}>Pay via Google Pay / UPI (Direct)</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {plans.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`btn btn-sm ${plan.amountInr === p.amountInr ? 'btn-primary' : ''}`}
                onClick={() => setPlan(p)}
              >
                {p.label} · ₹{p.amountInr}
              </button>
            ))}
          </div>
          <div className="field">
            <label>Official UPI ID (GPay / PhonePe / Paytm)</label>
            <div className="inline-form">
              <input className="text-input" readOnly value={upiId} />
              <button className="btn btn-sm" type="button" onClick={copyUpi}>
                {copiedUpi ? 'Copied' : 'Copy UPI ID'}
              </button>
            </div>
          </div>
          <a className="btn btn-primary" href={upiLink}>
            Pay ₹{plan.amountInr} via GPay / UPI
          </a>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
            Tip: On mobile, the button opens your UPI app (GPay/PhonePe/Paytm) directly. For instant automatic membership activation, use Razorpay below.
          </p>
        </div>

        <div className="card form-grid">
          <h3 style={{ margin: 0 }}>Razorpay Checkout (Cards / NetBanking / UPI)</h3>
          <div>
            <span className={`badge ${payCfg?.razorpay?.configured ? 'ok' : 'warn'}`}>
              Razorpay: {payCfg?.razorpay?.status || 'awaiting_provider'}
            </span>
          </div>
          {rzpMsg && <div className="alert ok" style={{ marginBottom: 0 }}>{rzpMsg}</div>}
          {rzpErr && <div className="alert error" style={{ marginBottom: 0 }}>{rzpErr}</div>}
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            {payCfg?.razorpay?.configured
              ? 'Razorpay is connected and ready for verified automatic order & signature checkout.'
              : 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Render Environment to enable automated Razorpay checkout + webhook verification.'}
          </p>
          <button
            className="btn btn-primary"
            type="button"
            disabled={rzpBusy || !payCfg?.razorpay?.configured}
            onClick={payWithRazorpay}
          >
            {rzpBusy ? 'Opening Razorpay...' : `Pay ₹${plan.amountInr} via Razorpay`}
          </button>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            <li>Ad-free viewing where supported</li>
            <li>80/20 proposed creator membership &amp; Super Thanks share</li>
            <li>Verified HMAC-SHA256 payment ledger</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

export function AboutPage() {
  return (
    <div className="card">
      <img src="./brand/desktop-promo-banner.svg" alt="NEXTUBE Desktop" style={{ width: '100%', borderRadius: 14, marginBottom: 16 }} />
      <h2>About NEXTUBE</h2>
      <p><strong>Tagline:</strong> Your Videos. Your World.</p>
      <p><strong>Developer Credit:</strong> Developed by Puneet.</p>
      <p style={{ color: 'var(--text-muted)' }}>Built under the Zero-Investment MVP Policy: no paid APIs activated, no fabricated users/views/revenue, transparent awaiting_provider states for third-party credentials.</p>
    </div>
  );
}

export function ContactUnsubscribePage() {
  const [contact, setContact] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(''); setErr('');
    try {
      const r = await api('/unsubscribe', { method: 'POST', body: JSON.stringify({ contact }) });
      setMsg(r.message);
      setContact('');
    } catch (e: any) {
      setErr(e?.message || 'Unable to process unsubscribe request.');
    }
  };
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card">
        <h2>Promote &amp; Sponsor With Us</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>
          Want to promote your brand, app, channel, or event across <strong>NEXTUBE</strong>, <strong>Love Connect</strong>, and <strong>Bandhan Matrimony</strong> (India, USA, Japan &amp; Worldwide)?
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
          <a
            className="btn btn-primary"
            style={{ background: '#16a34a' }}
            href="https://wa.me/917009617669?text=Hi%20Puneet%2C%20I%20want%20to%20discuss%20a%20promotion%20on%20NEXTUBE."
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp for Promotion (+91 7009617669)
          </a>
          <a className="btn btn-primary" href="mailto:puneettakkar293@gmail.com?subject=Promotion%20%26%20Sponsorship%20Inquiry">
            Email (puneettakkar293@gmail.com)
          </a>
          <a className="btn" href="/promote.html">Open Promotion Form →</a>
        </div>
      </div>
      <div className="card">
        <h2>Contact &amp; Unsubscribe</h2>
        {msg && <div className="alert ok">{msg}</div>}
        {err && <div className="alert error">{err}</div>}
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Opt out of any future NEXTUBE creator recruitment invitations immediately.</p>
        <form className="inline-form" onSubmit={submit} style={{ maxWidth: 460 }}>
          <input className="text-input" required placeholder="Email or phone number" value={contact} onChange={(e) => setContact(e.target.value)} />
          <button className="btn btn-primary" type="submit">Unsubscribe</button>
        </form>
      </div>
    </div>
  );
}

export function LegalPage() {
  const [selected, setSelected] = useState(LEGAL_DOCS[0]);
  return (
    <div className="card">
      <h2>Legal &amp; Compliance Documents (Draft v1.0.0)</h2>
      <div className="alert">Professional legal review is required before commercial launch.</div>
      <div className="chips-row">
        {LEGAL_DOCS.map((d) => <button key={d} className={`chip ${selected === d ? 'active' : ''}`} onClick={() => setSelected(d)}>{d}</button>)}
      </div>
      <h3>{selected}</h3>
      <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--text-muted)' }}>
        This v1.0.0 policy draft governs use of NEXTUBE — Your Videos. Your World. (Developed by Puneet.). All digital acceptances are logged with timestamps, document version, and audit trail in the backend database. No card numbers or raw bank credentials are stored directly. Repeat copyright infringers face takedown and account suspension following human review. Users may request data deletion or opt out of recruitment communications at any time.
      </p>
    </div>
  );
}
