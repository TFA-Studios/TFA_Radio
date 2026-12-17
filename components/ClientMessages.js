'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MESSAGE_TOPICS, MAX_MESSAGE_LENGTH } from '../lib/messages';

// The client's side of the conversation with TFA, on their private page.
// Everything stays in SpotFlow: TFA's messages show up here (the email only
// links to this card), and the client can reply or ask a question at any time,
// also when nothing is waiting for them.
function when(iso) {
  try {
    return new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
}

export default function ClientMessages({ briefId, allow = true, hidden = false }) {
  const [messages, setMessages] = useState(null);
  const [seenAt, setSeenAt] = useState(null);
  const [text, setText] = useState('');
  const [topic, setTopic] = useState('algemeen');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sentNote, setSentNote] = useState(false);
  const cardRef = useRef(null);
  const firstLoad = useRef(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/briefs/' + briefId + '/messages', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages || []);
      setSeenAt(data.seenAt || null);
    } catch (e) { /* stays as it was */ }
  }, [briefId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load]);

  // Opening the page counts as reading, but only after the new ones have been
  // shown highlighted once.
  useEffect(() => {
    if (!messages || !messages.length) return undefined;
    const unread = messages.some((m) => m.from === 'tfa' && (!seenAt || new Date(m.at) > new Date(seenAt)));
    if (!unread) return undefined;
    const t = setTimeout(() => {
      fetch('/api/briefs/' + briefId + '/messages', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seen: true }) }).catch(() => {});
    }, 6000);
    return () => clearTimeout(t);
  }, [messages, seenAt, briefId]);

  // The email button links to #berichten.
  useEffect(() => {
    if (messages && firstLoad.current && typeof window !== 'undefined' && window.location.hash === '#berichten' && cardRef.current) {
      firstLoad.current = false;
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [messages]);

  async function send() {
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/briefs/' + briefId + '/messages', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: clean, topic }),
      });
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      setMessages(data.messages || []);
      setSeenAt(new Date().toISOString());
      setText('');
      setSentNote(true);
    } catch (e) {
      setError('Je bericht is niet verstuurd, probeer het nog eens.');
    } finally {
      setSending(false);
    }
  }

  const list = messages || [];
  const isNew = (m) => m.from === 'tfa' && (!seenAt || new Date(m.at) > new Date(seenAt));
  const unreadCount = list.filter(isNew).length;

  // Hidden in the first script rounds (see the review page) unless a thread already exists.
  // Hidden outright (not even an existing thread) while the client waits for the variations.
  if (hidden) return null;
  if (!allow && (messages === null || messages.length === 0)) return null;
  return (
    <div
      id="berichten"
      ref={cardRef}
      style={{ marginTop: 22, background: '#FFFFFF', border: '1.5px solid ' + (unreadCount ? '#E6C858' : '#E3DFD3'), borderRadius: 16, padding: '22px 22px 20px', scrollMarginTop: 20 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <div style={{ fontFamily: "'Playfair Display', Georgia, serif", fontWeight: 600, fontSize: 19, color: '#1D1D1D' }}>Berichten met TFA</div>
        {unreadCount > 0 && (
          <span style={{ background: '#E6C858', color: '#1D1D1D', borderRadius: 999, fontSize: 11.5, fontWeight: 700, padding: '2px 9px' }}>
            {unreadCount} nieuw
          </span>
        )}
      </div>
      <div style={{ fontSize: 12.5, lineHeight: 1.55, color: '#6B675D', marginBottom: 14 }}>
        Een vraag, een opmerking of iets dat je wilt laten weten? Schrijf het hier. Reageer alleen via deze pagina, dan zien we het meteen en blijft alles bij elkaar. Berichten per e-mail lezen we niet.
      </div>

      {list.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
          {list.map((m) => {
            const mine = m.from === 'klant';
            const fresh = isNew(m);
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                <div
                  style={{
                    maxWidth: '88%', borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px', padding: '10px 13px',
                    background: mine ? '#F1EFE8' : fresh ? '#FBF3D0' : '#FBF9EC', border: '1px solid ' + (mine ? '#E3DFD3' : fresh ? '#E6C858' : '#EFE6BC'),
                  }}
                >
                  <div style={{ fontSize: 11.5, color: '#6B675D', marginBottom: 3, fontWeight: 600 }}>
                    {mine ? 'Jij' : (m.who && m.who !== 'TFA' ? m.who + ' van TFA' : 'TFA')}
                    <span style={{ fontWeight: 400 }}> · {when(m.at)}{m.topic && m.topic !== 'algemeen' ? ' · ' + MESSAGE_TOPICS[m.topic] : ''}</span>
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.6, color: '#1D1D1D', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value.slice(0, MAX_MESSAGE_LENGTH)); setSentNote(false); }}
        rows={3}
        placeholder={list.length ? 'Schrijf je reactie…' : 'Schrijf je bericht aan TFA…'}
        style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #D4CFC0', borderRadius: 10, padding: '11px 13px', fontSize: 14, lineHeight: 1.5, fontFamily: 'inherit', resize: 'vertical', background: '#FFFFFF', color: '#1D1D1D' }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        <select
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          aria-label="Waar gaat het over?"
          style={{ border: '1px solid #D4CFC0', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF', color: '#1D1D1D' }}
        >
          {Object.keys(MESSAGE_TOPICS).map((k) => <option key={k} value={k}>{k === 'algemeen' ? 'Waar gaat het over?' : MESSAGE_TOPICS[k]}</option>)}
        </select>
        <button
          type="button"
          onClick={send}
          disabled={!text.trim() || sending}
          style={{ marginLeft: 'auto', background: text.trim() ? '#1D1D1D' : '#C9C5B8', color: '#FFFFFF', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: 13.5, padding: '10px 20px', cursor: text.trim() ? 'pointer' : 'default' }}
        >
          {sending ? 'Versturen…' : 'Bericht versturen'}
        </button>
      </div>
      {sentNote && <div style={{ marginTop: 10, fontSize: 12.5, color: '#3A6B32' }}>Je bericht is verstuurd naar TFA.</div>}
      {error && <div style={{ marginTop: 10, fontSize: 12.5, color: '#C2513F' }}>{error}</div>}
    </div>
  );
}
