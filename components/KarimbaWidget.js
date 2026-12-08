'use client';

import { useEffect, useRef, useState } from 'react';
import KarimbaAvatar from './KarimbaAvatar';

// Karimba, the assistant for producers: a small floating launcher in the
// bottom right corner of every dashboard page. It expands into a compact chat
// window (not a full panel). Read-only; answers link to the brief.
const SUGGESTIONS = [
  'Wat moet er nu door ons gedaan worden?',
  'Welke briefs wachten het langst op de klant?',
  'Welke scripts zijn te lang?',
];

// Tiny, safe formatter: **bold**, [text](/dashboard?brief=ID) links, bullet lines.
function renderInline(text, onOpen, keyBase) {
  const parts = [];
  const re = /\[([^\]]+)\]\((\/dashboard\?brief=[A-Za-z0-9_-]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0; let m; let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) {
      const id = m[2].split('=')[1];
      parts.push(<a key={keyBase + '-' + i++} href={m[2]} onClick={(e) => { e.preventDefault(); onOpen(id); }} style={{ color: '#6E5410', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 2 }}>{m[1]}</a>);
    } else {
      parts.push(<strong key={keyBase + '-' + i++}>{m[3]}</strong>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
function Formatted({ text, onOpen }) {
  return (
    <>
      {String(text).split('\n').map((line, i) => {
        const bullet = /^\s*[-*•]\s+/.test(line);
        const body = bullet ? line.replace(/^\s*[-*•]\s+/, '') : line;
        if (!body.trim()) return <div key={i} style={{ height: 6 }} />;
        return <div key={i} style={{ paddingLeft: bullet ? 14 : 0, textIndent: bullet ? -10 : 0 }}>{bullet ? '• ' : ''}{renderInline(body, onOpen, 'l' + i)}</div>;
      })}
    </>
  );
}

export default function KarimbaWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [hello, setHello] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { if (endRef.current) endRef.current.scrollIntoView({ block: 'end' }); }, [messages, busy, open]);
  useEffect(() => { if (open && inputRef.current) inputRef.current.focus(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  // A one-time little greeting the first time somebody sees her.
  useEffect(() => {
    let seen = false;
    try { seen = !!window.localStorage.getItem('karimba-hello'); } catch (e) { seen = true; }
    if (seen) return undefined;
    const t1 = setTimeout(() => setHello(true), 1500);
    const t2 = setTimeout(() => { setHello(false); try { window.localStorage.setItem('karimba-hello', '1'); } catch (e) { /* ignore */ } }, 9000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  function openBrief(id) {
    // Works from any dashboard page: go to the dashboard if we are elsewhere.
    if (window.location.pathname === '/dashboard') window.dispatchEvent(new CustomEvent('tfa-open-brief', { detail: id }));
    else window.location.href = '/dashboard?brief=' + encodeURIComponent(id);
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) setOpen(false);
  }

  async function send(text) {
    const q = (text || input).trim();
    if (!q || busy) return;
    const next = [...messages, { role: 'user', content: q }];
    setMessages(next); setInput(''); setBusy(true);
    try {
      const res = await fetch('/api/dashboard/assistant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: next.slice(-10) }) });
      const data = await res.json().catch(() => ({}));
      setMessages([...next, { role: 'assistant', content: res.ok ? data.reply : (data.message || 'Dat lukte niet. Probeer het zo nog eens.'), error: !res.ok }]);
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: 'Geen verbinding. Probeer het opnieuw.', error: true }]);
    }
    setBusy(false);
  }

  const lastMood = busy ? 'thinking' : (messages.length && messages[messages.length - 1].error) ? 'oops' : 'idle';

  return (
    <div className="kb-root" style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 70, fontFamily: 'inherit' }}>
      <style>{`
        @keyframes kb-pop { from { opacity: 0; transform: scale(.7) translateY(12px); } to { opacity: 1; transform: none; } }
        .kb-window { transform-origin: bottom right; animation: kb-pop .18s ease-out; }
        .kb-launcher { transition: transform .15s ease, box-shadow .15s ease; }
        .kb-launcher:hover { transform: translateY(-2px) scale(1.04); box-shadow: 0 10px 26px rgba(29,29,29,.28); }
        @media (prefers-reduced-motion: reduce) { .kb-window { animation: none; } .kb-launcher { transition: none; } }
        @media (max-width: 520px) { .kb-root { right: 12px !important; bottom: 12px !important; } .kb-window { width: calc(100vw - 24px) !important; } }
      `}</style>

      {open && (
        <div className="kb-window" role="dialog" aria-label="Karimba" style={{ position: 'absolute', right: 0, bottom: 70, width: 360, height: 'min(500px, calc(100vh - 110px))', display: 'flex', flexDirection: 'column', background: '#FBFAF6', border: '1px solid #E4E0D4', borderRadius: 18, boxShadow: '0 18px 48px rgba(29,29,29,.22)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px 10px 14px', background: '#1D1D1D', color: '#fff' }}>
            <div style={{ background: '#FFF8DC', borderRadius: '50%', padding: 2 }}><KarimbaAvatar size={34} mood={lastMood} /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.2 }}>Karimba</div>
              <div style={{ fontSize: 11.5, color: '#C9C6BC', lineHeight: 1.3 }}>Zoekt briefs voor je op. Wijzigt niets.</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Sluiten" style={{ border: 'none', background: 'transparent', color: '#fff', cursor: 'pointer', padding: 6, borderRadius: 8, display: 'flex' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '14px 14px 6px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!messages.length && (
              <div>
                <div style={{ fontSize: 13.5, color: '#4A473F', marginBottom: 9 }}>Hoi, ik ben Karimba. Waar kan ik mee helpen?</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} style={{ textAlign: 'left', padding: '8px 11px', borderRadius: 10, border: '1px solid #E4E0D4', background: '#fff', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', color: '#1D1D1D' }}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ display: 'flex', gap: 7, alignItems: 'flex-end', alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '92%' }}>
                {m.role === 'assistant' && <KarimbaAvatar size={26} mood={m.error ? 'oops' : 'idle'} />}
                <div style={{ background: m.role === 'user' ? '#1D1D1D' : m.error ? '#F6DDD7' : '#fff', color: m.role === 'user' ? '#fff' : m.error ? '#8E2F20' : '#1D1D1D', border: m.role === 'user' ? 'none' : '1px solid #E4E0D4', borderRadius: 14, padding: '8px 11px', fontSize: 13.5, lineHeight: 1.5, wordBreak: 'break-word' }}>
                  {m.role === 'user' ? m.content : <Formatted text={m.content} onOpen={openBrief} />}
                </div>
              </div>
            ))}
            {busy && (
              <div style={{ display: 'flex', gap: 7, alignItems: 'center', alignSelf: 'flex-start', fontSize: 12.5, color: '#767167' }}>
                <KarimbaAvatar size={26} mood="thinking" /> Zoekt het op…
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: 'flex', gap: 7, padding: '10px 12px', borderTop: '1px solid #ECE9DF', background: '#fff' }}>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} maxLength={1500} placeholder="Stel een vraag…" disabled={busy}
              style={{ flex: 1, minWidth: 0, height: 38, padding: '0 11px', borderRadius: 10, border: '1px solid #D6D2C6', fontSize: 13.5, fontFamily: 'inherit' }} />
            <button type="submit" disabled={busy || !input.trim()} style={{ height: 38, padding: '0 14px', borderRadius: 10, border: 'none', background: '#1D1D1D', color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: busy || !input.trim() ? 'default' : 'pointer', opacity: busy || !input.trim() ? 0.5 : 1, fontFamily: 'inherit' }}>Stuur</button>
          </form>
        </div>
      )}

      {hello && !open && (
        <div style={{ position: 'absolute', right: 0, bottom: 72, background: '#fff', border: '1px solid #E4E0D4', borderRadius: 14, boxShadow: '0 8px 22px rgba(29,29,29,.14)', padding: '9px 13px', fontSize: 13, whiteSpace: 'nowrap', color: '#1D1D1D' }}>
          Hoi, ik ben Karimba. Vraag me iets over je briefs.
        </div>
      )}

      <button type="button" className="kb-launcher" onClick={() => { setOpen((v) => !v); setHello(false); }} aria-label={open ? 'Karimba sluiten' : 'Vraag het aan Karimba'} aria-expanded={open} title="Karimba"
        style={{ width: 60, height: 60, borderRadius: '50%', border: '2px solid #E6C858', background: '#FFF8DC', boxShadow: '0 6px 20px rgba(29,29,29,.22)', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <KarimbaAvatar size={46} mood={lastMood === 'thinking' ? 'thinking' : 'idle'} />
      </button>
    </div>
  );
}
