'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { parseReviewRounds, formatRoundLabel, formatDateTime } from './flowData';
import { buildMailBody, buildMailHtml, buildMailLink, presetIds } from '../lib/mailContext';

// "Mail de klant met context": pick which feedback to take along, then open a
// ready-made mail in Outlook (or copy it). The producer writes the actual mail
// in Outlook, with their own CC and wording; this only prepares the To, Cc,
// subject and the quoted feedback so the client has the context.

// All feedback that can be quoted, newest first.
export function mailItemsOf(brief) {
  const items = [];
  parseReviewRounds(brief).forEach((r, ri) => {
    (r.feedback || []).forEach((f, fi) => {
      if (!f || !f.text) return;
      items.push({ id: f.id || ('r' + ri + 'f' + fi), group: r.id || ('r' + ri), label: formatRoundLabel(r), at: formatDateTime(f.createdAt), ts: Date.parse(f.createdAt || '') || 0, text: String(f.text) });
    });
  });
  items.sort((a, b) => b.ts - a.ts);
  if (brief.scriptAuditReply && String(brief.scriptAuditReply).trim()) {
    items.push({ id: 'script-reply', group: 'scripts', label: 'Reactie op de scriptvoorstellen', at: '', ts: 0, text: String(brief.scriptAuditReply) });
  }
  return items;
}

function extraContacts(brief) {
  try {
    const parsed = brief.additionalContacts ? JSON.parse(brief.additionalContacts) : [];
    return Array.isArray(parsed) ? parsed.filter((c) => c && c.email) : [];
  } catch (e) { return []; }
}

const chip = (active) => ({ border: '1px solid ' + (active ? '#1D1D1D' : '#D6D2C6'), background: active ? '#1D1D1D' : '#fff', color: active ? '#fff' : '#1D1D1D', borderRadius: 999, padding: '5px 12px', fontSize: 12.5, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' });
const LABEL = { fontSize: 12, fontWeight: 600, color: '#6B675D', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 6 };

// preselect: 'latest' | 'none' | an array of item ids
export default function MailComposer({ brief, preselect = 'latest', onClose }) {
  const items = useMemo(() => mailItemsOf(brief), [brief]);
  const extras = useMemo(() => extraContacts(brief), [brief]);
  const [picked, setPicked] = useState(() => (Array.isArray(preselect) ? preselect.filter((id) => items.some((i) => i.id === id)) : presetIds(items, preselect)));
  const [ccExtra, setCcExtra] = useState([]);
  const [ccText, setCcText] = useState('');
  const [subject, setSubject] = useState('Re: ' + (brief.companyName || 'je commercial'));
  const [notice, setNotice] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    if (boxRef.current) boxRef.current.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const firstName = (brief.contactPerson || '').trim().split(/\s+/)[0] || '';
  const chosen = items.filter((i) => picked.includes(i.id));
  const body = buildMailBody(chosen, { firstName });
  const cc = [...ccExtra, ...ccText.split(/[,;\s]+/).filter((x) => x.includes('@'))].join(',');
  const activePreset = ['latest', 'latest_round', 'all', 'none'].find((p) => {
    const ids = presetIds(items, p);
    return ids.length === picked.length && ids.every((id) => picked.includes(id));
  });

  async function copyAll() {
    const html = buildMailHtml(chosen, { firstName });
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new window.ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([body], { type: 'text/plain' }) })]);
      } else {
        await navigator.clipboard.writeText(body);
      }
      return true;
    } catch (e) { return false; }
  }

  async function open(kind) {
    const link = buildMailLink(kind, { to: brief.contactEmail || '', cc, subject, body });
    let msg = '';
    if (!link.bodyIncluded) {
      const ok = await copyAll();
      msg = ok ? 'De feedback is te lang voor de link. Ik heb hem gekopieerd: plak hem in je mail met Ctrl+V (Cmd+V op een Mac).' : 'De feedback is te lang voor de link en kopiëren lukte niet. Gebruik "Kopieer tekst".';
    }
    setNotice(msg);
    if (kind === 'web') window.open(link.url, '_blank', 'noopener');
    else { const a = document.createElement('a'); a.href = link.url; document.body.appendChild(a); a.click(); a.remove(); }
  }

  async function copyOnly() {
    const ok = await copyAll();
    setNotice(ok ? 'Gekopieerd. Plak het in je mail.' : 'Kopiëren lukte niet in deze browser.');
  }

  function toggle(id) { setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])); }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(29,29,29,.5)', zIndex: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div ref={boxRef} tabIndex={-1} role="dialog" aria-label="Mail de klant" onClick={(e) => e.stopPropagation()}
        style={{ background: '#FBFAF6', borderRadius: 16, width: 'min(640px, 100%)', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,.3)', outline: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #ECE9DF' }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 600 }}>Mail de klant</div>
            <div style={{ fontSize: 12.5, color: '#767167' }}>Kies wat je meeneemt, daarna schrijf je zelf verder in Outlook.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Sluiten" style={{ border: 'none', background: 'transparent', fontSize: 20, cursor: 'pointer', color: '#4A473F', padding: 6 }}>✕</button>
        </div>

        <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {!brief.contactEmail && (
            <div style={{ background: '#F6DDD7', color: '#8E2F20', borderRadius: 10, padding: '9px 12px', fontSize: 13 }}>Er is geen e-mailadres van de klant bekend. Je kunt het ontvangersveld in Outlook zelf invullen.</div>
          )}
          <div>
            <div style={LABEL}>Aan</div>
            <div style={{ fontSize: 14 }}>{brief.contactPerson ? brief.contactPerson + ' · ' : ''}{brief.contactEmail || '—'}</div>
          </div>

          <div>
            <div style={LABEL}>Cc (optioneel)</div>
            {extras.map((c, i) => (
              <label key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, padding: '2px 0', cursor: 'pointer' }}>
                <input type="checkbox" checked={ccExtra.includes(c.email)} onChange={() => setCcExtra((cur) => (cur.includes(c.email) ? cur.filter((x) => x !== c.email) : [...cur, c.email]))} />
                {c.name ? c.name + ' · ' : ''}{c.email}
              </label>
            ))}
            <input value={ccText} onChange={(e) => setCcText(e.target.value)} placeholder="Nog een Cc-adres (komma's tussen meerdere)" style={{ marginTop: 6, width: '100%', boxSizing: 'border-box', height: 36, padding: '0 11px', borderRadius: 9, border: '1px solid #D6D2C6', fontSize: 13.5, fontFamily: 'inherit' }} />
          </div>

          <div>
            <div style={LABEL}>Onderwerp</div>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', height: 38, padding: '0 11px', borderRadius: 9, border: '1px solid #D6D2C6', fontSize: 14, fontFamily: 'inherit' }} />
          </div>

          <div>
            <div style={LABEL}>Welke feedback neem je mee?</div>
            {!items.length ? (
              <div style={{ fontSize: 13, color: '#767167' }}>Er is nog geen feedback van de klant. Je kunt toch een mail openen, dan zonder citaat.</div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                  <button type="button" style={chip(activePreset === 'latest')} onClick={() => setPicked(presetIds(items, 'latest'))}>Alleen de laatste</button>
                  <button type="button" style={chip(activePreset === 'latest_round')} onClick={() => setPicked(presetIds(items, 'latest_round'))}>Laatste ronde</button>
                  <button type="button" style={chip(activePreset === 'all')} onClick={() => setPicked(presetIds(items, 'all'))}>Alles</button>
                  <button type="button" style={chip(activePreset === 'none')} onClick={() => setPicked([])}>Niets</button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {items.map((it, i) => (
                    <label key={it.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 10, border: '1px solid ' + (picked.includes(it.id) ? '#E6C858' : '#E4E0D4'), background: picked.includes(it.id) ? '#FFF8DC' : '#fff', cursor: 'pointer' }}>
                      <input type="checkbox" checked={picked.includes(it.id)} onChange={() => toggle(it.id)} style={{ marginTop: 3 }} />
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 11.5, color: '#767167' }}>{[it.label, it.at].filter(Boolean).join(' · ')}{i === 0 && it.group !== 'scripts' ? ' · nieuwste' : ''}</span>
                        <span style={{ display: 'block', fontSize: 13.5, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 84, overflow: 'hidden' }}>{it.text}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>

          <div>
            <button type="button" onClick={() => setShowPreview((v) => !v)} style={{ border: 'none', background: 'transparent', padding: 0, fontSize: 13, fontWeight: 600, color: '#6E5410', cursor: 'pointer', fontFamily: 'inherit' }}>{showPreview ? 'Verberg voorbeeld' : 'Bekijk het voorbeeld van de mail'}</button>
            {showPreview && <pre style={{ marginTop: 8, background: '#fff', border: '1px solid #E4E0D4', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'inherit', maxHeight: 220, overflowY: 'auto' }}>{body}</pre>}
          </div>

          {notice && <div role="status" style={{ background: '#FFF8DC', border: '1px solid #E6C858', borderRadius: 10, padding: '9px 12px', fontSize: 13 }}>{notice}</div>}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '14px 20px', borderTop: '1px solid #ECE9DF', background: '#fff', borderRadius: '0 0 16px 16px' }}>
          <button type="button" onClick={() => open('mailto')} style={{ height: 40, padding: '0 16px', borderRadius: 10, border: 'none', background: '#1D1D1D', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Open in Outlook</button>
          <button type="button" onClick={() => open('web')} style={{ height: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #C9C5B9', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Outlook op het web</button>
          <button type="button" onClick={copyOnly} style={{ height: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #C9C5B9', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Kopieer tekst</button>
        </div>
      </div>
    </div>
  );
}
