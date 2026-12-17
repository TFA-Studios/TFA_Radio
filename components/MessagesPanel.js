'use client';

import { useEffect, useState } from 'react';
import { messagesOf, staffUnreadMessages, MESSAGE_TOPICS, VIA_CHANNELS, MAX_MESSAGE_LENGTH } from '../lib/messages';

// The Berichten tab: the whole conversation with the client for one brief, and
// the one place where we write to them. The client gets a short email with a
// link to their own page; they read and reply there, never by email.
// Staff can also log feedback the client gave outside SpotFlow (email, Frame.io,
// phone) so the thread and the history stay complete.
function when(iso) {
  try {
    return new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
}

const field = { width: '100%', boxSizing: 'border-box', border: '1px solid #D4CFC0', borderRadius: 8, padding: '10px 12px', fontSize: 13.5, lineHeight: 1.5, fontFamily: 'inherit', resize: 'vertical', background: '#FFFFFF', color: '#1D1D1D' };
const selectSty = { width: 'auto', border: '1px solid #D4CFC0', borderRadius: 8, padding: '8px 10px', fontSize: 13, background: '#FFFFFF', color: '#1D1D1D' };

export default function MessagesPanel({ brief, cardStyle, initialTopic, onUpdated, onLockScript }) {
  const list = messagesOf(brief);
  const [text, setText] = useState('');
  const [topic, setTopic] = useState(MESSAGE_TOPICS[initialTopic] ? initialTopic : 'algemeen');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const [logText, setLogText] = useState('');
  const [logVia, setLogVia] = useState('e-mail');
  const hasEmail = !!(brief.contactEmail && String(brief.contactEmail).trim());

  useEffect(() => { setText(''); setLogText(''); setNote(null); setTopic(MESSAGE_TOPICS[initialTopic] ? initialTopic : 'algemeen'); }, [brief.id, initialTopic]);

  // Opening the thread counts as reading it for the whole team.
  const unread = staffUnreadMessages(brief).length;
  useEffect(() => {
    if (!unread) return;
    fetch('/api/dashboard/briefs/' + brief.id + '/messages', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ markRead: true }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && d.messagesStaffReadAt) onUpdated({ id: brief.id, messagesStaffReadAt: d.messagesStaffReadAt }); })
      .catch(() => {});
  }, [brief.id, unread]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(body, label) {
    setBusy(label);
    setNote(null);
    try {
      const res = await fetch('/api/dashboard/briefs/' + brief.id + '/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setNote({ ok: false, text: 'Dat is niet gelukt, probeer het nog eens.' }); return false; }
      onUpdated({ id: brief.id, messages: data.messages, eventLog: data.eventLog, messagesStaffReadAt: data.messagesStaffReadAt });
      if (body.onBehalf) setNote({ ok: true, text: 'Toegevoegd aan het dossier. Er is niets naar de klant gestuurd.' });
      else if (body.notify === false) setNote({ ok: true, text: 'Bericht staat in SpotFlow. De klant kreeg geen e-mail en ziet het zodra die de pagina opent.' });
      else if (data.emailed) setNote({ ok: true, text: 'Verstuurd. De klant kreeg een e-mail met een link naar de pagina om te lezen en te reageren.' });
      else setNote({ ok: false, text: 'Het bericht staat in SpotFlow, maar de e-mail aan de klant is niet verstuurd. Laat de klant het weten of probeer het via "Opnieuw herinneren".' });
      return true;
    } catch (e) {
      setNote({ ok: false, text: 'Dat is niet gelukt, probeer het nog eens.' });
      return false;
    } finally {
      setBusy('');
    }
  }

  return (
    <div style={cardStyle} data-live-refresh="1">
      <div style={{ fontSize: 12, color: '#5C5850', lineHeight: 1.55, marginBottom: 14 }}>
        Alles wat je de klant wilt laten weten schrijf je hier, zodat het gesprek in SpotFlow blijft. De klant krijgt een korte e-mail met een link naar de eigen pagina en reageert daar. Antwoorden per e-mail worden niet gelezen.
      </div>

      {list.length === 0 ? (
        <div style={{ fontSize: 13, color: '#767167', padding: '6px 0 14px' }}>Nog geen berichten met deze klant.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
          {list.map((m) => {
            const mine = m.from === 'tfa';
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                <div style={{ maxWidth: '86%', borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px', padding: '10px 13px', background: mine ? '#FBF3D0' : m.via ? '#F1EFE8' : '#EEEAF7', border: '1px solid ' + (mine ? '#E6C858' : m.via ? '#E3DFD3' : '#D5CBEC') }}>
                  <div style={{ fontSize: 11.5, color: '#5C5850', marginBottom: 3, fontWeight: 600 }}>
                    {mine ? m.who || 'TFA' : (m.who || 'Klant')}
                    <span style={{ fontWeight: 400 }}> · {when(m.at)}{m.topic && m.topic !== 'algemeen' ? ' · ' + MESSAGE_TOPICS[m.topic] : ''}</span>
                    {m.via && <span style={{ fontWeight: 600, color: '#6E5410' }}> · via {m.via}, door ons toegevoegd</span>}
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.6, color: '#1D1D1D', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</div>
                  {!mine && m.topic === 'script' && onLockScript && brief.scriptsReleasedAt && !brief.finalizedAt && !brief.scriptLockedAt && (
                    <button type="button" onClick={onLockScript} style={{ marginTop: 6, border: 0, background: 'transparent', padding: 0, fontSize: 12, fontWeight: 600, color: '#383209', textDecoration: 'underline', cursor: 'pointer' }}>Script vastzetten op basis hiervan</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value.slice(0, MAX_MESSAGE_LENGTH)); setNote(null); }}
        rows={4}
        placeholder="Schrijf een bericht aan de klant…"
        aria-label="Bericht aan de klant"
        style={field}
      />
      {text.length >= MAX_MESSAGE_LENGTH - 500 && (
        <div style={{ fontSize: 12, marginTop: 4, textAlign: 'right', color: text.length >= MAX_MESSAGE_LENGTH ? '#B03A2E' : '#767167' }}>
          {text.length} / {MAX_MESSAGE_LENGTH} tekens{text.length >= MAX_MESSAGE_LENGTH ? ': langer kan niet, de rest wordt niet meegestuurd' : ''}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
        <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Onderwerp" style={selectSty}>
          {Object.keys(MESSAGE_TOPICS).map((k) => <option key={k} value={k}>{MESSAGE_TOPICS[k]}</option>)}
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: hasEmail ? '#1D1D1D' : '#9A958A' }}>
          <input type="checkbox" checked={notify && hasEmail} disabled={!hasEmail} onChange={(e) => setNotify(e.target.checked)} />
          {hasEmail
            ? 'E-mailmelding naar ' + (brief.contactPerson ? String(brief.contactPerson).trim() + ' (' + String(brief.contactEmail).trim() + ')' : String(brief.contactEmail).trim())
            : 'E-mailmelding (geen e-mailadres bekend)'}
        </label>
        <button
          type="button"
          disabled={!text.trim() || !!busy}
          onClick={async () => { if (await post({ text, topic, notify: notify && hasEmail }, 'send')) setText(''); }}
          style={{ marginLeft: 'auto', background: text.trim() ? '#1D1D1D' : '#C9C5B8', color: '#FFFFFF', border: 'none', borderRadius: 8, fontWeight: 600, fontSize: 13.5, padding: '10px 20px', cursor: text.trim() && !busy ? 'pointer' : 'default' }}
        >
          {busy === 'send' ? 'Versturen…' : 'Bericht versturen'}
        </button>
      </div>
      {!hasEmail && <div style={{ marginTop: 8, fontSize: 12, color: '#8A6A12' }}>Er is geen e-mailadres bekend. Het bericht staat wel op de pagina van de klant.</div>}
      {note && <div role="status" style={{ marginTop: 10, fontSize: 12.5, fontWeight: 500, color: note.ok ? '#1F6B4A' : '#C2513F' }}>{note.text}</div>}

      <div style={{ borderTop: '1px solid #ECE9DF', marginTop: 18, paddingTop: 12 }}>
        <button
          type="button"
          onClick={() => setShowLog((v) => !v)}
          aria-expanded={showLog}
          style={{ border: 0, background: 'transparent', padding: 0, fontSize: 12.5, fontWeight: 600, color: '#383209', cursor: 'pointer', textDecoration: 'underline' }}
        >
          {showLog ? 'Verberg' : 'Feedback van de klant toevoegen (buiten SpotFlow ontvangen)'}
        </button>
        {showLog && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12, color: '#5C5850', lineHeight: 1.5, marginBottom: 8 }}>
              Gaf de klant feedback per e-mail, in Frame.io of aan de telefoon? Plak of typ het hier. Het komt in dit gesprek en de historie, en er gaat niets naar de klant.
            </div>
            <textarea value={logText} onChange={(e) => setLogText(e.target.value.slice(0, MAX_MESSAGE_LENGTH))} rows={3} placeholder="Wat zei de klant?" aria-label="Feedback van de klant" style={field} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
              <select value={logVia} onChange={(e) => setLogVia(e.target.value)} aria-label="Ontvangen via" style={selectSty}>
                {VIA_CHANNELS.map((v) => <option key={v} value={v}>via {v}</option>)}
              </select>
              <button
                type="button"
                disabled={!logText.trim() || !!busy}
                onClick={async () => { if (await post({ onBehalf: true, via: logVia, text: logText, topic }, 'log')) { setLogText(''); } }}
                style={{ border: '1px solid #D4CFC0', background: '#FFFFFF', borderRadius: 8, fontWeight: 600, fontSize: 13, padding: '8px 14px', cursor: logText.trim() && !busy ? 'pointer' : 'default', color: '#1D1D1D' }}
              >
                {busy === 'log' ? 'Toevoegen…' : 'Toevoegen aan dossier'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
