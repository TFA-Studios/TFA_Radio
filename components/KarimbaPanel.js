'use client';

import { useEffect, useRef, useState } from 'react';

// Karimba: the assistant for producers. A button in the dashboard header opens
// a side panel where you ask questions about briefs ("wat wacht er op Marco?",
// "status van GetGreener?"). Read-only; answers link to the brief.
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

export default function KarimbaPanel() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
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

  function openBrief(id) {
    window.dispatchEvent(new CustomEvent('tfa-open-brief', { detail: id }));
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

  return (
    <>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 13px', borderRadius: 10, border: '1px solid #D6D2C6', background: open ? '#FFF8DC' : '#fff', color: '#1D1D1D', fontSize: 13.5, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" /></svg>
        Karimba
      </button>
      {open && (
        <aside role="dialog" aria-label="Karimba" style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(420px, 100vw)', zIndex: 60, background: '#FBFAF6', borderLeft: '1px solid #E4E0D4', boxShadow: '-12px 0 32px rgba(0,0,0,.12)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 18px', borderBottom: '1px solid #ECE9DF' }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>Karimba</div>
              <div style={{ fontSize: 12, color: '#767167' }}>Vraag het over briefs en het dashboard. Alleen opzoeken, ik wijzig niets.</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Sluiten" style={{ border: 'none', background: 'transparent', fontSize: 20, cursor: 'pointer', color: '#4A473F', padding: 6 }}>✕</button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!messages.length && (
              <div>
                <div style={{ fontSize: 13.5, color: '#4A473F', marginBottom: 10 }}>Waar kan ik mee helpen? Bijvoorbeeld:</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} style={{ textAlign: 'left', padding: '9px 12px', borderRadius: 10, border: '1px solid #E4E0D4', background: '#fff', fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit', color: '#1D1D1D' }}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', background: m.role === 'user' ? '#1D1D1D' : m.error ? '#F6DDD7' : '#fff', color: m.role === 'user' ? '#fff' : m.error ? '#8E2F20' : '#1D1D1D', border: m.role === 'user' ? 'none' : '1px solid #E4E0D4', borderRadius: 14, padding: '10px 13px', fontSize: 14, lineHeight: 1.5, wordBreak: 'break-word' }}>
                {m.role === 'user' ? m.content : <Formatted text={m.content} onOpen={openBrief} />}
              </div>
            ))}
            {busy && <div style={{ alignSelf: 'flex-start', fontSize: 13, color: '#767167' }}>Karimba zoekt het op…</div>}
            <div ref={endRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: 'flex', gap: 8, padding: '12px 14px', borderTop: '1px solid #ECE9DF', background: '#fff' }}>
            <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} maxLength={1500} placeholder="Stel een vraag…" disabled={busy}
              style={{ flex: 1, height: 40, padding: '0 12px', borderRadius: 10, border: '1px solid #D6D2C6', fontSize: 14, fontFamily: 'inherit' }} />
            <button type="submit" disabled={busy || !input.trim()} style={{ height: 40, padding: '0 16px', borderRadius: 10, border: 'none', background: '#1D1D1D', color: '#fff', fontSize: 14, fontWeight: 600, cursor: busy || !input.trim() ? 'default' : 'pointer', opacity: busy || !input.trim() ? 0.5 : 1, fontFamily: 'inherit' }}>Stuur</button>
          </form>
        </aside>
      )}
    </>
  );
}
