'use client';

import { useEffect, useRef, useState } from 'react';

// "Meldingen": switches push notifications on for THIS device (each person
// does it once on their own laptop/phone) and picks what it should tell them.
// Hidden when the browser can't do push or the server has no keys yet.
const CATS = [
  { key: 'check', label: 'Scripts om na te kijken', hint: 'Nieuwe brief, klant past script aan, geen voorstel past, klant reageert op tegenvoorstel' },
  { key: 'other', label: 'Overige updates', hint: 'Klant bevestigt alles, feedback op een review' },
];

function b64ToUint8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function PushBell() {
  const [supported, setSupported] = useState(false);
  const [serverKey, setServerKey] = useState('');
  const [sub, setSub] = useState(null);
  const [cats, setCats] = useState(['check']);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [denied, setDenied] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    let alive = true;
    (async () => {
      try {
        const k = await (await fetch('/api/dashboard/push/key')).json();
        if (!alive || !k.enabled) return;
        setServerKey(k.key);
        setSupported(true);
        setDenied(Notification.permission === 'denied');
        const reg = await navigator.serviceWorker.register('/sw.js');
        const existing = await reg.pushManager.getSubscription();
        if (!alive) return;
        if (existing) {
          setSub(existing);
          const r = await (await fetch('/api/dashboard/push/subscribe?endpoint=' + encodeURIComponent(existing.endpoint))).json();
          if (alive && r.subscribed) setCats(r.categories);
        }
      } catch (e) { /* stays hidden */ }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!supported) return null;

  async function save(subscription, next) {
    const res = await fetch('/api/dashboard/push/subscribe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: subscription.toJSON(), categories: next }),
    });
    if (!res.ok) throw new Error('save failed');
  }

  async function enable() {
    setBusy(true); setErr('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setDenied(perm === 'denied'); setErr('Meldingen zijn niet toegestaan in deze browser.'); return; }
      const reg = await navigator.serviceWorker.ready;
      const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(serverKey) });
      await save(s, cats);
      setSub(s);
    } catch (e) { setErr('Aanzetten lukte niet. Probeer het opnieuw.'); } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setErr('');
    try {
      if (sub) {
        await fetch('/api/dashboard/push/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setSub(null);
    } catch (e) { setErr('Uitzetten lukte niet. Probeer het opnieuw.'); } finally { setBusy(false); }
  }

  async function toggleCat(key) {
    const next = cats.includes(key) ? cats.filter((c) => c !== key) : [...cats, key];
    setCats(next);
    try { if (sub) await save(sub, next); } catch (e) { setErr('Opslaan mislukt.'); }
  }

  const on = !!sub;
  return (
    <div ref={boxRef} style={{ position: 'relative', marginLeft: 'auto' }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Meldingen" aria-expanded={open}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 13px', borderRadius: 10, border: '1px solid #D6D2C6', background: on ? '#FFF8DC' : '#fff', color: '#1D1D1D', fontSize: 13.5, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        Meldingen{on ? ' aan' : ''}
      </button>
      {open && (
        <div role="dialog" aria-label="Meldingen" style={{ position: 'absolute', right: 0, top: 44, zIndex: 30, width: 320, background: '#fff', border: '1px solid #E4E0D4', borderRadius: 14, boxShadow: '0 12px 32px rgba(0,0,0,.14)', padding: 16 }}>
          <div style={{ fontSize: 14.5, fontWeight: 600, marginBottom: 4 }}>Meldingen op dit apparaat</div>
          <div style={{ fontSize: 12.5, color: '#6B675D', lineHeight: 1.45, marginBottom: 12 }}>
            Je krijgt een melding, ook als de app dicht staat. Elk apparaat zet dit apart aan.
          </div>
          {denied && <div style={{ fontSize: 12.5, color: '#C2513F', marginBottom: 10 }}>Meldingen staan geblokkeerd in je browser. Zet ze aan in de site-instellingen en probeer opnieuw.</div>}
          {on && CATS.map((c) => (
            <label key={c.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', cursor: 'pointer' }}>
              <input type="checkbox" checked={cats.includes(c.key)} onChange={() => toggleCat(c.key)} style={{ marginTop: 3 }} />
              <span><span style={{ display: 'block', fontSize: 13.5, fontWeight: 500 }}>{c.label}</span><span style={{ display: 'block', fontSize: 12, color: '#767167', lineHeight: 1.4 }}>{c.hint}</span></span>
            </label>
          ))}
          {err && <div style={{ fontSize: 12.5, color: '#C2513F', margin: '8px 0' }}>{err}</div>}
          <button type="button" onClick={on ? disable : enable} disabled={busy}
            style={{ marginTop: 10, width: '100%', height: 38, borderRadius: 10, border: on ? '1px solid #D6D2C6' : '1px solid #1D1D1D', background: on ? '#fff' : '#1D1D1D', color: on ? '#1D1D1D' : '#fff', fontSize: 13.5, fontWeight: 600, cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit' }}>
            {busy ? 'Even geduld…' : on ? 'Uitzetten op dit apparaat' : 'Aanzetten op dit apparaat'}
          </button>
        </div>
      )}
    </div>
  );
}
