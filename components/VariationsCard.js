'use client';

import { useEffect, useState } from 'react';
import { variationsCountOf, parseVariationInfo, variationInfoLabel } from './flowData';
import { variationsPhaseOf, chosenEntryOf } from '../lib/variationsFlow.js';

// Staff only. When the client chooses a main script first, TFA writes the
// variations afterwards: this card makes them, lets TFA edit them, and
// releases them to the client. Shown in the Script tab once the client
// approved a main script (or is still choosing).
//   Gauge     the length gauge wrapper from the dashboard (text, brief, children)
//   running   a script job is running (the writer works in the background)
//   makeNow   starts the writer: (comment) => Promise
//   onUpdated receives the fresh brief
export default function VariationsCard({ brief, running, busyMake, makeNow, onUpdated, Gauge }) {
  const phase = variationsPhaseOf(brief);
  const count = variationsCountOf(brief);
  const infos = parseVariationInfo(brief);
  const chosen = chosenEntryOf(brief);
  const saved = (() => {
    let list = Array.isArray(chosen && chosen.variations) ? chosen.variations.map((v) => String(v || '')) : [];
    if (!list.length && chosen && typeof chosen.variation === 'string' && chosen.variation.trim()) list = [chosen.variation];
    return Array.from({ length: count }, (_, i) => list[i] || '');
  })();
  const savedKey = saved.join('\u0001');
  const [texts, setTexts] = useState(saved);
  const [dirty, setDirty] = useState(false);
  const [comment, setComment] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  // Follow what the writer saved, unless TFA is typing something.
  useEffect(() => { if (!dirty) setTexts(saved); }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const btn = { border: '1px solid #D2CFC8', background: '#fff', borderRadius: 8, padding: '10px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D', lineHeight: 1.2 };
  const dark = { ...btn, background: '#1D1D1D', color: '#fff', borderColor: '#1D1D1D' };
  const card = { marginBottom: 14, background: '#FBF9EC', border: '1px solid #E6DDA8', borderRadius: 12, padding: '14px 16px' };

  if (phase === 'choosing') {
    return (
      <div style={card} data-variations-card="choosing">
        <div style={{ fontSize: 13, fontWeight: 700 }}>Variaties volgen na de keuze van de klant</div>
        <div style={{ fontSize: 12.5, color: '#5C5850', marginTop: 4, lineHeight: 1.5 }}>
          De klant krijgt eerst de hoofdspots. Zodra een hoofdspot is goedgekeurd, maak je hier de {count > 1 ? count + ' variaties' : 'variatie'} bij die keuze.
        </div>
      </div>
    );
  }
  if (!['make', 'review', 'released'].includes(phase)) return null;

  async function save() {
    setBusy('save'); setError(''); setDone('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/variations`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variations: texts }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || 'Opslaan is niet gelukt.'); return null; }
      setDirty(false); setDone('Opgeslagen.');
      onUpdated(data);
      return data;
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); return null; }
    finally { setBusy(''); }
  }
  async function release() {
    if (dirty) { const ok = await save(); if (!ok) return; }
    setBusy('release'); setError(''); setDone('');
    try {
      const res = await fetch(`/api/dashboard/briefs/${brief.id}/variations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notify }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || 'Vrijgeven is niet gelukt.'); return; }
      if (data.brief) onUpdated(data.brief);
      setDone(data.emailed ? 'Vrijgegeven. De klant kreeg een e-mail.' : 'Vrijgegeven.');
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    finally { setBusy(''); }
  }

  return (
    <div style={card} data-variations-card={phase}>
      {phase === 'make' && (
        <>
          <div style={{ fontSize: 13, fontWeight: 700 }}>De klant koos een hoofdspot. Maak nu de variaties.</div>
          <div style={{ fontSize: 12.5, color: '#5C5850', margin: '4px 0 10px', lineHeight: 1.5 }}>
            SpotFlow schrijft {count > 1 ? 'de ' + count + ' variaties' : 'de variatie'} op basis van de brief en de hoofdspot die de klant goedkeurde. Daarna kijk jij ze na en geef je ze vrij. De klant wacht tot dan.
          </div>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} placeholder="Opmerking voor de schrijver (optioneel)" style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #D9D3BC', borderRadius: 8, padding: '8px 10px', fontSize: 13, fontFamily: 'inherit', marginBottom: 10, background: '#fff' }} />
          <button type="button" disabled={running || busyMake} onClick={() => makeNow(comment)} style={dark}>
            {running || busyMake ? 'Bezig met schrijven…' : 'Variaties maken'}
          </button>
        </>
      )}
      {(phase === 'review' || phase === 'released') && (
        <>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 2 }}>
            {phase === 'released' ? 'Variaties zijn vrijgegeven aan de klant' : 'Variaties nakijken en vrijgeven'}
          </div>
          <div style={{ fontSize: 12.5, color: '#5C5850', marginBottom: 12, lineHeight: 1.5 }}>
            {phase === 'released'
              ? 'Vrijgegeven op ' + new Date(brief.variationsReleasedAt).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '. Een wijziging is meteen zichtbaar voor de klant.'
              : 'Pas aan waar nodig. De klant ziet de variaties pas na het vrijgeven.'}
          </div>
          {texts.map((t, i) => {
            const label = variationInfoLabel(infos[i]);
            return (
              <div key={i} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#5C5850', marginBottom: 6 }}>{count > 1 ? 'Variatie ' + (i + 1) : 'Variatie'}{label ? ' · ' + label : ''}</div>
                <Gauge text={t} brief={brief}>
                  <textarea value={t} onChange={(e) => { const v = e.target.value; setTexts((cur) => cur.map((x, j) => (j === i ? v : x))); setDirty(true); setDone(''); }} rows={4} style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #D9D3BC', borderRadius: 8, padding: '10px 12px', fontSize: 14, lineHeight: 1.6, fontFamily: 'inherit', background: '#fff', resize: 'vertical' }} />
                </Gauge>
              </div>
            );
          })}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {phase === 'review' && (
              <button type="button" disabled={!!busy || running || busyMake} onClick={release} style={dark}>{busy === 'release' ? 'Bezig…' : 'Vrijgeven aan klant'}</button>
            )}
            <button type="button" disabled={!!busy || !dirty} onClick={save} style={btn}>{busy === 'save' ? 'Bezig…' : 'Opslaan'}</button>
            <button type="button" disabled={!!busy || running || busyMake} onClick={() => makeNow(comment)} style={btn}>{running || busyMake ? 'Bezig met schrijven…' : 'Opnieuw maken'}</button>
            {phase === 'review' && (
              <label style={{ fontSize: 12.5, color: '#5C5850', display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Klant mailen
              </label>
            )}
          </div>
          {(phase === 'review' || phase === 'released') && (
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={1} placeholder="Opmerking voor opnieuw maken (optioneel)" style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #D9D3BC', borderRadius: 8, padding: '8px 10px', fontSize: 13, fontFamily: 'inherit', marginTop: 10, background: '#fff' }} />
          )}
        </>
      )}
      {error && <div style={{ fontSize: 12.5, color: '#C2513F', marginTop: 10 }}>{error}</div>}
      {done && !error && <div style={{ fontSize: 12.5, color: '#2F7D4F', marginTop: 10 }}>{done}</div>}
    </div>
  );
}
