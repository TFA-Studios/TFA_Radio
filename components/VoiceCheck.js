'use client';
import { useEffect, useState } from 'react';

// Compares what the database says with what a client's browser actually gets
// from the public voices list, so a mismatch is visible at a glance.
export default function VoiceCheck({ voices }) {
  const [live, setLive] = useState(null);
  const [error, setError] = useState('');
  const [at, setAt] = useState('');
  const [meta, setMeta] = useState({ made: '', cache: '' });

  async function load() {
    setError('');
    try {
      const res = await fetch('/api/library/voices?check=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('status ' + res.status);
      setMeta({ made: res.headers.get('x-library-generated') || '', cache: res.headers.get('x-vercel-cache') || '' });
      setLive(await res.json());
      setAt(new Date().toLocaleTimeString('nl-NL'));
    } catch (e) { setError('De lijst voor klanten kon niet worden opgehaald.'); }
  }
  useEffect(() => { load(); }, []);

  const liveIds = new Set((live || []).map((v) => v.id));
  const th = { textAlign: 'left', fontSize: 12, fontWeight: 700, color: '#5C5850', padding: '8px 10px', borderBottom: '1px solid #E3E0D5' };
  const td = { fontSize: 13.5, padding: '9px 10px', borderBottom: '1px solid #F0EDE3' };
  const shouldShow = voices.filter((v) => !v.hidden);
  const mismatch = live ? voices.filter((v) => (!v.hidden) !== liveIds.has(v.id)) : [];

  return (
    <div>
      <div style={{ background: '#fff', border: '1px solid #E3E0D5', borderRadius: 12, padding: '16px 18px', marginBottom: 16, fontSize: 14, lineHeight: 1.6 }}>
        <div><strong>In de bibliotheek:</strong> {voices.length} stemmen, waarvan {shouldShow.length} zichtbaar voor klanten en {voices.length - shouldShow.length} verborgen.</div>
        <div><strong>Klanten krijgen nu:</strong> {live ? live.length + ' stemmen' : error || 'laden…'}{at ? ' (opgehaald om ' + at + ')' : ''}</div>
        {live && <div style={{ fontSize: 12.5, color: '#6B675D' }}>Antwoord gemaakt om {meta.made ? new Date(meta.made).toLocaleTimeString('nl-NL') : 'onbekend'}{meta.cache ? ', cache: ' + meta.cache : ''}. Staat dat tijdstip niet bij nu, dan komt het uit een oud geheugen.</div>}
        {live && mismatch.length === 0 && <div style={{ color: '#2E6B3A', fontWeight: 600, marginTop: 4 }}>Dit klopt: klanten zien precies de stemmen die zichtbaar zijn.</div>}
        {live && mismatch.length > 0 && <div style={{ color: '#C2513F', fontWeight: 600, marginTop: 4 }}>Dit klopt niet voor: {mismatch.map((v) => v.name).join(', ')}. Stuur me een screenshot van deze pagina.</div>}
        <button type="button" onClick={load} style={{ marginTop: 10, border: '1px solid #C9C5B9', borderRadius: 8, background: '#fff', padding: '8px 14px', fontSize: 13, cursor: 'pointer' }}>Opnieuw controleren</button>
      </div>
      <div style={{ background: '#fff', border: '1px solid #E3E0D5', borderRadius: 12, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr><th style={th}>Stem</th><th style={th}>Instelling in de bibliotheek</th><th style={th}>Krijgen klanten haar?</th><th style={th}>Audio</th><th style={th}>Aangemaakt</th></tr>
          </thead>
          <tbody>
            {voices.map((v) => {
              const clientSees = live ? liveIds.has(v.id) : null;
              const ok = clientSees === null ? true : clientSees === !v.hidden;
              return (
                <tr key={v.id} style={{ background: ok ? 'transparent' : '#FBF0EE' }}>
                  <td style={{ ...td, fontWeight: 600 }}>{v.name}</td>
                  <td style={td}>{v.hidden ? 'Verborgen' : 'Zichtbaar'}</td>
                  <td style={{ ...td, color: ok ? '#1D1D1D' : '#C2513F', fontWeight: ok ? 400 : 700 }}>{clientSees === null ? '…' : clientSees ? 'Ja' : 'Nee'}</td>
                  <td style={td}>{v.audioUrl ? 'Ja' : 'Geen audio'}</td>
                  <td style={td}>{v.createdAt ? String(v.createdAt).slice(0, 10) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
