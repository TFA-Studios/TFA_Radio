'use client';

import { useEffect, useMemo, useState } from 'react';
import { suggestionOf, MAX_SUGGESTED, DEMO_WITH } from '../lib/suggestion';

// "Voorstel aan klant" (staff only). For clients we give extra attention, TFA can
// put a voice and music shortlist (and a demo link made outside SpotFlow) in
// front of the client before the script is approved. The client still chooses;
// their voice and music steps open early and show these picks on top. The
// default flow for everyone else is untouched.
const field = { width: '100%', boxSizing: 'border-box', border: '1px solid #D4CFC0', borderRadius: 8, padding: '9px 11px', fontSize: 13.5, lineHeight: 1.5, fontFamily: 'inherit' };
const btn = { border: '1px solid #D8D4C8', background: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#1D1D1D' };
const chip = { display: 'inline-flex', alignItems: 'center', gap: 6, background: '#FBF0C8', border: '1px solid #E6C858', borderRadius: 999, padding: '4px 6px 4px 12px', fontSize: 13, fontWeight: 600 };
const label = { fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#6B675D', margin: '14px 0 6px' };

function when(iso) {
  try { return new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
}

export default function SuggestionCard({ brief, pool, PlayBtn, Progress, onUpdated }) {
  const sg = suggestionOf(brief);
  const pushed = !!sg.pushedAt;
  const [open, setOpen] = useState(false);
  const [voices, setVoices] = useState(sg.voices);
  const [music, setMusic] = useState(sg.music);
  const [note, setNote] = useState(sg.note);
  const [demoLink, setDemoLink] = useState(sg.demoLink);
  const [demoWith, setDemoWith] = useState(sg.demoWith || 'stem-en-muziek');
  const [notify, setNotify] = useState(true);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => { setOpen(false); setError(''); setDone(''); setSearch(''); setVoices(sg.voices); setMusic(sg.music); setNote(sg.note); setDemoLink(sg.demoLink); setDemoWith(sg.demoWith || 'stem-en-muziek'); }, [brief.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const poolVoices = (pool && pool.voices) || [];
  const poolTracks = (pool && pool.tracks) || [];
  const voiceById = (id) => poolVoices.find((v) => v.id === id);
  const trackById = (id) => poolTracks.find((t) => t.id === id);
  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const by = {};
    poolTracks.forEach((t) => {
      if (q && !((t.title || '') + ' ' + (t.artist || '') + ' ' + (t.category || '')).toLowerCase().includes(q)) return;
      const c = t.category || 'Overig';
      (by[c] = by[c] || []).push(t);
    });
    return Object.keys(by).sort((a, b) => a.localeCompare(b, 'nl')).map((name) => ({ name, tracks: by[name] }));
  }, [poolTracks, search]);

  function toggle(list, setList, id) {
    if (list.includes(id)) setList(list.filter((x) => x !== id));
    else if (list.length < MAX_SUGGESTED) setList(list.concat(id));
  }
  async function push() {
    if (typeof window !== 'undefined' && !window.confirm('Het voorstel naar de klant sturen? De voice- en muziekstappen openen dan alvast voor deze klant' + (notify ? ', en de klant krijgt een e-mail.' : ' (zonder e-mail).') + ' De klant kiest nog steeds zelf.')) return;
    setBusy('push'); setError(''); setDone('');
    try {
      const res = await fetch('/api/dashboard/briefs/' + brief.id + '/suggestion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ voices, music, note, demoLink, demoWith, notify }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt.');
      else { onUpdated(data.brief); setOpen(false); setDone(data.emailed ? 'Verstuurd. De klant kreeg een e-mail en een bericht.' : 'Het voorstel staat klaar voor de klant' + (notify ? ', maar de e-mail is niet verstuurd.' : '.')); }
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    setBusy('');
  }
  async function withdraw() {
    if (typeof window !== 'undefined' && !window.confirm('Het voorstel weghalen? De klant ziet het dan niet meer. Er wordt niets naar de klant gestuurd.')) return;
    setBusy('withdraw'); setError('');
    try {
      const res = await fetch('/api/dashboard/briefs/' + brief.id + '/suggestion', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.message || 'Dat is niet gelukt.');
      else { onUpdated(data.brief); setDone(''); }
    } catch (e) { setError('Geen verbinding. Probeer het opnieuw.'); }
    setBusy('');
  }

  if (brief.finalizedAt || !brief.submittedAt) return null;
  const names = sg.voices.map((id) => (voiceById(id) || {}).name || 'stem').concat([]);
  const titles = sg.music.map((id) => (trackById(id) || {}).title || 'track');

  return (
    <div style={{ marginBottom: 20, paddingBottom: 20, borderBottom: '1px solid #ECE9DF' }} data-suggestion="1">
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: '#6B675D', marginBottom: 8 }}>Voorstel aan klant</div>
      {done && <div style={{ fontSize: 12.5, color: '#2F5D1E', marginBottom: 8 }}>{done}</div>}
      {pushed && !open && (
        <div style={{ background: '#F2F7EC', border: '1px solid #C9DDB8', borderRadius: 10, padding: '12px 14px' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#2F5D1E' }}>Voorstel staat bij de klant · {when(sg.pushedAt)}</div>
          <div style={{ fontSize: 13, color: '#1D1D1D', marginTop: 5, lineHeight: 1.55 }}>
            {names.length > 0 && <div><b>Stem:</b> {names.join(', ')}</div>}
            {titles.length > 0 && <div><b>Muziek:</b> {titles.join(', ')}</div>}
            {sg.demoLink && <div><b>Demo ({DEMO_WITH[sg.demoWith] || 'voorproefje'}):</b> <a href={sg.demoLink} target="_blank" rel="noreferrer" style={{ color: '#383209' }}>{sg.demoLink}</a></div>}
            {sg.note && <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{sg.note}</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button type="button" style={btn} onClick={() => setOpen(true)}>Aanpassen en opnieuw sturen</button>
            <button type="button" disabled={!!busy} style={btn} onClick={withdraw}>{busy === 'withdraw' ? 'Bezig…' : 'Weghalen'}</button>
          </div>
        </div>
      )}
      {!pushed && !open && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" style={btn} onClick={() => setOpen(true)}>Voorstel klaarzetten voor deze klant</button>
          <span style={{ fontSize: 12, color: '#6B675D', lineHeight: 1.5 }}>Voor klanten met extra aandacht. De klant kiest nog steeds zelf; jouw keuzes staan bovenaan.</span>
        </div>
      )}
      {open && (
        <div style={{ background: '#FBF9EC', border: '1px solid #E6DDA8', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontSize: 13, color: '#4A473F', lineHeight: 1.5 }}>Zet een stem en muziek klaar. De klant kan altijd nog iets anders kiezen.</div>

          <div style={label}>Stemmen (maximaal {MAX_SUGGESTED})</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            {voices.map((id) => (
              <span key={id} style={chip}>
                {PlayBtn && voiceById(id) && voiceById(id).audioUrl ? <PlayBtn id={'sg-v-' + id} url={voiceById(id).audioUrl} /> : null}
                {(voiceById(id) || {}).name || 'stem'}
                <button type="button" onClick={() => toggle(voices, setVoices, id)} aria-label="Verwijderen" style={{ border: 0, background: 'transparent', cursor: 'pointer', fontSize: 15, lineHeight: 1 }}>×</button>
              </span>
            ))}
          </div>
          {voices.length < MAX_SUGGESTED && (
            <select value="" onChange={(e) => { if (e.target.value) toggle(voices, setVoices, e.target.value); }} style={{ ...field, width: 'auto', background: '#fff' }} aria-label="Stem toevoegen">
              <option value="">{pool ? '+ Stem toevoegen' : 'Bibliotheek laden…'}</option>
              {poolVoices.filter((v) => !voices.includes(v.id)).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          )}
          {voices.map((id) => (Progress ? <Progress key={id} id={'sg-v-' + id} /> : null))}

          <div style={label}>Muziek (maximaal {MAX_SUGGESTED})</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            {music.map((id) => (
              <span key={id} style={chip}>
                {PlayBtn && trackById(id) && trackById(id).audioUrl ? <PlayBtn id={'sg-m-' + id} url={trackById(id).audioUrl} /> : null}
                {(trackById(id) || {}).title || 'track'}
                <button type="button" onClick={() => toggle(music, setMusic, id)} aria-label="Verwijderen" style={{ border: 0, background: 'transparent', cursor: 'pointer', fontSize: 15, lineHeight: 1 }}>×</button>
              </span>
            ))}
          </div>
          {music.map((id) => (Progress ? <Progress key={id} id={'sg-m-' + id} /> : null))}
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Zoek in de muziekbibliotheek…" style={{ ...field, marginBottom: 8 }} aria-label="Zoek muziek" />
          <div style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid #E6DDA8', borderRadius: 8, background: '#fff' }}>
            {!pool && <div style={{ padding: 12, fontSize: 12.5, color: '#6B675D' }}>Bibliotheek laden…</div>}
            {pool && groups.length === 0 && <div style={{ padding: 12, fontSize: 12.5, color: '#6B675D' }}>Geen tracks gevonden.</div>}
            {groups.map((g, gi) => (
              <details key={g.name} open={gi === 0 || !!search.trim()} style={{ borderBottom: '1px solid #F0EDE0' }}>
                <summary style={{ cursor: 'pointer', padding: '9px 12px', fontSize: 13, fontWeight: 700 }}>{g.name} <span style={{ fontWeight: 400, color: '#6B675D' }}>({g.tracks.length})</span></summary>
                <div style={{ padding: '0 8px 8px' }}>
                  {g.tracks.map((t) => {
                    const on = music.includes(t.id);
                    const full = !on && music.length >= MAX_SUGGESTED;
                    return (
                      <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 6px', opacity: full ? 0.45 : 1 }}>
                        {PlayBtn && t.audioUrl ? <PlayBtn id={'sg-m-' + t.id} url={t.audioUrl} /> : <span style={{ width: 32 }} />}
                        <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                          <div style={{ fontWeight: on ? 700 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</div>
                          {t.artist && <div style={{ fontSize: 11.5, color: '#6B675D' }}>{t.artist}</div>}
                        </div>
                        <button type="button" disabled={full} onClick={() => toggle(music, setMusic, t.id)} style={{ ...btn, padding: '5px 10px', fontSize: 12, background: on ? '#FBF0C8' : '#fff' }}>{on ? '✓ Gekozen' : '+ Kiezen'}</button>
                      </div>
                    );
                  })}
                </div>
              </details>
            ))}
          </div>

          <div style={label}>Notitie voor de klant (optioneel)</div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} style={{ ...field, resize: 'vertical' }} placeholder="Bijvoorbeeld: wij denken aan Sanne, past bij jullie toon" />

          <div style={label}>Voorproefje (optioneel)</div>
          <input value={demoLink} onChange={(e) => setDemoLink(e.target.value)} placeholder="Frame.io-link naar de demo" style={field} aria-label="Demo-link" />
          {demoLink.trim() && (
            <label style={{ display: 'block', fontSize: 12, color: '#5C5850', marginTop: 8 }}>
              Demo met:{' '}
              <select value={demoWith} onChange={(e) => setDemoWith(e.target.value)} style={{ border: '1px solid #D4CFC0', borderRadius: 8, padding: '6px 8px', fontSize: 13, background: '#fff' }}>
                {Object.keys(DEMO_WITH).map((k) => <option key={k} value={k}>{DEMO_WITH[k]}</option>)}
              </select>
            </label>
          )}
          {demoLink.trim() && <div style={{ fontSize: 12, color: '#8A6A12', marginTop: 6, lineHeight: 1.5 }}>Zet in Frame.io de reacties uit voor deze share. De klant reageert in SpotFlow.</div>}

          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: '#3A372F', margin: '12px 0' }}>
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Klant een e-mail sturen met een link naar de eigen pagina
          </label>
          {error && <div style={{ fontSize: 12.5, color: '#C2513F', marginBottom: 6 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={!!busy || (!voices.length && !music.length)} onClick={push} style={{ ...btn, background: '#1D1D1D', color: '#fff', borderColor: '#1D1D1D', opacity: !voices.length && !music.length ? 0.5 : 1 }}>{busy === 'push' ? 'Bezig…' : 'Push naar klant'}</button>
            <button type="button" disabled={!!busy} onClick={() => setOpen(false)} style={btn}>Annuleren</button>
          </div>
        </div>
      )}
      {error && !open && <div style={{ fontSize: 12.5, color: '#C2513F', marginTop: 6 }}>{error}</div>}
    </div>
  );
}
